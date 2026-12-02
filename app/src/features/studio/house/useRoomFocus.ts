// "Ett rum i taget": the house build's places and its room camera. A room chosen is a room in
// focus: the camera flies round to it and from then on only turns round its middle, the walls in
// front of it drop to knee height and the rest of the house lies under a light veil. Hela huset is
// one floor as a dollhouse. This hook holds where she is, works out the camera for it (engine/
// roomCam) and the cut walls (engine/cutaway), and tells the tests through window.__studio.house.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Building, Obstacle } from '../../../engine/building'
import type { OrbitLive, OrbitSpec, ViewReq } from '../../../engine/Camera'
import { CUT_HEIGHT, cutColumns, cutSet, sectorOf } from '../../../engine/cutaway'
import {
  FIT_ELEV, HOUSE_ELEV, ROOM_ELEV, ROOM_FOV, ROOM_FOV_PORTRAIT, SMALL_ELEV, elevationAt, fitDistance, houseAnchor, houseLimits, isAdjacent,
  defaultHeadings, distanceAt, isSmallRoom, offsetPolygon, placeLevel, reachOf, roomAnchor, roomFramePoints, roomLimits, roomPoly, safeRectOf, type V3,
} from '../../../engine/roomCam'
import { TERRACE, terracePlace } from '../../../engine/terrace'
import { clearHeading, roomSight } from '../../../engine/roomSight'
import { houseProbe, testMode, type HouseProbe } from '../../../engine/testMode'

export type Place = 'hus' | 'rum' | 'ga'
export interface RoomFocus { floor: number; room: string }
/** How she came to a room: from the plan or a neighbour's plate (the heading follows her way), or from a list. */
export type Via = 'plan' | 'neighbour' | 'list'
/** The parts of the canvas covered at its edges, in pixels: the top band, the dock, the sides. */
export interface Insets { t: number; b: number; l: number; r: number }
export const DEFAULT_INSETS: Insets = { t: 88, b: 112, l: 16, r: 16 }

/** Pivots further apart than this (or on another floor) fly the long way: slower, swelling out. */
const NEAR_FLIGHT = 8
const SHORT_MS = 750, LONG_MS = 900, SWELL = 1.25
const REFIT_MS = 300
/** Ovanifrån: the tilt of the view from above. */
const TOP_ELEV = 88

type Target = { kind: 'room'; floor: number; room: string; via?: Via; seq: number; ms?: number; top?: boolean; instant?: boolean; keep?: boolean } | { kind: 'house'; floor: number; seq: number; ms?: number }
/** `reach`: how far the room reaches from the pivot (null for a whole floor), for the trees that give way to it. */
interface Spec { pivot: V3; dMin: number; dMax: number; elev: [number, number]; fit: number; reach: number | null
  /** the lowest tilt from which the ground (a terrace on the slope) leaves the room in sight, by heading and distance; null: it never hides it */
  lift: ((heading: number, dist: number) => number) | null }

const reducedMotion = () => { try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false } }
const key = (f: RoomFocus) => `${f.floor}|${f.room}`

