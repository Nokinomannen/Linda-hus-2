// "Planen", bottom left in a room: the floor's rooms drawn from their outlines, always the same way
// up as the 2D check (north never turns with the camera). The rooms carry their names where they
// fit, the room she is in is terracotta with a small fan showing which way she looks, and the line
// under the drawing says "Du är här: Köket". Every room is a button (one tap goes there); a small
// room gets a larger invisible circle, under the drawn rooms, so a near miss still finds it and a
// tap on a room never goes next door. The tabs under it only change which floor the plan shows.
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { Building, P2 } from '../../../engine/building'
import { displayName, floorLine, floorTab, listedRooms, roomKey } from './names'
import { NAME_PX, placeNames, poleOf } from './planLabels'
import hs from './house.module.css'

/** An SVG path of an outline, in a frame where y grows down (the plan's y is north, up). */
export function outlinePath(poly: P2[], minX: number, maxY: number, k: number, pad = 0) {
  return poly.map((p, i) => `${i ? 'L' : 'M'}${((p[0] - minX) * k + pad).toFixed(1)} ${((maxY - p[1]) * k + pad).toFixed(1)}`).join(' ') + ' Z'
}

/**
 * A point of the plan in the house's own frame, the way the 2D check draws it: the house stands
 * turned on its plot (b.frame), and the plan is drawn upright, not turned with it.
 */
export function toHouseFrame(b: Building, p: P2): P2 {
  const { position: o, rotationDeg } = b.frame
  const a = (rotationDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  const dx = p[0] - o[0], dy = p[1] - o[1]
  return [dx * c + dy * s, -dx * s + dy * c]
}
export const localPoly = (b: Building, poly: P2[]) => poly.map(p => toHouseFrame(b, p))

/** The bounding box of the outlines of a floor's listed rooms. */
export function floorBox(b: Building, fi: number) {
  const pts = listedRooms(b, fi).flatMap(r => localPoly(b, r.polygon ?? []))
  if (!pts.length) return null
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** A room's own outline fitted in a small box, for the room cards. */
export function RoomOutline({ poly, size = 40 }: { poly: P2[]; size?: number }) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
  const k = (size - 6) / Math.max(w, h, 0.5)
  const ox = (size - w * k) / 2, oy = (size - h * k) / 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <path d={outlinePath(poly, Math.min(...xs), Math.max(...ys), k)} transform={`translate(${ox.toFixed(1)} ${oy.toFixed(1)})`} />
    </svg>
  )
}