export function useRoomFocus({ enabled, b, walking, request, canvasEl, obs, keepWallId, onFocus, extra, testApi }: {
  /** the house build */
  enabled: boolean
  b: Building
  walking: boolean
  /** asks the camera for a view; `done` runs when it lands */
  request: (req: ViewReq, done?: () => void, instant?: boolean) => void
  /** the element the canvas fills */
  canvasEl: () => HTMLElement | null
  obs: Obstacle[]
  /** the wall the selected thing hangs on, never cut */
  keepWallId?: string | null
  /** a room was chosen (null: the whole house): the page sets its floor, room and tool */
  onFocus?: (f: RoomFocus | null, floor: number | null) => void
  /** more for the test hook: the selection, the toast, the dock */
  extra?: () => Pick<HouseProbe, 'selected' | 'toast' | 'dock' | 'sheet'>
  /** test mode only: the page's own ways to find a point on screen and to furnish a room */
  testApi?: { current: Pick<HouseProbe, 'screenOf' | 'furnish' | 'items' | 'overlap' | 'selectedAt' | 'undoSteps' | 'materials' | 'hitAt' | 'roomWalls' | 'walker' | 'glide' | 'garden' | 'doors'> }
}) {
  const [focus, setFocus] = useState<RoomFocus | null>(null)
  // the floor shown as a dollhouse (Hela huset); null with a room in focus or a view from outside
  const [houseFloor, setHouseFloor] = useState<number | null>(null)
  const [spec, setSpec] = useState<Spec | null>(null)
  const [flying, setFlying] = useState(false)
  const [target, setTarget] = useState<Target | null>(null)
  const [insets, setInsets] = useState<Insets>(DEFAULT_INSETS)
  const [cutOn, setCutOn] = useState(true)
  const [blink, setBlink] = useState(0)
  // Ovanifrån: the room seen from straight above, every wall of the floor cut
  const [topView, setTopViewState] = useState(false)
  const topNow = useRef(false)
  topNow.current = topView
  // what the cut and the veil show: set when a flight lands, the sector following her turns
  const [shown, setShown] = useState<{ floor: number; room: string | null; sector: number } | null>(null)
  const live = useRef<OrbitLive | null>(null)
  const heading = useRef(0)
  const lastHeading = useRef(new Map<string, number>())
  const seq = useRef(0)
  const flyingNow = useRef(false)
  // a room or a floor was chosen and its flight has not started yet (the page renders first): it
  // counts as flying, so nothing fits the old room again in the meantime and the tests wait for it
  const pending = useRef(false)
  const fitFor = useRef<{ w: number; h: number } | null>(null)
  // until when the camera is on its way (a flight, or a room fitted again to a sheet that opened or
  // closed); a newer flight replaces an older one without landing it, so this is a time as well
  const busyUntil = useRef(0)
  const now = useRef({ focus, houseFloor, spec, walking })
  now.current = { focus, houseFloor, spec, walking }
  const place: Place = walking ? 'ga' : focus ? 'rum' : 'hus'

  const canvasSize = useCallback(() => {
    const el = canvasEl()
    const r = el?.getBoundingClientRect()
    return r && r.width > 10 && r.height > 10 ? { w: Math.round(r.width), h: Math.round(r.height) } : { w: 1194, h: 834 }
  }, [canvasEl])

  /** A room (or a floor) she chose: the page changes now, the camera flies once the page has its new layout. */
  /** `keep`: the heading given is kept as it is (the way she looked while walking), the tilt rising where the ground is in the way. */
  const focusRoom = useCallback((floor: number, room: string, via: Via = 'list', opts: { heading?: number; instant?: boolean; keep?: boolean } = {}) => {
    const terrace = room === TERRACE && floor === b.entry && !!terracePlace(b)
    if (!enabled || !(terrace || b.floors[floor]?.rooms.some(r => r.name === room))) return
    const was = now.current.focus
    if (was) lastHeading.current.set(key(was), heading.current)
    // a heading she had there before (the last visit, kept on the device)
    if (opts.heading != null && Number.isFinite(opts.heading)) lastHeading.current.set(key({ floor, room }), opts.heading)
    setFocus({ floor, room })
    setHouseFloor(null)
    onFocus?.({ floor, room }, floor)
    // Ovanifrån stays on for the same room (framed again), and is off in another one
    const top = topNow.current && was?.floor === floor && was.room === room
    topNow.current = top
    setTopViewState(top)
    pending.current = true
    setTarget({ kind: 'room', floor, room, via, seq: ++seq.current, top, instant: opts.instant, keep: opts.keep && opts.heading != null })
  }, [enabled, b, onFocus])
  /** Ovanifrån on or off, in the room in focus; off brings the orbit she had back. */
  const setTopView = useCallback((on: boolean) => {
    const f = now.current.focus
    if (!f || on === topNow.current) return
    if (on) lastHeading.current.set(key(f), heading.current)
    topNow.current = on
    setTopViewState(on)
    setTarget({ kind: 'room', floor: f.floor, room: f.room, seq: ++seq.current, ms: 600, top: on })
  }, [])
  const goHouse = useCallback((floor: number) => {
    if (!enabled) return
    topNow.current = false
    setTopViewState(false)
    const was = now.current.focus
    if (was) lastHeading.current.set(key(was), heading.current)
    setFocus(null)
    setHouseFloor(floor)
    onFocus?.(null, floor)
    pending.current = true
    setTarget({ kind: 'house', floor, seq: ++seq.current })
  }, [enabled, onFocus])
  /** Off to a view from outside or a walk: no orbit, no cut, no veil. */
  const leave = useCallback(() => {
    const was = now.current.focus
    if (was) lastHeading.current.set(key(was), heading.current)
    seq.current++
    topNow.current = false
    setTopViewState(false)
    setFocus(null); setHouseFloor(null); setSpec(null); setShown(null); setTarget(null)
    pending.current = false
    flyingNow.current = false
    busyUntil.current = 0
    setFlying(false)
  }, [])
  /** Turns the room by `deg` (the buttons and the arrow keys), keeping the distance. */
  // a turn under way (the buttons): a second tap before it ends adds its 45° to where the first was
  // going, not to where the camera happens to be, so two quick taps always make 90°
  const turning = useRef<{ heading: number; until: number } | null>(null)
  const turn = useCallback((deg: number, ms = 450) => {
    const s = now.current.spec, l = live.current
    if (!s || !l || flyingNow.current) return
    const t0 = performance.now()
    const from = turning.current && t0 < turning.current.until ? turning.current.heading : l.heading
    const to = from + deg
    const instant = reducedMotion()
    turning.current = instant ? null : { heading: to, until: t0 + ms + 100 }
    // the tilt where she lands: the distance's own, or higher where the ground would hide the room
    const elevation = s.lift ? Math.max(elevationAt(l.dist, s.dMin, s.dMax, s.elev), s.lift(to, l.dist)) : l.elevation
    request({ kind: 'orbit', pivot: s.pivot, heading: to, elevation, dist: l.dist, ms: instant ? 0 : ms, fov: undefined }, () => { if (turning.current?.heading === to) turning.current = null }, instant)
  }, [request])

  /**
   * A piece more than half out of the picture (a new one where nothing free was in sight, one picked
   * from the list): the room turns the least way round so that the camera looks across the room's
   * middle toward it, which puts it in the far half of the picture. The distance stays.
   */
  const reveal = useCallback((at: [number, number], ms = 400) => {
    const s = now.current.spec, l = live.current
    if (!s || !l || flyingNow.current || (turning.current && performance.now() < turning.current.until)) return
    const dx = at[0] - s.pivot[0], dy = at[1] + s.pivot[2]
    if (Math.hypot(dx, dy) < 0.5) return
    const want = (Math.atan2(dx, dy) * 180) / Math.PI
    const d = ((((want - l.heading) % 360) + 540) % 360) - 180
    if (Math.abs(d) < 1) return
    turn(d, reducedMotion() ? 0 : ms)
  }, [turn])

  /** Closer (a factor under 1) or further away, keeping the heading; the tilt follows the distance. */
  const zoom = useCallback((factor: number, ms = 450) => {
    const s = now.current.spec, l = live.current
    if (!s || !l || flyingNow.current) return
    const dist = Math.min(s.dMax, Math.max(s.dMin, l.dist * factor))
    if (Math.abs(dist - l.dist) < 0.01) return
    // a turn under way keeps going to where it was headed
    const heading = turning.current && performance.now() < turning.current.until ? turning.current.heading : l.heading
    const elevation = Math.max(elevationAt(dist, s.dMin, s.dMax, s.elev), s.lift?.(heading, dist) ?? -Infinity)
    request({ kind: 'orbit', pivot: s.pivot, heading, elevation, dist, ms: reducedMotion() ? 0 : ms, fov: undefined }, undefined, reducedMotion())
  }, [request])

  /**
   * To the tilt `elev` (Måla rummet: 36° shows the far walls, 58° the floor) by the distance the
   * tilt follows, at the same heading; clamped to the room's distances. Returns the distance it was at.
   */
  const tilt = useCallback((elev: number, ms = 600): number | null => {
    const s = now.current.spec, l = live.current
    if (!s || !l || flyingNow.current) return null
    const dist = distanceAt(elev, s.dMin, s.dMax, s.elev)
    const heading = turning.current && performance.now() < turning.current.until ? turning.current.heading : l.heading
    const elevation = Math.max(elevationAt(dist, s.dMin, s.dMax, s.elev), s.lift?.(heading, dist) ?? -Infinity)
    request({ kind: 'orbit', pivot: s.pivot, heading, elevation, dist, ms: reducedMotion() ? 0 : ms, fov: undefined }, undefined, reducedMotion())
    return l.dist
  }, [request])
  /** Back to a distance she had (Klar after painting), the tilt following it. */
  const zoomTo = useCallback((d: number, ms = 600) => {
    const s = now.current.spec, l = live.current
    if (!s || !l || flyingNow.current) return
    const dist = Math.min(s.dMax, Math.max(s.dMin, d))
    const heading = turning.current && performance.now() < turning.current.until ? turning.current.heading : l.heading
    const elevation = Math.max(elevationAt(dist, s.dMin, s.dMax, s.elev), s.lift?.(heading, dist) ?? -Infinity)
    request({ kind: 'orbit', pivot: s.pivot, heading, elevation, dist, ms: reducedMotion() ? 0 : ms, fov: undefined }, undefined, reducedMotion())
  }, [request])

  // a sheet or a panel at an edge opened or closed: the lens shift slides the room over (Camera),
  // and when the free part of the picture changed much the room is fitted to it again
  const insetsWere = useRef(insets)
  // the insets the flight in the air was fitted to: a sheet that closes as she picks a room
  // (Byt rum) changes them while the camera flies, and the room is fitted again once it lands
  const flewWith = useRef(insets)
  const refitAfter = useRef(false)
  useEffect(() => {
    const was = insetsWere.current
    insetsWere.current = insets
    if (!enabled) return
    if (flyingNow.current || pending.current) { refitAfter.current = true; return }
    const size = canvasSize()
    const a = safeRectOf(size, was), c = safeRectOf(size, insets)
    if (Math.abs(a.w * a.h - c.w * c.h) < 0.15 * a.w * a.h) return
    const { focus: f, houseFloor: hf } = now.current
    if (f || hf != null) busyUntil.current = performance.now() + REFIT_MS + 400
    if (f) { lastHeading.current.set(key(f), heading.current); setTarget({ kind: 'room', floor: f.floor, room: f.room, seq: ++seq.current, ms: REFIT_MS, top: topNow.current }) }
    else if (hf != null) setTarget({ kind: 'house', floor: hf, seq: ++seq.current, ms: REFIT_MS })
  }, [insets]) // eslint-disable-line react-hooks/exhaustive-deps

  // the flight, once the page has its new layout (a panel that opens with the room changes the canvas)
  useLayoutEffect(() => {
    if (!target || !enabled) return
    const t = target
    if (t.ms == null) pending.current = false
    const size = canvasSize()
    const safe = safeRectOf(size, insets)
    const portrait = size.h > size.w
    const fov = ROOM_FOV
    const fovUsed = portrait ? ROOM_FOV_PORTRAIT : fov
    const prev = now.current.spec
    let pivot: V3, h: number, F: number, lim: { dMin: number; dMax: number }, elevRange: [number, number], level: number, reach: number | null = null
    let lift: Spec['lift'] = null
    if (t.kind === 'room') {
      const was = shownRoom.current
      const from = (t.via === 'plan' || t.via === 'neighbour') && was && was.floor === t.floor && was.room && isAdjacent(b, t.floor, was.room, t.room) ? prev?.pivot ?? null : null
      const a = roomAnchor(b, t.floor, t.room, { from, last: lastHeading.current.get(`${t.floor}|${t.room}`) ?? null })
      if (!a) return
      level = placeLevel(b, t.floor, t.room)
      const pts = roomFramePoints(a.poly, level)
      const outdoor = t.room === TERRACE
      pivot = a.pivot; h = a.heading
      // a small room (a closet, a bathroom) is seen from higher up, with every wall round it cut
      const small = isSmallRoom(a.poly)
      elevRange = small ? SMALL_ELEV : ROOM_ELEV
      reach = reachOf(a.poly, pivot)
      if (t.top) {
        // Ovanifrån: straight down (88°), the heading kept, fitted again
        h = heading.current
        elevRange = [TOP_ELEV, TOP_ELEV]
        F = fitDistance(pts, pivot, h, TOP_ELEV, fovUsed, safe, size)
        lim = roomLimits(F)
      } else {
        const fitElev = small ? (SMALL_ELEV[0] + SMALL_ELEV[1]) / 2 : FIT_ELEV
        F = fitDistance(pts, pivot, h, fitElev, fovUsed, safe, size)
        lim = roomLimits(F)
        // never a first view into the ground: a heading from which a terrace on the slope would hide
        // the room (the one she left it at, or the way she came) gives way to the room's first heading.
        // A refit (the canvas changed size, Ovanifrån off) keeps the heading she turned to herself
        // (the terrace lies on the ground itself: nothing of the terrain is in front of it)
        lift = outdoor ? null : roomSight(b, t.floor, a.poly, pivot, a.at, t.room)
        const h0 = h
        // The room she was in last time opens the way she left it: she saw it from there (the tilt
        // below rises where the ground would be in the way, as when she turned it herself)
        if (t.ms == null && !t.instant && !t.keep) h = clearHeading(lift, h, defaultHeadings(b).get(`${t.floor}|${t.room}`) ?? h, F, elevationAt(F, lim.dMin, lim.dMax, elevRange))
        if (h !== h0) {
          F = fitDistance(pts, pivot, h, fitElev, fovUsed, safe, size)
          lim = roomLimits(F)
        }
        // fitted again at the tilt she will see there
        F = fitDistance(pts, pivot, h, elevationAt(F, lim.dMin, lim.dMax, elevRange), fovUsed, safe, size)
        lim = roomLimits(F)
      }
    } else {
      const a = houseAnchor(b, t.floor)
      const f = b.floors[t.floor]
      level = f.level
      pivot = a.pivot; elevRange = HOUSE_ELEV
      h = Number.isFinite(heading.current) && prev ? heading.current : 45
      const out = offsetPolygon(a.poly, 0.3)
      const pts = out.flatMap(p => [[p[0], level, -p[1]] as V3, [p[0], level + f.ceilingHeight, -p[1]] as V3])
      F = fitDistance(pts, pivot, h, 52, fovUsed, safe, size)
      lim = houseLimits(F)
    }
    const elevation = Math.max(elevationAt(F, lim.dMin, lim.dMax, elevRange), lift?.(h, F) ?? -Infinity)
    const far = !prev || Math.hypot(prev.pivot[0] - pivot[0], prev.pivot[2] - pivot[2]) > NEAR_FLIGHT || Math.abs(prev.pivot[1] - pivot[1]) > 0.5 || t.kind === 'house'
    // reduced motion, or the room she was in last time (no flight in: it is where she left it)
    const instant = reducedMotion() || (t.kind === 'room' && !!t.instant)
    const ms = t.ms ?? (far ? LONG_MS : SHORT_MS)
    const swell = t.ms != null || !far || t.kind === 'house' ? 1 : SWELL
    setSpec({ pivot, ...lim, elev: elevRange, fit: F, reach, lift })
    heading.current = h
    fitFor.current = size
    const refit = t.ms != null
    flewWith.current = insets
    refitAfter.current = false
    if (!refit) { flyingNow.current = true; setFlying(true) }
    if (instant && !refit && !(t.kind === 'room' && t.instant)) setBlink(n => n + 1)
    const id = t.seq
    busyUntil.current = Math.max(busyUntil.current, performance.now() + (instant ? 0 : ms) + 150)
    const landed = () => {
      if (seq.current !== id) return
      busyUntil.current = 0
      flyingNow.current = false
      setFlying(false)
      const sector = sectorOf(heading.current)
      prevSector.current = sector
      setShown({ floor: t.floor, room: t.kind === 'room' ? t.room : null, sector })
      shownRoom.current = { floor: t.floor, room: t.kind === 'room' ? t.room : null }
      const ins = insetsWere.current, fw = flewWith.current
      if (refitAfter.current && (ins.t !== fw.t || ins.b !== fw.b || ins.l !== fw.l || ins.r !== fw.r)) {
        refitAfter.current = false
        if (t.kind === 'room') { lastHeading.current.set(key({ floor: t.floor, room: t.room }), heading.current); setTarget({ kind: 'room', floor: t.floor, room: t.room, seq: ++seq.current, ms: REFIT_MS, top: topNow.current }) }
        else setTarget({ kind: 'house', floor: t.floor, seq: ++seq.current, ms: REFIT_MS })
      }
    }
    request({ kind: 'orbit', pivot, heading: h, elevation, dist: F, ms: instant ? 0 : ms, swell, fov: fovUsed }, landed, instant)
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const prevSector = useRef<number | null>(null)
  const shownRoom = useRef<{ floor: number; room: string | null } | null>(null)
  // the cut follows her turns: at once when she has turned two sectors or more (a kept wall would
  // stand in front of the room), else once the turn has come to rest, so a turn of the room does
  // not rebuild walls under her finger at every 45°
  const onHeading = useCallback((deg: number, moving: boolean) => {
    // while a flight is under way (or about to start) the heading is the one it flies to: a frame
    // drawn before an instant jump has been applied must not report the old camera's heading, or
    // the room would be cut, and fitted again, for the side she is not looking from
    if (flyingNow.current || pending.current) return
    heading.current = deg
    const s = sectorOf(deg, prevSector.current)
    if (s === prevSector.current) return
    const steps = prevSector.current == null ? 8 : Math.min((s - prevSector.current + 8) % 8, (prevSector.current - s + 8) % 8)
    if (moving && steps < 2) return
    prevSector.current = s
    setShown(x => (x ? { ...x, sector: s } : x))
  }, [])

  // the canvas changed size (a tablet turned, a panel opened): the same room framed again, from where she looks
  useEffect(() => {
    if (!enabled) return
    const el = canvasEl()
    if (!el || typeof ResizeObserver === 'undefined') return
    let t: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t)
      t = setTimeout(() => {
        const s = canvasSize(), was = fitFor.current
        if (!was || (Math.abs(s.w - was.w) < 3 && Math.abs(s.h - was.h) < 3)) return
        const { focus: f, houseFloor: hf } = now.current
        if (flyingNow.current || pending.current) return
        if (f) { lastHeading.current.set(key(f), heading.current); setTarget({ kind: 'room', floor: f.floor, room: f.room, seq: ++seq.current, ms: REFIT_MS, top: topNow.current }) }
        else if (hf != null) setTarget({ kind: 'house', floor: hf, seq: ++seq.current, ms: REFIT_MS })
      }, 120)
    })
    ro.observe(el)
    return () => { ro.disconnect(); if (t) clearTimeout(t) }
  }, [enabled, canvasEl, canvasSize])

  // the walls cut to knee height: the room (or floor) she has landed in, seen from her sector
  const cutIds = useMemo(() => {
    if (!enabled || !cutOn || !shown || walking) return null
    // the terrace is outside: no wall of the house is cut for it
    if (shown.room === TERRACE) return null
    // from above, and in a small room, every wall of the floor is cut (but the one a selected wall item hangs on)
    const poly = shown.room ? roomPoly(b, shown.floor, shown.room) : null
    if (shown.room && (topView || (poly && isSmallRoom(poly)))) return new Set((b.floors[shown.floor]?.walls ?? []).map(w => w.id).filter(id => id !== keepWallId))
    return cutSet(b, shown.floor, shown.room, shown.sector, keepWallId)
  }, [enabled, cutOn, shown, walking, b, keepWallId, topView])
  // the columns (posts, pilasters) go with the walls: only one on the far side of her room stands full height
  const cutCols = useMemo(() => {
    if (!cutIds || !shown) return null
    const poly = shown.room ? roomPoly(b, shown.floor, shown.room) : null
    return cutColumns(b, shown.floor, shown.room, shown.sector, !!shown.room && (topView || (!!poly && isSmallRoom(poly))))
  }, [cutIds, shown, b, topView])
  const cutaway = useMemo(() => (cutIds && shown ? { floor: shown.floor, height: CUT_HEIGHT, cut: cutIds, columns: cutCols ?? undefined } : null), [cutIds, cutCols, shown])
  const veil = place === 'rum' && !flying && !!shown?.room && shown.room === focus?.room

  // the floor's furniture the camera keeps out of; walls are cut, so they do not count
  const level = focus ? b.floors[focus.floor]?.level : houseFloor != null ? b.floors[houseFloor]?.level : undefined
  const camObs = useMemo(() => (level == null ? [] : obs.filter(o => !o.wall && o.y1 > level + 0.05 && o.y0 < level + 2.6)), [obs, level])
  const orbit: OrbitSpec | null = enabled && spec && !walking && (focus || houseFloor != null)
    ? { pivot: spec.pivot, dMin: spec.dMin, dMax: spec.dMax, elev: spec.elev, insets, obs: camObs, onHeading, live, lift: spec.lift ?? undefined }
    : null

  // the tests: window.__studio.house
  const probe = useRef({ place, focus, spec, flying, veil, cutIds, insets, extra })
  probe.current = { place, focus, spec, flying, veil, cutIds, insets, extra }
  useEffect(() => {
    if (!enabled) return
    const p = probe.current
    void p
    const hp: HouseProbe = {
      get place() { return probe.current.place },
      get focus() { const f = probe.current.focus; return f ? { ...f } : null },
      get orbit() {
        const s = probe.current.spec, l = live.current
        if (!s || !l || !probe.current.focus && probe.current.place !== 'hus') return null
        return { pivot: [...l.pivot] as V3, heading: l.heading, elevation: l.elevation, dist: l.dist, fit: s.fit, dMin: s.dMin, dMax: s.dMax }
      },
      pivotPx: () => live.current?.pivotPx ?? null,
      safeRect: () => safeRectOf(live.current?.size ?? canvasSize(), probe.current.insets),
      get cut() { return [...(probe.current.cutIds ?? [])] },
      get veil() { return probe.current.veil },
      get flying() { return probe.current.flying || pending.current },
      get sheet() { return probe.current.extra?.().sheet ?? null },
      get dock() { return probe.current.extra?.().dock ?? (probe.current.place === 'ga' ? 'walk' : probe.current.place === 'rum' ? 'room' : 'house') },
      get selected() { return probe.current.extra?.().selected ?? null },
      get toast() { return probe.current.extra?.().toast ?? null },
    }
    if (testMode) {
      hp.go = (k: string) => {
        const m = /^hus:(\d+)$/.exec(k)
        if (m) { goHouse(Number(m[1])); return }
        if (k.startsWith('ute:')) { goUte.current?.(k.slice(4)); return }
        const [fi, ...n] = k.split('|')
        focusRoom(Number(fi), n.join('|'))
      }
      hp.turn = (deg, ms) => turn(deg, ms)
      hp.cutaway = on => setCutOn(on)
      hp.top = on => setTopView(on)
      hp.screenOf = (p, h) => testApi?.current.screenOf?.(p, h) ?? null
      hp.furnish = k => testApi?.current.furnish?.(k)
      hp.items = () => testApi?.current.items?.() ?? []
      hp.overlap = id => testApi?.current.overlap?.(id) ?? null
      hp.selectedAt = () => testApi?.current.selectedAt?.() ?? 0
      hp.doors = () => testApi?.current.doors?.() ?? {}
      hp.undoSteps = () => testApi?.current.undoSteps?.() ?? 0
      hp.materials = () => testApi?.current.materials?.() ?? {}
      hp.hitAt = (x, y) => testApi?.current.hitAt?.(x, y) ?? null
      hp.roomWalls = () => testApi?.current.roomWalls?.() ?? []
      hp.walker = () => testApi?.current.walker?.() ?? null
      hp.glide = () => testApi?.current.glide?.() ?? null
      hp.garden = () => testApi?.current.garden?.() ?? []
    }
    houseProbe.current = hp
    return () => { if (houseProbe.current === hp) houseProbe.current = undefined }
  }, [enabled, focusRoom, goHouse, turn, canvasSize, setTopView])
  // a place outside, set by the page (the views live there)
  const goUte = useRef<((name: string) => void) | null>(null)

  // the ground round every room worked out while she looks at the first picture, one room per idle
  // moment, so the first visit to a room does not wait for it
  useEffect(() => {
    if (!enabled) return
    const todo = b.floors.flatMap((f, fi) => f.rooms.map(r => [fi, r.name] as const))
    type Idle = (cb: () => void, o?: { timeout: number }) => number
    const w = window as unknown as { requestIdleCallback?: Idle; cancelIdleCallback?: (id: number) => void }
    const later: Idle = w.requestIdleCallback ? (cb, o) => w.requestIdleCallback!(cb, o) : cb => window.setTimeout(cb, 200)
    let id = 0, stop = false
    const step = () => {
      if (stop) return
      const next = todo.shift()
      if (!next) return
      const a = roomAnchor(b, next[0], next[1])
      if (a) roomSight(b, next[0], a.poly, a.pivot, a.at, next[1])
      id = later(step, { timeout: 2000 })
    }
    id = later(step, { timeout: 4000 })
    return () => { stop = true; if (w.cancelIdleCallback) w.cancelIdleCallback(id); else clearTimeout(id) }
  }, [enabled, b])

  // the trees between the camera and the room give way to the room, not to the middle of the house
  const treeTarget = useMemo(() => (enabled && focus && spec?.reach != null && !walking ? { at: spec.pivot, radius: spec.reach + 1 } : null), [enabled, focus, spec, walking])
  /** Whether the camera is on its way: a flight, or the room fitted again to the free part of the picture. */
  const busy = useCallback(() => pending.current || flyingNow.current || performance.now() < busyUntil.current, [])
  /** The heading a room will open at (before the camera's own check of the ground): the one she left it at, else its first. */
  const headingFor = useCallback((floor: number, room: string) => lastHeading.current.get(key({ floor, room })) ?? defaultHeadings(b).get(`${floor}|${room}`) ?? heading.current, [b])
  return { busy, place, focus, houseFloor, flying, veil, cutaway, orbit, insets, setInsets, focusRoom, goHouse, leave, turn, zoom, tilt, zoomTo, reveal, blink, goUte, live, topView, setTopView, treeTarget, sector: shown?.sector ?? null, headingFor }
}