/** The smallest hit area of a room on the plan, in px. */
const HIT = 48
export function PlanInset({ b, focus, onGo, sector = null, walker = null, width = 210, height = 150 }: {
  b: Building
  focus: { floor: number; room: string } | null
  /** a room tapped on the plan */
  onGo: (floor: number, room: string) => void
  /** the 45° sector she looks from (engine/cutaway): the plan shows which way she looks */
  sector?: number | null
  /** while walking: where she stands and which way she looks (a dot with a wedge) */
  walker?: { p: P2; heading: number } | null
  width?: number
  height?: number
}) {
  const [shown, setShown] = useState(focus?.floor ?? b.entry)
  const [pointing, setPointing] = useState<string | null>(null)
  useEffect(() => setPointing(null), [shown, focus?.room])
  // the plan follows her when she changes floor
  useEffect(() => { if (focus) setShown(focus.floor) }, [focus?.floor]) // eslint-disable-line react-hooks/exhaustive-deps
  const box = useMemo(() => floorBox(b, shown), [b, shown])
  const rooms = useMemo(() => listedRooms(b, shown), [b, shown])
  const pad = 8
  // each room in the plan's px: its outline, where its name goes, and whether it needs a larger hit area
  const toPx = useMemo(() => {
    if (!box) return null
    const k = Math.min((width - pad * 2) / Math.max(0.5, box.maxX - box.minX), (height - pad * 2) / Math.max(0.5, box.maxY - box.minY))
    const ox = (width - (box.maxX - box.minX) * k) / 2, oy = (height - (box.maxY - box.minY) * k) / 2
    return (p: P2): [number, number] => [(p[0] - box.minX) * k + ox, (box.maxY - p[1]) * k + oy]
  }, [box, width, height])
  const drawn = useMemo(() => {
    if (!box || !toPx) return []
    const at = toPx
    return rooms.map(r => {
      const pts = localPoly(b, r.polygon!).map(at)
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1])
      const small = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < HIT
      const pole = poleOf(pts)
      const name = displayName(b, shown, r.name)
      // a small room's hit circle, kept inside the plan so it never reaches the edge of the screen
      const c: [number, number] = [Math.min(width - HIT / 2, Math.max(HIT / 2, pole[0])), Math.min(height - HIT / 2, Math.max(HIT / 2, pole[1]))]
      const d = pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ') + ' Z'
      return { r, key: r.name, name, d, pts, pole, small, c, area: r.area ?? 0 }
    })
  }, [b, box, toPx, rooms, shown, width, height])
  if (!box) return null
  const here = focus && focus.floor === shown ? focus.room : null
  const hereRoom = here ? rooms.find(r => r.name === here) : undefined
  // the rooms' names: on the room where they fit, else on a small plate of their own
  const names = useMemo(() => placeNames(drawn, here, { w: width, h: height }), [drawn, here, width, height])
  // which way she looks, in the plan's frame (the house stands turned on its plot; y grows down)
  const look = (() => {
    if (sector == null || !hereRoom) return null
    const h = (sector * 45 * Math.PI) / 180
    const a = (b.frame.rotationDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    const dx = Math.sin(h), dy = Math.cos(h)
    const v: [number, number] = [dx * c + dy * s, -(-dx * s + dy * c)]
    const p = drawn.find(x => x.r.name === here)?.pole
    if (!p) return null
    const R = 20, w = 0.5
    const tip = (t: number): [number, number] => [p[0] - v[0] * 8 + R * (v[0] * Math.cos(t) - v[1] * Math.sin(t)), p[1] - v[1] * 8 + R * (v[0] * Math.sin(t) + v[1] * Math.cos(t))]
    const o: [number, number] = [p[0] - v[0] * 8, p[1] - v[1] * 8], l = tip(-w), r = tip(w)
    return `M${o[0].toFixed(1)} ${o[1].toFixed(1)} L${l[0].toFixed(1)} ${l[1].toFixed(1)} A${R} ${R} 0 0 1 ${r[0].toFixed(1)} ${r[1].toFixed(1)} Z`
  })()
  const go = (name: string) => () => { setPointing(null); onGo(shown, name) }
  // the room under the finger (while it is down) or the mouse: the line under the plan names it
  const point = (name: string) => ({
    onPointerDown: () => setPointing(name),
    onPointerEnter: (e: ReactPointerEvent) => { if (e.pointerType === 'mouse') setPointing(name) },
    onPointerLeave: () => setPointing(p => (p === name ? null : p)),
    onPointerCancel: () => setPointing(null),
  })
  const pointed = pointing && pointing !== here ? rooms.find(r => r.name === pointing) : undefined
  const buttonOf = (x: { r: { name: string }; name: string }) => ({
    role: 'button', tabIndex: 0,
    'aria-label': x.r.name === here ? `${x.name}, du är här` : `Gå till ${x.name.toLowerCase()}`,
    onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onGo(shown, x.r.name) } },
  })
  return (
    <nav className={`${hs.plan} ${hs.plateBox}`} aria-label="Planen" data-testid="plan-inset">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Planen, ${floorTab(b, shown).toLowerCase()}`}>
        {/* the larger hit circles of the small rooms lie under every drawn room, so a tap on a room
            always goes to that room; among the circles the smallest room's is on top */}
        {/* a small room's button is its hit circle (48 px); a larger room's is the room itself */}
        <g>
          {[...drawn].filter(x => x.small).sort((x, y) => y.area - x.area).map(x => (
            <circle key={x.r.name} className={hs.planHit} data-hit={roomKey(shown, x.r.name)} cx={x.c[0]} cy={x.c[1]} r={HIT / 2} fill="transparent" stroke="none" onClick={go(x.r.name)} {...point(x.r.name)} {...buttonOf(x)} />
          ))}
        </g>
        {drawn.map(x => (
          <g key={x.r.name} className={`${hs.planRoom}${x.r.name === here ? ` ${hs.here}` : x.r.name === pointing ? ` ${hs.pointed}` : ''}`} {...(x.small ? {} : buttonOf(x))}
            data-room={roomKey(shown, x.r.name)} data-pole={`${x.pole[0].toFixed(1)},${x.pole[1].toFixed(1)}`} onClick={go(x.r.name)} {...point(x.r.name)}>
            <title>{x.name}</title>
            <path d={x.d} />
          </g>
        ))}
        {/* the names over every room (not her own room: the line under the plan names it); a tap on a name goes to its room */}
        {drawn.map(x => {
          const n = names.get(x.r.name)
          if (!n) return null
          const top = n.box.y - ((n.lines.length - 1) * (NAME_PX + 2)) / 2
          return (
            <g key={`n-${x.r.name}`} className={hs.planLabel} data-label={roomKey(shown, x.r.name)} aria-hidden="true" onClick={go(x.r.name)} {...point(x.r.name)}>
              {n.plate && <rect className={hs.planPlate} x={n.box.x - n.box.w / 2} y={n.box.y - n.box.h / 2} width={n.box.w} height={n.box.h} rx={6} />}
              <text className={hs.planName} x={n.box.x} y={top} textAnchor="middle" dominantBaseline="central">
                {n.lines.map((t, i) => <tspan key={i} x={n.box.x} dy={i ? NAME_PX + 2 : 0}>{t}</tspan>)}
              </text>
            </g>
          )
        })}
        {look && !walker && <path className={hs.planView} d={look} aria-hidden="true" data-testid="plan-view" />}
        {walker && toPx && focus && focus.floor === shown && (() => {
          // her place and the way she looks, in the plan's frame (upright, as the 2D check draws it)
          const [x, y] = toPx(toHouseFrame(b, walker.p))
          const h = (walker.heading * Math.PI) / 180
          const a = (b.frame.rotationDeg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a)
          const dx = Math.sin(h), dy = Math.cos(h)
          const v: [number, number] = [dx * c + dy * sn, -(-dx * sn + dy * c)]
          const R = 18, w = 0.5
          const tip = (t: number): [number, number] => [x + R * (v[0] * Math.cos(t) - v[1] * Math.sin(t)), y + R * (v[0] * Math.sin(t) + v[1] * Math.cos(t))]
          const l = tip(-w), r = tip(w)
          return (
            <g aria-hidden="true" data-testid="plan-walker">
              <path className={hs.planView} d={`M${x.toFixed(1)} ${y.toFixed(1)} L${l[0].toFixed(1)} ${l[1].toFixed(1)} A${R} ${R} 0 0 1 ${r[0].toFixed(1)} ${r[1].toFixed(1)} Z`} />
              <circle cx={x} cy={y} r={5} className={hs.planDot} />
            </g>
          )
        })()}
      </svg>
      {/* under the drawing as well: the room she is in, in words */}
      {focus && (
        <p className={hs.planHere} id="plan-here">
          {pointed
            ? <><span className={hs.goDot} aria-hidden="true" />Gå till: <strong>{displayName(b, shown, pointed.name)}</strong></>
            : hereRoom ? <><span className={hs.hereDot} aria-hidden="true" />Du är här: <strong>{displayName(b, shown, hereRoom.name)}</strong></> : `Du är ${floorLine(b, focus.floor)}`}
        </p>
      )}
      {b.floors.length > 1 && (
        <div className={hs.tabs} role="tablist" aria-label="Våning">
          {b.floors.map((_, fi) => (
            <button key={fi} type="button" role="tab" id={`plan-tab-${fi}`} aria-selected={fi === shown} className={hs.btn} onClick={() => setShown(fi)}>{floorTab(b, fi)}</button>
          ))}
        </div>
      )}
    </nav>
  )
}
