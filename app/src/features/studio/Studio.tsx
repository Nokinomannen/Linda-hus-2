import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MutableRefObject, type ReactNode } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { Card } from '../../ui/layout'
import { boundaryDistances } from '../../core/geometry/geometry'
import { localDate, saveFile } from '../../shared'
import { add, applyVariant, ceilingAt, collide, cross, doorLeft, doorPose, doorWanted, emptyState, floorAt, hideAdditions, itemFloor, mul, obstacles, paintSpaceAt, pointInPolygon, project, roomAt, roomOfItem, sub, topFloor, wallDir, wallLength, withRoomTypes, type DoorPose, type ERoom, type FixtureItem as EItem, type P2, type VariantState } from '../../engine/building'
import { buildBuilding } from '../../engine/buildBuilding'
import { newId } from '../../core/model/ids'
import { House, Lift, isOpenByDefault } from '../../engine/House'
import { Walk, MovePad, pick, type Glide, type Hit, type Move, type WalkState } from '../../engine/Walk'
import { AdditionTags, LineWarmup, OpeningDims, PlotDims, RoomLabels, Tapes, WallDims, labelHost, type Tape } from '../../engine/Annotations'
import { ColourPanel, EntranceChoice, FurniturePanel, IdeasBar, Menu, OAK_SWATCH, PAINTS, shortName, type RoomCtx, type Selection } from '../../engine/EditPanel'
import { palettesFor, setFloorSurface } from '../../engine/palettes'
import { FABRICS, FIXTURE_DEFAULTS, Fixtures, KITCHEN_BENCHTOPS, KITCHEN_FRONTS, WOOD_FINISHES, type FixtureItem, type FixtureType } from '../../engine/Fixtures'
import { Stair, StairRailings } from '../../engine/Stair'
import { CanvasBridge, Carry, DragController, Guides, HoverTracker, cancelDrag, dragActive, dropCarried, itemUnder, resolveHit, restoreCarried, rotateDragged, skipInPlan, useGuideActive, type CanvasApi, type CarryState } from '../../engine/Editing'
import { axes, copyItem, footprint, normDeg, overlapWhat, snapPose, wallFaces, type Pose } from '../../engine/placement'
import { Site } from '../../engine/Site'
import { activeVariant, baseVariant, canRedo as storeCanRedo, canUndo as storeCanUndo, edit, editInSuggestion, keepMergeOpen, redo, setFirstIdeaName, undo, variantsSnapshot } from '../../engine/store'
import { dayParts, sunPosition, sunsetHour, type DayPart } from '../../core/geometry/sun'
import { Effects, QualitySelect, RoomLights, Snapshot, SunLight, renderDpr } from '../../engine/Render'
import { TreeFade } from '../../engine/treeFade'
import { DraftPreview, GardenControl, GardenScene, GardenWarnings, gardenDrag, getDraft, setDraft, useDraft } from '../../engine/Garden'
import { GardenPanel, finishDraft, placeGarden } from '../../engine/GardenPanel'
import { GARDEN_DEFAULTS, centroidOf, checkItem, gardenDefault, gardenObstacles, movedItem, newGardenItem, outlinesOf, platformOf, polysOverlap, standHeight, type GardenItem, type GardenType } from '../../engine/garden'
import { AnchorDriver, CameraRig, CompassDriver, planFloorOf, planViewId, type ViewCmd, type ViewId, type ViewReq } from '../../engine/Camera'
import { Guide, Icon, Toast, guideSeen, type IconName } from '../../engine/ui'
import { Probe, testMode, type HouseProbe } from '../../engine/testMode'
import { env } from '../../app/env'
import { AutoFurnish } from './AutoFurnish'
import { CatalogPanel, FURNITURE_MIME } from './CatalogPanel'
import { catalog, STYLES, type StyleId } from './catalog'
import { placeNewItem, roomForNewItem, whereFromWalker } from './catalog/placeNew'
import { applySwap, swapCandidates } from './catalog/swap'
import { SwapStrip } from './SwapStrip'
import type { StudioProps } from './contract'
import { frameOf, ideaFromVariant, projectFor } from './design/bridge'
import { applyFurnish, isExample, planFurnish, styleMaterials } from './design/furnish'
import { useDesignSync } from './design/useDesignSync'
import { undoKeeper } from './design/undoSave'
import { SHARE_LABEL, StudioHead } from './StudioHead'
import { EYE, PARTS, definite, describeHover, roomsInSight, sightOf, viewsOf, walkSpot, walkStarts, type Start } from './places'
import { engineTypeOf } from '../../engine/buildBuilding'
import { CUT_HEIGHT, toCamera } from '../../engine/cutaway'
import { areaCentroid, borderWalls, roomPoly } from '../../engine/roomCam'
import { RoomVeil, VEIL_DARK, VEIL_LIGHT } from '../../engine/RoomVeil'
import { useRoomFocus, type Via } from './house/useRoomFocus'
import { itemOf, type OwnPiece } from './own/kinds'
import { HOUSE_NAMING, floorDisplayName, roomAgree, roomDisplayName, roomInSentence } from './house/roomNames'
import { PLAIN_NAMING, RoomNamingContext, roomsPhrase } from '../../engine/roomNaming'
import { HouseChrome, type ScreenRect, type SheetId } from './house/HouseChrome'
import type { HouseTab } from './house/HouseList'
import { PlateDriver } from './house/NamePlates'
import type { Cover } from './house/Sheet'
import { WALK_FOV, clampFov, readPref, storageWorks, writePref, type LastPlace, type TipId } from './house/prefs'
import { agree, floorWord as floorWordOf, friendlyName, houseLabel, itWord, keepsFittings, listedRooms, pieceDefinite, pieceIndefinite } from './house/names'
import { floorSamples, offerWhole, shareInside } from './house/wholeRoom'
import { clockText } from './house/SettingsSheet'
import { carveColumns, fitsIn, limitPose, pushInside } from '../../engine/dragLimit'
import { MoveDisc, TurnRing, moveDisc } from '../../engine/MoveDisc'
import { SelectionDock, type ColourSet, type NudgeDir, type SelRow } from './house/SelectionDock'
import { FurnishStrip } from './house/FurnishStrip'
import { entryOf } from './catalog/swap'
import { groupOf } from './house/groups'
import { BEFORE, PaintDock, type PaintOption } from './house/PaintDock'
import { PickedOutline } from './house/PickedOutline'
import { OutsidePaint, type OutsideTab } from './house/OutsidePaint'
import { WalkChrome } from './house/WalkChrome'
import { FLOOR_COLOURS, MORE_FLOORS, MORE_WALL_COLOURS, WALL_COLOURS, colourWord, floorChoiceOf, floorPattern, nameOf } from './house/colourNames'
import { SEATS, TERRACE, terracePlace } from '../../engine/terrace'
import { Modes } from './own/Modes'
import { useHouseFurniture } from './own/useHouseFurniture'
import hs from './house/house.module.css'
import './studio.css'

type Mode = 'oversikt' | 'ga'
/** none: Titta; farg: Färger och material. Walls, doors and windows are corrected in the 2D check, never here. */
type Tool = 'none' | 'measure' | 'mobel' | 'tradgard' | 'farg'

// test mode (?e2e=1) pins the date, so a golden screenshot does not change with the calendar
// the gift house opens on a summer day: in November the sun is too low at noon to show the house well
const today = testMode?.date ?? (env.gift ? `${new Date().getFullYear()}-06-15` : localDate())
/** Where a plan view cuts a stair, above the floor: what is under the upper run stays in view, as on a drawing. */
const PLAN_CUT = 1.9
/** The house build: in a room, a thing in another room on her side that reaches higher than this (m) is hidden with the cut walls. */
const TALL_IN_FRONT = 1.5
/** The heights the house build cuts the stair at (a floor seen from above, a room over the stair), kept ready (Stair `warm`). */
const STAIR_CUTS = [PLAN_CUT, CUT_HEIGHT] as const

const ALL_TOOLS: { id: Tool; label: string; icon: IconName; key: string }[] = [
  { id: 'none', label: 'Titta', icon: 'titta', key: '' },
  { id: 'mobel', label: 'Möblera', icon: 'mobel', key: 'F' },
  { id: 'tradgard', label: 'Trädgård', icon: 'trad', key: 'T' },
  { id: 'farg', label: 'Färger', icon: 'farg', key: 'C' },
]

/** Hides its labels while something is dragged, so they do not cover the drag's own guides. */
function QuietWhileDragging({ children }: { children: ReactNode }) {
  return useGuideActive() ? null : <>{children}</>
}

const isEditing = (t: Tool) => t === 'mobel'
const COARSE = '(pointer: coarse)'
const coarseNow = () => typeof window !== 'undefined' && !!window.matchMedia?.(COARSE).matches
/**
 * A touch screen: no keys to name in the hints, and the bar of the selected thing docks at the
 * bottom of the picture. Read live, so an iPad with a trackpad attached gets the mouse behaviour.
 */
function useCoarse() {
  const [coarse, setCoarse] = useState(coarseNow)
  useEffect(() => {
    const mq = window.matchMedia?.(COARSE)
    if (!mq) return
    const on = () => setCoarse(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return coarse
}
/** "Vrid" turns a quarter at a time; the keys and the panel keep the fine 15° steps. */
const QUARTER = 90
/** How long a tap in Titta waits on a touch screen before it selects: the double-tap window (Camera.tsx) and a little. */
/** walking: a door shuts this long after she has left it behind (ms) */
const DOOR_LINGER_MS = 600
const DOUBLE_TAP_MS = 470
/** How long a toast with Ångra stays. */
const UNDO_MS = 6000
/** The house build: a message without a button stays this long (she reads slowly, and a slow frame eats into it). */
const HOUSE_SAY_MS = 6000
/** The house build: a message with Ångra stays at least this long, then until her next action. */
const STICKY_MS = 10_000
/** The house build, landscape: how much an empty room's card lifts the room (lens shift only, never a new fit). */
const EMPTY_CARD_LIFT = 100
/** The house build: arrow presses this close together are one undo step. */
const MERGE_KEYS_MS = 1500
/** The house build: how long the hint about another room stays after the piece was let go at the wall. */
const PUSH_HINT_MS = 6000
/** The house build: how far into a room the near wall's knee-high rest hides what stands against it (m). */
const NEAR_HIDES = 1.2
/** The house build: the least a piece is hit across, in metres (a lamp, a vase). */
const HIT_MIN = 0.5
/** The house build: how many selections the dock's "Dra fåtöljen dit du vill ha den." is shown for. */
const SEL_HINTS = 3
/** Måla rummet: the tilt each tab looks from, so what is painted fills the picture (spec 2.6). */
type PaintTabId = 'walls' | 'floor' | 'fronts' | 'benchtop'
const PAINT_TILT: Record<PaintTabId, number> = { walls: 36, floor: 58, fronts: 36, benchtop: 58 }
/** Walking in the house build starts looking this far down (radians), so the floor she can tap to walk there is in sight. */
const WALK_PITCH = -0.28
/** Garden things that can stand on the terrace (the "Passar på terrassen" tiles), in this order. */
const TERRACE_KINDS: GardenType[] = ['bord-mosaik', 'stol-jarn', 'bank-jarn', 'matgrupp-ute', 'loungesoffa', 'solstolar', 'parasoll', 'grill', 'kruka-terrakotta', 'planteringslåda', 'lyktstolpe']
/** A long compound word with soft hyphens where it may break (a tile's name in two lines). */
const softHyphens = (name: string) => name.replace(/^(Planterings|Terrakotta|Mosaik|Lounge)(?=\p{Ll}{3})/u, '$1\u00ad')
/** What on the terrace is hers to move, list and clear (its own things and the seats), never a tree or a hedge. */
const TERRACE_THINGS = new Set<string>([...TERRACE_KINDS, ...SEATS, 'egen'])
/** What a piece stands in, as she would name it: "väggen", "trappan", "pelaren", "soffbordet". */
const inTheWay = (what: string) => (what === 'en vägg' ? 'väggen' : what === 'trappan' || what === 'pelaren' ? what : pieceDefinite(what) ?? what)
/** An arch (valvbåge) is open underneath: in the house build a piece may stand under it. */
const archOpen = (o: FixtureItem) => o.type === 'valvbage'
/** Metres with a decimal comma: 2.1 → "2,1". */
const metres = (v: number) => (Math.round(v * 10) / 10).toLocaleString('sv-SE')
/** The windows-and-doors question is asked once per visit. */
let framesAsked = false
/** Keys go to a text field; a drop-down has no undo of its own, so Ctrl+Z and Ctrl+Y still reach the studio there. */
const typing = (e: KeyboardEvent) => {
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'SELECT' && (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) return false
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
}
const m2 = (a: number) => a.toLocaleString('sv-SE')
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const clock = (h: number) => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
/** The step the shown idea is at: which idea, and its state object (a new one after every change). */
type Step = { id: string | null; state: unknown }
const stepNow = (): Step => ({ id: variantsSnapshot().activeId, state: activeVariant()?.state ?? null })
const sameStep = (a: Step, b: Step) => a.id === b.id && a.state === b.state
const canRedoNow = () => variantsSnapshot().future.length > 0
const closeMenu = (el: HTMLElement) => { const d = el.closest('details'); if (d) d.open = false }
/** On a narrow screen the panel is under the picture: show the picture when something is added from it. */
const showView = () => { if (window.matchMedia?.('(max-width: 900px)').matches) document.querySelector('.viewer .canvas')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }

/** The picture with the home's name in its lower left corner; the picture as it was when that fails. */
async function stampName(blob: Blob, text: string): Promise<Blob> {
  try {
    const img = await createImageBitmap(blob)
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')
    if (!g) return blob
    g.drawImage(img, 0, 0)
    const fs = Math.max(14, Math.round(img.width / 48)), pad = Math.round(fs * 0.55)
    g.font = `600 ${fs}px system-ui, -apple-system, sans-serif`
    const w = g.measureText(text).width
    g.fillStyle = 'rgba(255, 255, 255, 0.85)'
    g.fillRect(pad, img.height - fs - pad * 3, w + pad * 2, fs + pad * 2)
    g.fillStyle = '#1d1f1c'
    g.textBaseline = 'middle'
    g.fillText(text, pad * 2, img.height - pad * 2 - fs / 2)
    return await new Promise<Blob>(res => c.toBlob(b => res(b ?? blob), 'image/png'))
  } catch {
    return blob
  }
}

/** Counts the first frames of the scene and reports once that the home is on screen. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const n = useRef(0)
  useFrame(() => { if (++n.current === 3) onReady() })
  return null
}

let walkKey = 0
/** a new key restarts the walk from its start, also from the same start as last time */
const nextWalkKey = (k: string) => `${k}-${++walkKey}`

export default function Studio(props: StudioProps) {
  const { project: studioProject, site, design, readOnly, onDesignChange, features, saveState, persistence, notices, onRequest, onEvent } = props
  // the home alone: the ideas (furniture, colours, garden) lie on top as the engine's variants
  const houseProject = useMemo(() => projectFor(studioProject.meta, studioProject.model, site), [studioProject, site])
  const base = useMemo(() => buildBuilding(houseProject, null), [houseProject])
  const frame = useMemo(() => frameOf(houseProject, base), [houseProject, base])
  // the gift build keeps each idea's undo steps on this device, so Ångra works after a reload
  const undoKeep = useMemo(() => (features.house && !readOnly && persistence ? undoKeeper(studioProject.meta.id) : null), [features.house, readOnly, persistence, studioProject.meta.id])
  useEffect(() => () => undoKeep?.dispose(), [undoKeep])
  const vs = useDesignSync({ project: houseProject, frame, design, readOnly, onDesignChange, undo: undoKeep })
  const can = {
    furnish: !readOnly && features.furnish !== false,
    autoFurnish: !readOnly && features.furnish !== false && features.autoFurnish !== false,
    colours: !readOnly && features.colours !== false,
    garden: !readOnly && features.garden !== false,
    ideas: !readOnly && features.ideas !== false,
    walk: features.walk !== false,
    snapshot: features.snapshot !== false,
    sun: features.sun !== false,
    measure: features.measurements !== false,
  }
  const t0 = useRef(typeof performance !== 'undefined' ? performance.now() : 0)
  const onReady = useCallback(() => {
    onEvent?.({ type: 'ready', levels: base.floors.length, rooms: base.floors.reduce((n, f) => n + f.rooms.length, 0), ms: Math.round(performance.now() - t0.current) })
  }, [onEvent, base])
  const touch = useCoarse()
  /** what a press is called: with a finger she presses, with a mouse she clicks */
  const tapWord = touch ? 'Tryck' : 'Klicka'
  const house = !!features.house
  // the panels of the plain studio know two places: her own part of the database is, to them, kept on this device too
  const plainKept = persistence === 'account' ? 'device' : persistence
  // the house build: an arch stands open underneath, so a piece under it stands in nothing; a pilaster is in the way
  const passable = useMemo(() => (house ? { passable: archOpen, columns: true } : undefined), [house])
  const active = vs.variants.find(v => v.id === vs.activeId) ?? null
  // "Som det ser ut i dag": the locked base idea, when the project has one
  const baseIdea = baseVariant()
  const [preview, setPreview] = useState<VariantState | null>(null)
  const showAdditions = true
  // Före (or "Som i dag"): the home as it is, while an idea of her own is chosen
  const [before, setBefore] = useState(false)
  const comparing = before && !!active && !active.base
  const full = useMemo(() => applyVariant(base, comparing ? baseIdea?.state ?? null : preview ?? active?.state ?? null), [base, active, preview, comparing, baseIdea])
  const b = useMemo(() => (showAdditions ? full : hideAdditions(full)), [full, showAdditions])
  // any change to the idea (an edit, an undo) shows the idea again
  useEffect(() => { setBefore(false) }, [active?.state])

  const [mode, setMode] = useState<Mode>('oversikt')
  // a home without a roof opens looking into its rooms; a house opens seen from outside
  const openPlan = base.roofKind === 'none'
  /** 'alla': the whole house; a number: that floor and those under it, with everything above lifted away */
  const [cut, setCut] = useState<'alla' | number>(openPlan ? base.entry : 'alla')
  const [tool, setTool] = useState<Tool>('none')
  const [view, setView] = useState<ViewCmd>({ seq: 0, req: { kind: 'view', id: openPlan ? planViewId(base.entry) : 'snett' }, instant: true })
  const [chip, setChip] = useState<string>(openPlan ? planViewId(base.entry) : 'snett')
  // turned by hand since the view was chosen: the view's button no longer shows as chosen
  const [byHand, setByHand] = useState(false)
  // the gift build starts without measurements: a calm picture first
  const [showDims, setShowDims] = useState(!features.house)
  const [showRooms, setShowRooms] = useState(true)
  const [showFurniture, setShowFurniture] = useState(true)
  const [showSite, setShowSite] = useState(true)
  const [sel, setSel] = useState<Selection | null>(null)
  const selNow = useRef(sel)
  selNow.current = sel
  // a tap waiting for the double-tap window to pass (tapHit), and the latest handleHit to run it with
  const tapWait = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hitNow = useRef<(h: Hit) => void>(() => {})
  useEffect(() => () => { if (tapWait.current) clearTimeout(tapWait.current) }, [])
  // the last selection a tap in Titta made, and what was selected before it
  const tapSel = useRef<{ before: Selection | null; at: number } | null>(null)
  // when a flight began, until the tap that started it has been let through without selecting
  const skipTap = useRef(0)
  // a double tap (or double click) flies there: what its first tap selected is taken back, and its
  // second tap selects nothing. `firstAt` (a double tap) says when the first tap was handled; a
  // slow frame can hold the second tap back past the tap's wait, so time alone cannot tell.
  const onFly = useCallback((firstAt?: number) => {
    if (tapWait.current) { clearTimeout(tapWait.current); tapWait.current = null }
    const now = performance.now()
    skipTap.current = now
    const t = tapSel.current
    if (t && (firstAt != null ? t.at >= firstAt - 20 : now - t.at < 900)) { tapSel.current = null; setSel(t.before) }
  }, [])
  const [roomCtx, setRoomCtx] = useState<RoomCtx | null>(null)
  const [doors, setDoors] = useState<Record<string, boolean>>({})
  /** the doors that stand open because she walked up to them, each with the way it swung */
  const [autoDoors, setAutoDoors] = useState<Record<string, DoorPose>>({})
  const [tapes, setTapes] = useState<Tape[]>([])
  const [walk, setWalk] = useState<WalkState | null>(null)
  const [hover, setHover] = useState<Hit | null>(null)
  const [overHit, setOverHit] = useState<Hit | null>(null)
  const [date, setDate] = useState(today)
  const [hour, setHour] = useState(testMode?.hour ?? 14)
  const [start, setStart] = useState<Start | null>(null)
  const [startKey, setStartKey] = useState('start-0')
  const [carryId, setCarryId] = useState<string | null>(null)
  const [placing, setPlacing] = useState(false)
  // "Jämför med hur huset ser ut i dag": nothing stays selected while she looks at the house as it is
  const setComparing = (v: boolean) => { setBefore(v); if (v) { setSel(null); setPlacing(false) } }
  const [colours, setColours] = useState(false)
  const [guide, setGuide] = useState(() => !testMode && !readOnly && !guideSeen())
  // she has started: the first-visit cards step aside for this visit (they come back next time
  // until she closes them herself)
  useEffect(() => { if (tool !== 'none') setGuide(false) }, [tool])
  type ToastAction = { label: string; run: () => void; id?: string }
  const [toast, setToastState] = useState<{ text: string; action?: ToastAction; more?: ToastAction; ms?: number; seq: number; step?: Step; sticky?: boolean; at?: number } | null>(null)
  // the house build's Ångra goes to the room the step was made in first (set once the room focus exists)
  const undoNow = useRef<() => void>(() => undo())
  // the house build's arrow keys (set with the selection dock's steps)
  const keyNudgeRef = useRef<(it: FixtureItem, d: P2) => void>(() => {})
  // how many times she has been told to tap a piece before dragging it (this visit)
  const dragTold = useRef(0)
  const toastSeq = useRef(0)
  /** A short message over the picture; with `action` (Ångra) it stays a little longer. */
  // when the last message was given: one given by the same action (where a new piece stands) is
  // kept when the copy of "Som det ser ut i dag" is told about
  const saidAt = useRef(-Infinity)
  // the house build gives her time to read a message: six seconds (the product keeps its three)
  const sayMs = house ? HOUSE_SAY_MS : undefined
  const say = useCallback((text: string, action?: { label: string; run: () => void }, ms?: number) => {
    saidAt.current = performance.now()
    setToastState(text ? { text, action, ms: ms ?? (action ? UNDO_MS : sayMs), seq: ++toastSeq.current } : null)
  }, [sayMs])
  const setToast = say
  /**
   * A message with Ångra for the step just made. The button undoes that step only: once another
   * change lands the message goes (see the effect below), and a late tap does nothing.
   */
  // the house build: a message with Ångra stays at least ten seconds, and until her next action (spec 2.5.4)
  const stickyUndo = house
  const sayUndo = useCallback((text: string, opts: { sticky?: boolean; more?: ToastAction } = {}) => {
    if (stickyUndo && opts.sticky == null) opts = { ...opts, sticky: true }
    const step = stepNow()
    const run = () => { if (sameStep(step, stepNow())) undoNow.current() }
    setToastState({ text, action: { label: 'Ångra', run, id: 'toast-undo' }, ms: UNDO_MS, seq: ++toastSeq.current, step, ...(opts.sticky ? { sticky: true, at: performance.now() } : {}), ...(opts.more ? { more: opts.more } : {}) })
  }, [])
  useEffect(() => { setToastState(t => (t?.step && !sameStep(t.step, stepNow()) ? null : t)) }, [vs])
  // Fler verktyg: the mouse is captured while walking only when she asks for it
  const [lockMouse, setLockMouse] = useState(false)
  // how wide she sees while walking (vertical degrees); the tests keep the angle the pictures were made with
  const [walkFov, setWalkFovState] = useState(() => testMode ? 45 : clampFov(readPref<number>('synfalt') ?? WALK_FOV))
  const setWalkFov = (v: number) => { const f = clampFov(v); setWalkFovState(f); writePref('synfalt', f === WALK_FOV ? null : f) }
  // Färger, a floor: just this room, or the whole floor
  const [floorScope, setFloorScope] = useState<'rum' | 'plan'>('rum')
  // a colour for all windows and doors, waiting for her yes
  const [framesPending, setFramesPending] = useState<string | null>(null)
  // Byt ut: the strip of other pieces of the same kind
  const [swapOpen, setSwapOpen] = useState(false)
  // a new piece pulses once where it landed
  const [pulseId, setPulseId] = useState<string | null>(null)
  // Titta: the hint goes once she has turned the view herself
  const [turned, setTurned] = useState(false)
  // the walk's tip line fades after a few seconds
  const [walkTip, setWalkTip] = useState(true)
  // the picture was lost (iPad Safari drops WebGL under memory pressure): a new canvas is mounted
  const [canvasKey, setCanvasKey] = useState(0)
  const [lost, setLost] = useState(false)
  const [shot, setShot] = useState(0)
  const carry = useRef<CarryState | null>(null)
  const free = useRef(false)
  const move = useRef<Move>({ f: 0, s: 0 })
  const api = useRef<CanvasApi | null>(null)
  const aside = useRef<HTMLElement>(null)
  const compass = useRef<HTMLSpanElement>(null)
  const anchorEl = useRef<HTMLDivElement>(null)
  // for the browser tests in development: the building and screen points of the scene
  useEffect(() => { if (env.dev) (window as unknown as { __nya3d?: unknown }).__nya3d = { b, api, sel } })
  // the labels' HTML goes in here (see labelHost)
  const host = useCallback((el: HTMLDivElement | null) => { labelHost.current = el }, [])

  // the wells of outdoor steps that lead down into the ground: the ground is opened over them
  const outdoorWells = useMemo(() => b.steps.flatMap(os => (os.pit ? [os.pit] : [])), [b.steps])
  const isOpen = useCallback((o: Parameters<typeof isOpenByDefault>[0], w: Parameters<typeof isOpenByDefault>[1]) => doors[o.id] ?? (autoDoors[o.id] ? true : isOpenByDefault(o, w)), [doors, autoDoors])
  // every door open: what a leaf may swing into, and what a walk to a tapped spot plans its way by (the doors open as she comes)
  const openObs = useMemo(() => [...obstacles(b, () => true, { skipItem: carryId ?? undefined }), ...gardenObstacles(b)], [b, carryId])
  // the doors as drawn: those she opened herself, and those that opened for her
  const shownDoors = useMemo(() => ({ ...Object.fromEntries(Object.keys(autoDoors).map(id => [id, true])), ...doors }), [doors, autoDoors])
  const obs = useMemo(() => [...obstacles(b, isOpen, { skipItem: carryId ?? undefined }), ...gardenObstacles(b)], [b, isOpen, carryId])
  // the middle of the house and half its width: the trees in the line of sight to it give way while orbiting (treeFade.tsx)
  const treeHouse = useMemo(() => {
    const bb = b.bbox
    return { at: [(bb.minX + bb.maxX) / 2, b.ground + (b.levels.eave - b.ground) / 2, -(bb.minY + bb.maxY) / 2] as [number, number, number], radius: Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY) / 2 }
  }, [b.bbox, b.ground, b.levels.eave])
  const hb = b.bbox
  const focus: P2 = [(hb.minX + hb.maxX) / 2, (hb.minY + hb.maxY) / 2]
  const distances = useMemo(() => (b.plot.length > 2 ? boundaryDistances(b.plot, b.footprint) : []), [b.plot, b.footprint])
  const place = testMode?.place ?? b.geo
  const sun = sunPosition(date, hour, place)
  const dark = sun.elevation < 2
  const parts = useMemo(() => dayParts(date, place), [date, place.lat, place.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  const VIEWS = useMemo(() => viewsOf(b, { house: features.house }), [b.site, b.floors, features.house]) // eslint-disable-line react-hooks/exhaustive-deps
  const STARTS = useMemo(() => walkStarts(b, obs, { house: features.house }), [b, obs, features.house])
  const TOOLS = useMemo(() => ALL_TOOLS.filter(t => (t.id === 'none' ? !readOnly : t.id === 'mobel' ? can.furnish : t.id === 'tradgard' ? can.garden && b.plot.length > 2 : can.colours)), [b.plot.length, readOnly, can.furnish, can.garden, can.colours])
  // the house build's light: morning at 8, day at 13, a golden evening (sunset minus 45 minutes) and
  // night at 21; the product keeps its own times of day
  const lightParts = useMemo<Record<DayPart, number>>(() => (house ? { morgon: 8, dag: 13, kvall: Math.round((sunsetHour(date, place) - 0.75) * 4) / 4, natt: 21 } : parts), [house, parts, date, place.lat, place.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  const part = (Object.keys(lightParts) as DayPart[]).find(k => Math.abs(lightParts[k] - hour) < 0.3) ?? null

  const walking = mode === 'ga'
  const editing = isEditing(tool) && !comparing
  // Trädgård: the plot, its own panel and its own way of moving things
  const gardening = tool === 'tradgard'
  const withPanel = tool === 'mobel' || tool === 'tradgard' || tool === 'farg'
  const draft = useDraft()
  const visibleFloors = useMemo(() => b.floors.map((_, i) => i).filter(i => walking || cut === 'alla' || i <= cut), [b.floors, walking, cut])
  const showRoof = walking || cut === 'alla'
  const curFloor = walking ? walk?.floorIdx ?? b.entry : cut === 'alla' ? b.entry : cut
  const planFloor = walking || cut === 'alla' ? null : cut
  // the plot's measurements belong to the views from above; from the street they only cover the house
  const fromAbove = !walking && (cut !== 'alla' || chip === 'tomt' || chip === 'rum')
  // on the stair the walker is above the rooms under it (the pantry), so no room is named
  // (her floor changes 0.4 m under the next one: the whole flight counts, between the two floors' levels)
  const onStair = walking && !!walk && b.stairs.some(st => walk.feet > b.floors[st.from].level + 0.15 && walk.feet < (b.floors[st.to]?.level ?? Infinity) - 0.02 && st.steps.some(step => pointInPolygon(walk.p, step.polygon)))
  // a small room (the walk-in closet) is seen from its door in the room next to it: while she stands
  // there the room she chose is the one named, and the menu and Möblera stay on it
  const [doorOf, setDoorOf] = useState<{ fi: number; name: string; p: P2 } | null>(null)
  const lookIn = doorOf && walking && walk && !onStair && walk.floorIdx === doorOf.fi && Math.hypot(walk.p[0] - doorOf.p[0], walk.p[1] - doorOf.p[1]) < 0.5
    ? b.floors[doorOf.fi]?.rooms.find(r => r.name === doorOf.name) ?? null : null
  const room = lookIn ?? (walking && walk && !onStair ? roomAt(b, walk.p, walk.floorIdx) : null)
  // walking: only the labels of rooms she can see (her own, and those not behind a wall), worked
  // out again for every quarter metre she walks
  const walkFloor = walking && walk ? walk.floorIdx : -1
  const sight = useMemo(() => (walkFloor >= 0 ? sightOf(b, obs, walkFloor) : null), [b, obs, walkFloor])
  const walkCell = walk ? `${Math.round(walk.p[0] * 4)},${Math.round(walk.p[1] * 4)}` : ''
  const seenRooms = useMemo(() => (sight && walk ? roomsInSight(b, sight, walk.floorIdx, walk.p) : null), [sight, walkCell]) // eslint-disable-line react-hooks/exhaustive-deps
  const labelSeen = useCallback((r: ERoom) => !seenRooms || seenRooms.has(r.id), [seenRooms])
  const floorLevel = useCallback((f: string) => b.floors.find(x => x.name === f)?.level ?? 0, [b])
  // the flat ceiling over an item (for hood chimneys and flues); under the old roof that is the collar ceiling
  const ceilingAbove = useCallback((it: FixtureItem) => {
    const fi = itemFloor(b, it), f = b.floors[fi]
    return b.roofKind === 'legacy' && fi === topFloor(b) ? b.levels.collar : f.level + f.ceilingHeight
  }, [b])
  const ceilingAtFloor = useCallback((f: string, p: P2) => ceilingAt(b, Math.max(0, b.floors.findIndex(x => x.name === f)), p), [b])
  const items = useMemo(() => withRoomTypes(b) as FixtureItem[], [b])
  const kitchen = useMemo(() => ({ fronts: b.materials.fronts, benchtop: b.materials.benchtop }), [b.materials.fronts, b.materials.benchtop])

  // the selected thing's properties are at the top of the panel
  useEffect(() => { if (sel) aside.current?.scrollTo({ top: 0, behavior: 'smooth' }); setColours(false); setPlacing(false); setFloorScope('rum'); setSwapOpen(false); setFramesPending(null) }, [sel?.id, sel?.kind]) // eslint-disable-line react-hooks/exhaustive-deps

  // The gift build: the picture ends inside the screen whatever the bars above it take (on an iPad
  // in landscape the two rows of views pushed its bottom, and the docked buttons, off the screen).
  useLayoutEffect(() => {
    const el = labelHost.current
    if (!house || !el) return
    const viewer = el.parentElement
    const measure = () => viewer?.style.setProperty('--canvas-top', `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`)
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el.closest('.studiostack') ?? document.body)
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [house])

  // ---------- the ideas ----------
  // Another idea is shown: what was selected, being placed or drawn belonged to the one before. An
  // edit on "Som det ser ut i dag" makes a copy of it ("Min idé") and goes on in the copy: that is
  // told once, calmly, and keeps the selection, since the copy holds the same things.
  // the house build: the state a suggestion left (runFurnish), and an Ångra that replaces it, which says nothing
  const furnished = useRef<unknown>(null)
  const quietUndo = useRef(false)
  // the house build: what the last Ångra brought back, said ("Golvet i köket är som förut."), for the message below too
  const undoSaid = useRef<string | null>(null)
  const ideaWas = useRef<{ activeId: string | null; ids: Set<string>; base: boolean; name: string }>({ activeId: vs.activeId, ids: new Set(vs.variants.map(v => v.id)), base: !!active?.base, name: active?.name ?? '' })
  useEffect(() => {
    const was = ideaWas.current
    ideaWas.current = { activeId: vs.activeId, ids: new Set(vs.variants.map(v => v.id)), base: !!active?.base, name: active?.name ?? '' }
    if (vs.activeId === was.activeId) return
    // Ångra took away the step that made the idea, so the idea went with it: say so, with the way back
    const quiet = quietUndo.current
    quietUndo.current = false
    if (vs.cause === 'undo' && was.activeId && !vs.variants.some(v => v.id === was.activeId) && !quiet) {
      setToastState({ text: house ? undoSaid.current ?? 'Ångrat.' : `Idén ${was.name} är borttagen.`, action: { label: 'Gör om', run: () => { if (canRedoNow()) redo() } }, ms: UNDO_MS, seq: ++toastSeq.current, step: stepNow() })
    }
    const copied = !!vs.activeId && !was.ids.has(vs.activeId) && vs.cause !== 'undo' && vs.cause !== 'redo' && storeCanUndo()
    if (copied) {
      // told with the message already there (a removal with its Ångra), not in place of it
      const told = 'Vi gjorde en egen idé åt dig, så huset som det är i dag finns kvar.'
      // the house build never mentions the copy: she has one house, named "Mitt hus" where it shows
      if (was.base && vs.cause === 'user' && !house) setToastState(t => ((t?.step && sameStep(t.step, stepNow())) || (t && performance.now() - saidAt.current < 500) ? { ...t, text: `${t.text} ${told}`, ms: Math.max(t.ms ?? 0, 6000) } : { text: told, seq: ++toastSeq.current }))
      return
    }
    setSel(null); setPlacing(false); setDraft(null)
  }, [vs]) // eslint-disable-line react-hooks/exhaustive-deps

  // after Ångra, what came back is selected, so she sees it
  const itemsWere = useRef<Set<string>>(new Set())
  useEffect(() => {
    const now = new Set(b.items.filter(i => i.furniture).map(i => i.id))
    if (vs.cause === 'undo') {
      const back = [...now].filter(id => !itemsWere.current.has(id))
      if (back.length === 1) { const it = b.items.find(i => i.id === back[0]); if (it) setSel({ kind: 'item', id: it.id, floor: it.floor }) }
    }
    itemsWere.current = now
  }, [b]) // eslint-disable-line react-hooks/exhaustive-deps

  // the room the Möblera list follows: where the walker is. Once she leaves the house it lets go of
  // the room the walk ended in (unless she chose one since), so a piece added from the overview goes
  // to the living room and not to the hall she walked out through
  const walkCtx = useRef<RoomCtx | null>(null)
  useEffect(() => {
    if (walking && walk && room) setRoomCtx(c => (walkCtx.current = c && c.floorIdx === walk.floorIdx && c.name === room.name ? c : { floorIdx: walk.floorIdx, name: room.name }))
    if (!walking && walkCtx.current) {
      const left = walkCtx.current
      walkCtx.current = null
      setRoomCtx(c => (c === left ? null : c))
    }
  }, [walking, room?.name, walk?.floorIdx]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- carrying in first person ----------
  const pickUp = (id: string) => {
    const it = b.items.find(x => x.id === id)
    if (!it || !it.furniture) return
    carry.current = { id, rot: Number(it.rotation_deg) || 0, turned: false, pose: null, bad: false }
    setCarryId(id)
    setSel({ kind: 'item', id, floor: it.floor })
  }
  const endCarry = (commit: boolean) => {
    const c = carry.current
    if (!c) return
    if (commit) dropCarried(b, c)
    else restoreCarried()
    carry.current = null
    setCarryId(null)
  }
  // from the angle shown, which a wall may have squared; walls no longer square it after that
  const turnCarry = (deg: number) => { const c = carry.current; if (c) { c.rot = (Math.round(c.pose?.rot ?? c.rot) + deg) % 360; c.turned = true } }
  useEffect(() => { if (!walking && carry.current) endCarry(false) }, [walking]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- views ----------
  const request = (req: ViewReq, done?: () => void, instant?: boolean) => { setByHand(req.kind !== 'view' && req.kind !== 'room'); setView(v => ({ seq: v.seq + 1, req, done, ...(instant ? { instant } : {}) })) }
  // the same, stable for the room focus (it is called from its effects)
  const requestNow = useRef(request)
  requestNow.current = request
  const requestStable = useCallback((req: ViewReq, done?: () => void, instant?: boolean) => requestNow.current(req, done, instant), [])
  const endWalk = () => {
    if (carry.current) endCarry(false)
    if (document.pointerLockElement) document.exitPointerLock?.()
    setMode('oversikt')
    setHover(null)
  }
  const goView = (id: ViewId, as: Tool = tool) => {
    if (house) {
      // the house build: a floor from above is Hela huset, a dollhouse round which the camera turns;
      // any other view leaves the room or floor she was in
      const pf = planFloorOf(id)
      if (pf != null) { if (walking) endWalk(); setChip(id); rf.goHouse(pf); return }
      if (rf.focus) setRoomCtx(null)
      rf.leave()
    }
    setChip(id)
    setCut(planFloorOf(id) ?? 'alla')
    if (walking) endWalk()
    // beside a panel the rooms matter more than the distance labels round the house
    request({ kind: 'view', id, tight: as === 'mobel' || as === 'farg' })
  }
  const resetView = () => {
    if (walking) { setStartKey(nextWalkKey(start?.key ?? 'start')); return }
    // the house build: the room (or the floor) framed again, from where she looks
    if (house && rf.focus) { rf.focusRoom(rf.focus.floor, rf.focus.room); return }
    if (house && rf.houseFloor != null) { rf.goHouse(rf.houseFloor); return }
    const id = (VIEWS.some(v => v.id === chip) ? chip : cut === 'alla' ? 'snett' : planViewId(cut)) as ViewId
    goView(id)
  }
  /** Walks from a start, flying in from the overview first when coming from outside. */
  const enterWalk = (s: Start, fly = true) => {
    setSel(null); setPlacing(false); setDraft(null)
    if (house) rf.leave()
    setChip('ga')
    if (walking || !fly) {
      setStart(s); setStartKey(nextWalkKey(s.key)); setMode('ga')
      return
    }
    setCut('alla')
    const h = (s.heading * Math.PI) / 180
    const eye: [number, number, number] = [s.p[0], s.feet + EYE, -s.p[1]]
    // (the house build looks a little down from the start: the fly-in ends looking the same way)
    const down = house && !readOnly ? Math.tan(-WALK_PITCH) * 2.6 : 0
    const target: [number, number, number] = [eye[0] + Math.sin(h) * 2.6, eye[1] - down, eye[2] - Math.cos(h) * 2.6]
    request({ kind: 'pose', pos: eye, target, fov: walkFov, walk: true }, () => { setStart(s); setStartKey(nextWalkKey(s.key)); setMode('ga') })
  }
  const rooms = useMemo(() => b.floors.flatMap((f, fi) => [...new Map(f.rooms.map(r => [r.name, r])).values()].map(r => ({ fi, r }))), [b])
  const goRoom = (value: string, via: Via = 'list') => {
    const [fi, ...n] = value.split('|')
    const fIdx = Number(fi), name = n.join('|')
    const r = b.floors[fIdx]?.rooms.find(x => x.name === name)
    if (!r) return
    if (walking) {
      const spot = walkSpot(b, obs, fIdx, r, { house: features.house })
      setDoorOf(roomAt(b, spot.p, fIdx)?.id !== r.id ? { fi: fIdx, name, p: spot.p } : null)
      enterWalk({ key: `rum-${fIdx}|${name}`, label: name, p: spot.p, heading: spot.heading, feet: b.floors[fIdx].level + 0.1 }, false)
      return
    }
    // the house build: the room comes into focus and the camera stays on it
    if (house) { rf.focusRoom(fIdx, name, via); return }
    setChip('rum')
    setCut(fIdx)
    // the room she went to is the one Möblera and Färger work in, also when she opens them later
    setRoomCtx({ floorIdx: fIdx, name })
    request({ kind: 'room', floor: fIdx, room: name })
  }

  // ---------- light ----------
  const anim = useRef<number | null>(null)
  useEffect(() => () => { if (anim.current) cancelAnimationFrame(anim.current) }, [])
  const tweenHour = (to: number) => {
    if (anim.current) cancelAnimationFrame(anim.current)
    const from = hour, t0 = performance.now(), dur = 1500
    let last = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur)
      // about twenty steps a second: the sky and the shadows follow without a render of the page every frame
      if (now - last > 50 || t === 1) { last = now; setHour(Math.round((from + (to - from) * ease(t)) * 100) / 100) }
      anim.current = t < 1 ? requestAnimationFrame(step) : null
    }
    anim.current = requestAnimationFrame(step)
  }

  // ---------- tools ----------
  const chooseTool = (t: Tool) => {
    // the house build, in a room: being there is furnishing it, so Titta is Möblera, and no tool
    // moves the camera away from the room or lets go of it (the garden is outside: that leaves)
    if (house && rf.focus && !walking) {
      const want = tool === t && t !== 'none' ? 'none' : t
      const n: Tool = want === 'none' ? 'mobel' : want
      if (n === tool) return
      setPlacing(false)
      if (carry.current) endCarry(false)
      if (tool === 'tradgard' && n !== 'tradgard') setDraft(null)
      if (n === 'tradgard') goView('tomt', n)
      setSel(null)
      setTool(n)
      return
    }
    const next = tool === t && t !== 'none' ? 'none' : t
    if (next === tool) return
    setPlacing(false)
    if (carry.current) endCarry(false)
    // furniture is arranged and rooms are painted from above: from the closed house, into the
    // ground floor (the facade and the roof are still painted from the outside views)
    if ((next === 'mobel' || next === 'farg') && !walking) goView(planViewId(cut === 'alla' ? b.entry : cut), next)
    // the garden starts with the whole plot from above
    if (next === 'tradgard' && !walking) goView('tomt', next)
    // a plan view is framed again for the panel that closes
    if (next === 'none' && !walking && cut !== 'alla') goView(planViewId(cut), next)
    if (tool === 'tradgard' && next !== 'tradgard') setDraft(null)
    // what was selected belongs to the tool that is left
    setSel(null)
    setTool(next)
  }
  /** Titta → another tool without moving the view, keeping what she tapped selected. */
  const switchQuietly = (t: Tool) => { setPlacing(false); setTool(t) }

  const toggleDoor = (id: string) => {
    const o = b.floors.flatMap(f => f.openings).find(x => x.id === id)
    if (!o || o.kind === 'fönster' || o.kind === 'öppning') return
    const w = b.floors.flatMap(f => f.walls).find(x => x.id === o.wallId)
    const was = doors[id] ?? (autoDoors[id] ? true : isOpenByDefault(o, w))
    // opened by hand while walking: it swings away from her too
    if (!was && mode === 'ga' && walk) setAutoDoors(a => ({ ...a, [id]: doorPose(b, itemFloorOfOpening(o), o, openObs, walk.p) }))
    setDoors(d => ({ ...d, [id]: !was }))
  }
  const itemFloorOfOpening = (o: { floor: string }) => Math.max(0, b.floors.findIndex(f => f.name === o.floor))

  // walking: a door opens for her as she walks up to it and shuts behind her when she has left it
  // (building.ts doorWanted, doorLeft), swinging away from her where it has room (doorPose). A door
  // she opened or shut herself is hers until she has left it. Outside the walk every door rests shut.
  const doorTimes = useRef(new Map<string, number>())
  useEffect(() => {
    if (mode !== 'ga') {
      doorTimes.current.clear()
      setAutoDoors(a => (Object.keys(a).length ? {} : a))
      setDoors(d => (Object.keys(d).length ? {} : d))
      return
    }
    if (!walk) return
    const t = (walk.heading * Math.PI) / 180, heading: P2 = [Math.sin(t), Math.cos(t)], now = performance.now()
    const open: Record<string, DoorPose> = {}, shut: string[] = [], mine: string[] = []
    for (const f of b.floors) for (const o of f.openings) {
      if (o.kind === 'fönster' || o.kind === 'öppning') continue
      const w = f.walls.find(x => x.id === o.wallId)
      if (!w) continue
      // a door of another floor, or of this one while she is on a stair or down on the ground outside, is left behind too
      const here = Math.abs(f.level - walk.feet) < 0.5
      if (!here && !autoDoors[o.id] && doors[o.id] === undefined) continue
      if (!here || doorLeft(o, w, walk.p)) {
        // well clear of it for a moment: it shuts, and what she did to it herself is forgotten
        const since = doorTimes.current.get(o.id) ?? now
        doorTimes.current.set(o.id, since)
        if (now - since > DOOR_LINGER_MS) { if (autoDoors[o.id]) shut.push(o.id); if (doors[o.id] !== undefined) mine.push(o.id) }
        continue
      }
      doorTimes.current.delete(o.id)
      if (!autoDoors[o.id] && doors[o.id] === undefined && doorWanted(o, w, walk.p, heading)) open[o.id] = doorPose(b, b.floors.indexOf(f), o, openObs, walk.p)
    }
    if (Object.keys(open).length || shut.length) setAutoDoors(a => { const next = { ...a, ...open }; for (const id of shut) delete next[id]; return next })
    if (mine.length) setDoors(d => { const next = { ...d }; for (const id of mine) delete next[id]; return next })
  }, [walk, mode, b, doors, autoDoors, openObs])

  const selectItem = (id: string) => {
    const it = b.items.find(x => x.id === id)
    if (!it) return
    // the house build, a room in focus: a piece in another room is never selected
    if (house && rf.focus && !walking && !inFocus(it)) { setSel(null); return }
    if (testMode) selectedAt.current = performance.now()
    setSel({ kind: 'item', id, floor: it.floor })
    const name = roomOfItem(b, it)
    if (name) setRoomCtx({ floorIdx: itemFloor(b, it), name })
  }

  /**
   * The house build, a room in focus: where the camera stands and looks, for placing a new piece in
   * sight. A place counts as in sight when it is in the part of the picture no sheet or dock covers.
   */
  const roomView = (fi: number) => {
    const l = rf.live.current
    const host = document.querySelector('.viewer .canvas')?.getBoundingClientRect()
    if (!l || !host) return undefined
    const h = (l.heading * Math.PI) / 180, back = l.dist * Math.cos((l.elevation * Math.PI) / 180)
    const from: P2 = [l.pivot[0] - Math.sin(h) * back, -l.pivot[2] - Math.cos(h) * back]
    const level = b.floors[fi]?.level ?? 0, ins = rf.insets, m = 24
    const also = (p: P2) => {
      const sp = api.current?.toScreen(p, level + 0.3)
      return !!sp && sp[0] > host.left + ins.l + m && sp[0] < host.right - ins.r - m && sp[1] > host.top + ins.t + m && sp[1] < host.bottom - ins.b - m
    }
    return { from, heading: l.heading, halfFov: 30, range: [0.3, 40] as [number, number], also }
  }
  /**
   * The house build: a place in a room that the near walls' knee-high rest does not hide, seen
   * along `heading`: more than NEAR_HIDES from every wall that faces the camera.
   */
  const clearOfNear = (poly: P2[], heading: number) => {
    const h = (heading * Math.PI) / 180, fw: P2 = [Math.sin(h), Math.cos(h)]
    let area = 0
    for (let i = 0; i < poly.length; i++) { const a = poly[i], c = poly[(i + 1) % poly.length]; area += a[0] * c[1] - c[0] * a[1] }
    // the walls between her and the room: their outward side turned toward the camera
    const near = poly.map((a, i) => [a, poly[(i + 1) % poly.length]] as const).filter(([a, c]) => {
      const e: P2 = [c[0] - a[0], c[1] - a[1]], L = Math.hypot(e[0], e[1]) || 1
      const out: P2 = area > 0 ? [e[1] / L, -e[0] / L] : [-e[1] / L, e[0] / L]
      return out[0] * fw[0] + out[1] * fw[1] < -0.2
    })
    const distTo = (p: P2, a: P2, c: P2) => {
      const e: P2 = [c[0] - a[0], c[1] - a[1]], L2 = e[0] * e[0] + e[1] * e[1] || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]) / L2))
      return Math.hypot(p[0] - a[0] - e[0] * t, p[1] - a[1] - e[1] * t)
    }
    return (p: P2) => near.every(([a, c]) => distTo(p, a, c) >= NEAR_HIDES)
  }
  /** roomView, preferring the places the near wall does not hide (none of those: any place in sight). */
  const placeInSight = (row: string, r: ERoom, fi: number, o: Parameters<typeof placeNewItem>[5] = {}) => {
    const view = roomView(fi)
    if (!view || !r.polygon) return placeNewItem(b, obs, row, r.id, fi, { ...o, view })
    const clear = clearOfNear(r.polygon, view.heading)
    const first = placeNewItem(b, obs, row, r.id, fi, { ...o, view: { ...view, also: (p: P2) => clear(p) && view.also(p) } })
    return first?.inView ? first : placeNewItem(b, obs, row, r.id, fi, { ...o, view })
  }

  /**
   * The house build: the nearest place to a piece where it stands in nothing and inside the room's
   * outline, keeping its turn: the places in `first` before the rings round it (snapped to a wall
   * where one is near). null: none within 5 m.
   */
  /** The house build: the outline a piece in a room stays inside: the room's, with the pilasters against its walls cut out. */
  const limitOf = (fi: number, roomName: string): P2[] | null => {
    const f = b.floors[fi], poly = f?.rooms.find(r => r.name === roomName)?.polygon
    return poly && poly.length > 2 ? carveColumns(poly, f.columns) : null
  }
  const freeSpot = (it: EItem, poly: P2[] | null, first: P2[] = []): Pose | null => {
    const rot = Number(it.rotation_deg) || 0
    const ok = (p: Pose) => (!poly || fitsIn(poly, it.size, p.at, p.rot)) && !overlapWhat(b, it, p, passable)
    const tryAt = (at: P2): Pose | null => {
      const raw: Pose = { at, rot }
      const sn = snapPose(b, it, raw, undefined, true).pose
      return ok(sn) ? sn : ok(raw) ? raw : null
    }
    for (const at of first) { const p = tryAt(at); if (p) return p }
    for (let rad = 0.05; rad <= 5; rad += 0.05) {
      const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.1))
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2
        const p = tryAt([it.at[0] + Math.cos(a) * rad, it.at[1] + Math.sin(a) * rad])
        if (p) return p
      }
    }
    return null
  }

  /**
   * The house build: where a piece that stands on something (a table lamp, a small plant, the
   * advent candlestick) goes in a room: on the top of a table, a chest of drawers or a sideboard
   * there, one she can see first, where nothing stands yet. null: the room has no free top.
   */
  const freeTop = (row: NonNullable<ReturnType<typeof catalog.get>>, fi: number, roomName: string, seen?: (p: P2) => boolean): { at: P2; rot: number; elevation: number; inView: boolean } | null => {
    const w = row.size.w, d = row.size.d
    const hosts = b.items.flatMap(h => {
      const e = h.furniture && itemFloor(b, h) === fi && roomOfItem(b, h) === roomName ? entryOf(h) : undefined
      if (!e?.surfaceAt || h.size[0] < w + 0.04 || h.size[1] < d + 0.04) return []
      const top = (Number(h.elevation) || 0) + (e.surfaceAt / Math.max(0.01, e.size.h)) * h.height
      return [{ h, top, inView: seen ? seen(h.at) : true }]
    }).sort((a, c) => Number(c.inView) - Number(a.inView))
    for (const { h, top, inView } of hosts) {
      const rot = Number(h.rotation_deg) || 0
      const { x } = axes(rot)
      const room = Math.max(0, (h.size[0] - w) / 2 - 0.05)
      // the middle, then toward either end of the top
      for (const off of [0, room, -room, room / 2, -room / 2]) {
        const at: P2 = [h.at[0] + x[0] * off, h.at[1] + x[1] * off]
        const mine = footprint({ size: [w, d] }, { at, rot })
        // something already standing on the top there (corners of either inside the other)
        const taken = b.items.some(o => {
          if (o.id === h.id || itemFloor(b, o) !== fi || Math.abs((Number(o.elevation) || 0) - top) > 0.15) return false
          const theirs = footprint(o, { at: o.at, rot: Number(o.rotation_deg) || 0 })
          return theirs.some(c => pointInPolygon(c, mine)) || mine.some(c => pointInPolygon(c, theirs)) || pointInPolygon(o.at, mine)
        })
        if (!taken) return { at, rot, elevation: Math.round(top * 1000) / 1000, inView }
        if (room < 0.01) break
      }
    }
    return null
  }

  // ---------- adding items ----------
  /** `kind` is a catalogue id, or one of the engine's own item types (a piece read from a link). */
  const addItem = (kind: string, at?: { p: P2; floor: string }, extra: Partial<EItem> = {}, inRoom?: RoomCtx | null) => {
    const row = catalog.get(kind)
    const type = row ? engineTypeOf(row.id) : kind
    const d = row
      ? { label: row.name, size: [row.size.w, row.size.d] as [number, number], height: row.size.h, elevation: row.elevation, furniture: !row.fixed, shape: row.shape === 'round' ? 'rund' : undefined }
      : FIXTURE_DEFAULTS[type as FixtureType]
    if (!d) return
    let p: P2, floor: string
    // the room it is for: the one chosen in the panel (or the one the list follows), else the one the
    // view looks into (ahead of her when she walks, the middle of a plan view), else the living room;
    // never whatever room the middle of the overview from outside happens to fall on
    let target: { fi: number; r: ERoom } | null = null
    const ctx = inRoom ?? roomCtx
    if (at) ({ p, floor } = at)
    else if (walking && walk && !ctx) {
      const h = (walk.heading * Math.PI) / 180
      p = [walk.p[0] + Math.sin(h) * 1.4, walk.p[1] + Math.cos(h) * 1.4]
      // her own floor only: a room of the piece's kind there, else the room ahead
      target = roomForNewItem(b, { looking: { p: roomAt(b, p, walk.floorIdx) ? p : walk.p, floorIdx: walk.floorIdx }, roomTypes: row?.roomTypes, onFloor: walk.floorIdx })
      floor = b.floors[target?.fi ?? walk.floorIdx].name
    } else {
      const el = document.querySelector('.viewer .canvas canvas')?.getBoundingClientRect()
      const c = planFloor != null && el ? api.current?.floorPoint(el.left + el.width / 2, el.top + el.height / 2, b.floors[planFloor].level) ?? null : null
      target = roomForNewItem(b, { chosen: ctx, looking: c && planFloor != null ? { p: c, floorIdx: planFloor } : null, roomTypes: row?.roomTypes })
      p = target?.r.polygon ? centroidOf(target.r.polygon) : target?.r.at ?? focus
      floor = b.floors[target?.fi ?? curFloor].name
    }
    // a free place against a wall of that room, away from its label (catalog/placeNew)
    // walking: a place she can see first, so the piece does not land behind her back
    // the house build, a room in focus: a place she sees, in the free part of the picture, from where the camera stands
    const view = walking && walk && target?.fi === walk.floorIdx ? { from: walk.p, heading: walk.heading, halfFov: 26 }
      : house && rf.focus && !walking && !at && target?.fi === rf.focus.floor ? roomView(target.fi) : undefined
    // the house build: a piece that stands on something goes on a free top in her room (one she
    // sees first), else on the floor; it never hangs in the air
    const surfaceHere = house && !walking && !at && row?.placement === 'surface' && !!target
    const top = surfaceHere ? freeTop(row!, target!.fi, target!.r.name, view && 'also' in view ? view.also : undefined) : null
    const spot = top ? { at: top.at, rot: top.rot, inView: top.inView }
      : target && house && view && !walking ? placeInSight(row?.id ?? type, target.r, target.fi, { ...(extra.size ? { size: extra.size, height: extra.height, elevation: extra.elevation } : {}), ...(surfaceHere ? { asFloor: true, elevation: 0 } : {}) })
      : target ? placeNewItem(b, obs, row?.id ?? type, target.r.id, target.fi, { ...(extra.size ? { size: extra.size, height: extra.height, elevation: extra.elevation } : {}), ...(surfaceHere ? { asFloor: true, elevation: 0 } : {}), view }) : null
    if (spot) p = spot.at
    const id = newId('furn')
    const it: EItem = { id, floor, type, name: d.label, room: '', at: p, size: [...d.size] as [number, number], rotation_deg: 0, height: d.height, elevation: d.elevation, furniture: d.furniture, status: 'assumption', note: 'Tillagd i en idé', added: true, ...(d.shape ? { shape: d.shape } : {}), ...(row ? { catalogId: row.id } : {}), placedBy: extra.link ? 'link' : 'user', ...extra }
    if (surfaceHere) it.elevation = top ? top.elevation : 0
    // what hangs from the ceiling hangs from this room's ceiling
    if (row?.placement === 'ceiling') {
      const fl = b.floors.find(f => f.name === floor)
      if (fl && it.elevation + it.height > fl.ceilingHeight - 0.001) it.elevation = Math.max(0, fl.ceilingHeight - it.height)
    }
    it.room = roomOfItem(b, it)
    let pose = spot ? { at: spot.at, rot: normDeg(spot.rot) } : snapPose(b, it, { at: p, rot: 0 }).pose
    // what hangs on a wall or must stand against one goes to the nearest wall that faces the spot
    const onWall = !spot && !!row && (row.placement === 'wall' || row.wallSnap === 'required')
    if (onWall) {
      let best: { at: P2; rot: number; dist: number } | null = null
      for (const f of wallFaces(b, itemFloor(b, it))) {
        if (f.wallId === 'stair') continue
        const ex = f.b[0] - f.a[0], ey = f.b[1] - f.a[1], L = Math.hypot(ex, ey)
        if (L < it.size[0] + 0.1) continue
        const ux = ex / L, uy = ey / L
        const dist = (p[0] - f.a[0]) * f.n[0] + (p[1] - f.a[1]) * f.n[1]
        const along = (p[0] - f.a[0]) * ux + (p[1] - f.a[1]) * uy
        if (dist < 0 || along < -0.5 || along > L + 0.5 || (best && dist >= best.dist)) continue
        const sAt = Math.min(L - it.size[0] / 2 - 0.05, Math.max(it.size[0] / 2 + 0.05, along))
        best = {
          at: [f.a[0] + ux * sAt + f.n[0] * (it.size[1] / 2), f.a[1] + uy * sAt + f.n[1] * (it.size[1] / 2)],
          rot: normDeg((Math.atan2(f.n[0], -f.n[1]) * 180) / Math.PI), dist,
        }
      }
      if (best) pose = snapPose(b, it, { at: best.at, rot: best.rot }).pose
    }
    // added from the list: the nearest place in the room where it does not stand in something
    if (!at && !spot && !onWall && overlapWhat(b, it, pose, passable)) {
      const r = b.floors[itemFloor(b, it)]?.rooms.find(x => x.name === it.room)
      search: for (let rad = 0.25; rad <= 4; rad += 0.25) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          const q: P2 = [p[0] + Math.cos(a) * rad, p[1] + Math.sin(a) * rad]
          if (r?.polygon ? !pointInPolygon(q, r.polygon) : !pointInPolygon(q, b.footprint)) continue
          const next = snapPose(b, it, { at: q, rot: 0 }).pose
          if (!overlapWhat(b, it, next, passable)) { pose = next; break search }
        }
      }
    }
    it.at = pose.at
    it.rotation_deg = pose.rot
    edit(s => { s.addedItems.push(it) }, extra.link ? 'link_import' : 'user')
    setSel({ kind: 'item', id, floor })
    if (it.room) setRoomCtx({ floorIdx: itemFloor(b, it), name: it.room })
    if (spot) {
      // where it landed: it pulses once and she is told where it stands; from above the view goes
      // there gently, and when she walks she is told which way to turn if it is out of sight
      if (!walking && !(house && rf.orbit)) {
        const level = b.floors[itemFloor(b, it)]?.level ?? 0
        request({ kind: 'focus', at: [it.at[0], level + it.elevation + it.height / 2, -it.at[1]], radius: Math.max(2.2, it.size[0], it.size[1]) })
      }
      // the house build: no flight, unless nothing free was in sight; then the room turns the least way to show it
      if (house && rf.orbit && !walking && spot.inView === false) rf.reveal(spot.at)
      setPulseId(id)
      setTimeout(() => setPulseId(x => (x === id ? null : x)), 1600)
      const where = walking && walk ? whereFromWalker(walk, it.at, itemFloor(b, it), spot.inView) : ''
      const itRoom = it.room && house ? roomInSentence(it.room) : it.room
      // the house build: the first piece she ever selects gets the tip "Dra fåtöljen med fingret ...",
      // and the first few the dock's own "Dra fåtöljen dit ...": the message does not say it a second time
      const tipNext = house && ((tipsOn && !tipsSeen.includes('val') && it.furniture) || selHints.current < SEL_HINTS)
      const pron = itWord(it.name)
      if (it.room) say(walking ? `${it.name} står i ${itRoom}${where}.` : house ? (tipNext ? `${friendlyName(it.name)} står i ${itRoom}.` : `${friendlyName(it.name)} står i ${itRoom}. Dra ${pron} dit du vill ha ${pron}.`) : `${it.name} står i ${itRoom}. Dra den dit du vill.`)
    }
  }
  const addRef = useRef(addItem)
  addRef.current = addItem
  // a catalogue entry let go over the view: on the floor shown, where it was let go
  const dropFurniture = (type: string, x: number, y: number) => {
    const fi = curFloor
    const p = api.current?.floorPoint(x, y, b.floors[fi].level)
    addItem(type, p ? { p, floor: b.floors[fi].name } : undefined)
  }
  const groundAt = (x: number, y: number) => api.current?.floorPoint(x, y, 0) ?? null
  const onDropItem = (e: DragEvent<HTMLDivElement>) => {
    const type = e.dataTransfer.getData(FURNITURE_MIME)
    const gtype = e.dataTransfer.getData('application/x-nya-tradgard')
    if (!type && !gtype) return
    e.preventDefault()
    if (type) dropFurniture(type, e.clientX, e.clientY)
    else { const id = placeGarden(b, gtype as GardenType, groundAt(e.clientX, e.clientY)); setSel(id ? { kind: 'garden', id } : null) }
  }

  // ---------- the selected thing: turn, copy, move, remove ----------
  const selItem = sel?.kind === 'item' && sel.id ? b.items.find(i => i.id === sel.id) ?? null : null
  const selGarden = sel?.kind === 'garden' && sel.id ? b.garden.find(g => g.id === sel.id) ?? null : null
  /** `key`: a turn with the keys, which joins the presses just before it in one undo step. */
  const turnSel = (deg: number, key = false) => {
    if (selItem) edit(s => { const now = s.items[selItem.id]?.rotation_deg ?? selItem.rotation_deg; s.items[selItem.id] = { ...(s.items[selItem.id] ?? {}), rotation_deg: normDeg((Number(now) || 0) + deg) } }, 'user', key ? { merge: `keys:${selItem.id}` } : {})
    else if (selGarden && gardenDefault(selGarden.type).shape === 'box') edit(s => { s.garden = (s.garden ?? []).map(x => (x.id === selGarden.id ? movedItem(x, x.at, normDeg((Number(x.rotation_deg) || 0) + deg)) : x)) }, 'user', key ? { merge: `keys:${selGarden.id}` } : {})
  }
  const copySel = () => {
    if (selItem && house && rf.focus && !walking) {
      // the house build: "En till likadan" at the nearest free place beside it, inside the same room
      // (beside it along its width first, then in front and behind, then the rings round it); a room
      // with no free place left gets it where the room has one, in sight
      const c = copyItem(b, selItem)
      // likadan: the same colours as the piece (its own, or the ones its id gives it)
      // (kept in the piece's free data, so it lasts when the idea is saved and read back)
      c.params = { lookOf: typeof selItem.params?.lookOf === 'string' ? selItem.params.lookOf : selItem.id }
      const r = b.floors[rf.focus.floor]?.rooms.find(x => x.name === rf.focus!.room)
      const rot = Number(selItem.rotation_deg) || 0
      const { x, front } = axes(rot)
      const sw = selItem.size[0] + 0.1, sd = selItem.size[1] + 0.1
      const beside: P2[] = [[selItem.at[0] + x[0] * sw, selItem.at[1] + x[1] * sw], [selItem.at[0] - x[0] * sw, selItem.at[1] - x[1] * sw],
        [selItem.at[0] + front[0] * sd, selItem.at[1] + front[1] * sd], [selItem.at[0] - front[0] * sd, selItem.at[1] - front[1] * sd]]
      const near = freeSpot({ ...c, at: selItem.at, rotation_deg: rot }, r ? limitOf(rf.focus.floor, r.name) : null, beside)
      if (near) { c.at = [Math.round(near.at[0] * 1000) / 1000, Math.round(near.at[1] * 1000) / 1000]; c.rotation_deg = near.rot }
      else if (r) {
        const spot = placeInSight(selItem.catalogId ?? selItem.type, r, rf.focus.floor, { size: selItem.size, height: selItem.height, elevation: selItem.elevation })
        if (spot) { c.at = spot.at; c.rotation_deg = spot.rot }
      }
      if (r) c.room = r.name
      edit(s => { s.addedItems.push(c) })
      setSel({ kind: 'item', id: c.id, floor: c.floor })
      const one = pieceIndefinite(selItem.name)
      say(`${one.art === 'ett' ? 'Ett' : 'En'} till ${one.word} står bredvid.`)
      return
    }
    if (selItem) { const c = copyItem(b, selItem); edit(s => { s.addedItems.push(c) }); setSel({ kind: 'item', id: c.id, floor: c.floor }) }
    else if (selGarden) {
      const c = movedItem({ ...selGarden, id: newGardenItem(selGarden.type as GardenType, selGarden.at).id, by: 'hand' }, [selGarden.at[0] + 0.6, selGarden.at[1] - 0.6])
      edit(s => { s.garden = [...(s.garden ?? []), c] })
      setSel({ kind: 'garden', id: c.id })
    }
  }
  const removable = (!!selItem && tool !== 'farg') || !!selGarden
  const removeSel = () => {
    if (!sel?.id) return
    const id = sel.id
    const name = selItem?.name ?? selGarden?.name ?? ''
    if (selItem) edit(s => { s.items[id] = null })
    else if (selGarden) edit(s => { s.garden = (s.garden ?? []).filter(x => x.id !== id) })
    else return
    setSel(null)
    // a removal is told, with the way back right there; Ångra selects what came back
    // the house build keeps the message (with its Ångra) for at least ten seconds, and until she does something else
    if (house) sayUndo(`${name ? friendlyName(name) : 'Den'} är ${agree(name, 'borttagen', 'borttaget')}.`, { sticky: true })
    else sayUndo(`${name || 'Den'} är borttagen.`)
  }
  /** Byt ut: the piece is swapped in place, in one step. */
  const swapSel = (entry: Parameters<typeof applySwap>[2]) => {
    if (!selItem) return
    const id = selItem.id
    // tried on a scratch copy first: a piece too big for the room is swapped for the nearest in size
    // that fits, and she is told so instead of seeing another sofa than the one she tapped
    const used = applySwap(emptyState(), id, entry, b)
    if (!used) { say(`${entry.name} får inte plats här.`); return }
    edit(s => { applySwap(s, id, used, b) })
    if (used.id !== entry.id) say(`${entry.name} fick inte plats här, så det blev ${used.name.toLowerCase()} i stället.`)
  }
  /** "Flytta": the next tap on the floor (or the ground) is where it goes. */
  const placeAt = (p: P2) => {
    setPlacing(false)
    if (selItem) {
      const { pose } = snapPose(b, selItem, { at: p, rot: Number(selItem.rotation_deg) || 0 })
      const hit = overlapWhat(b, selItem, pose, passable)
      edit(s => { s.items[selItem.id] = { ...(s.items[selItem.id] ?? {}), at: pose.at, rotation_deg: pose.rot } })
      if (hit) setToast(`${selItem.name} står där nu, men krockar med ${hit}. Dra den en bit.`)
    } else if (selGarden) {
      const at: P2 = onTerraceAt(selGarden, [Math.round(p[0] * 20) / 20, Math.round(p[1] * 20) / 20], Number(selGarden.rotation_deg) || 0)
      const next = movedItem(selGarden, at)
      edit(s => { s.garden = (s.garden ?? []).map(x => (x.id === selGarden.id ? next : x)) })
      const c = checkItem(b, next, b.garden)
      if (c.bad) setToast(`${selGarden.name} får inte stå där: ${c.reasons.join(', ')}.`)
    }
  }
  const selName = selItem?.name ?? selGarden?.name ?? ''

  // ---------- the house build: furnishing a room (WP3) ----------
  // the row the selected piece's dock shows (its actions, or Byt, Färg, Flytta lite, Vrid lite), and its Mer
  const [selRow, setSelRow] = useState<SelRow>('main')
  const [pieceMore, setPieceMore] = useState(false)
  // the dock's height, for the plan and the pod above it and the lens shift
  const [dockH, setDockH] = useState(0)
  // while a piece is dragged: whether it stands free (the footprint's colour, the dock's hint)
  const [dragFit, setDragFit] = useState<{ free: boolean; what?: string } | null>(null)
  // pushed past the wall for a while: the hint points to "Flytta till ett annat rum"
  const [pushHint, setPushHint] = useState(false)
  // "Gillar du förslaget?" after a suggestion for the room
  const [furnishStrip, setFurnishStrip] = useState(false)
  // a piece on its way to another room (Byt rum asks where)
  const [carryTo, setCarryTo] = useState<string | null>(null)
  // whether "Vart ska ...?" is open now (set where the sheet is known)
  const carryNow = useRef(false)
  // how many pieces she has selected (the dock's drag hint is for the first three)
  const selHints = useRef<number>(house ? readPref<number>('selHints') ?? 0 : 0)
  const [hintOn, setHintOn] = useState(false)
  useEffect(() => {
    setSelRow('main'); setPieceMore(false); setPushHint(false); setDragFit(null)
    if (!house || sel?.kind !== 'item' || !sel.id) { setHintOn(false); return }
    const n = selHints.current
    setHintOn(n < SEL_HINTS)
    selHints.current = n + 1
    writePref('selHints', n + 1)
  }, [house, sel?.id, sel?.kind])
  // ?grab=1: a drag on any piece moves it (to try with her, spec D8)
  const grabOnDrag = house && typeof location !== 'undefined' && new URLSearchParams(location.search || (location.hash.includes('?') ? location.hash.slice(location.hash.indexOf('?')) : '')).get('grab') === '1'

  // ---------- the house build: one room at a time ----------
  // the wall a selected wall item hangs on stays standing while it is selected
  const keepWallId = useMemo(() => (house && selItem && (Number(selItem.elevation) || 0) > 0.3 ? snapPose(b, selItem, { at: selItem.at, rot: Number(selItem.rotation_deg) || 0 }).wallId : null), [house, selItem, b])
  const focusChanged = useRef<(f: { floor: number; room: string } | null, floor: number | null) => void>(() => {})
  focusChanged.current = (f, floor) => {
    setSel(null); setPlacing(false); setPlate(null); setFurnishStrip(false)
    if (floor != null) setCut(floor)
    if (f) {
      setChip('rum')
      // the room she chose is the one everything she adds or paints goes into
      setRoomCtx({ floorIdx: f.floor, name: f.room })
      // being in a room is furnishing it (the tool is set quietly: the view stays)
      setTool(t => (t === 'farg' ? t : 'mobel'))
    } else {
      // back in the whole house: what she adds goes in the middle of the picture, not upstairs in the room she left
      setRoomCtx(null)
      // Hela huset only looks: a tap opens a room (painting and measuring keep their tool)
      if (house) setTool(t => (t === 'farg' || t === 'measure' ? t : 'none'))
    }
  }
  const onFocusStable = useCallback((f: { floor: number; room: string } | null, floor: number | null) => focusChanged.current(f, floor), [])
  const canvasEl = useCallback(() => document.querySelector<HTMLElement>('.viewer .canvas'), [])
  type DockId = 'house' | 'room' | 'selected' | 'swap' | 'colour' | 'nudge' | 'turn' | 'paint' | 'furnish' | 'walk'
  const extraNow = useRef<() => { selected: string | null; toast: string | null; dock: DockId; sheet: SheetId | 'more' | null }>(() => ({ selected: null, toast: null, dock: 'house', sheet: null }))
  /** Which face the dock shows: the room's, the selected piece's (or one of its rows), the suggestion's, the walk's. */
  const dockNow = (): DockId => walking ? 'walk' : (paintTab && rf.place === 'rum') || outPaint ? 'paint' : rf.place !== 'rum' ? 'house'
    : selItem && chrome ? (selRow === 'main' ? 'selected' : selRow) : sel ? 'selected' : furnishStrip ? 'furnish' : 'room'
  const extraStable = useCallback(() => extraNow.current(), [])
  const sheetNow = useRef<SheetId | null>(null)
  const testApi = useRef<Pick<HouseProbe, 'screenOf' | 'furnish' | 'items' | 'overlap' | 'selectedAt' | 'undoSteps' | 'materials' | 'hitAt' | 'roomWalls' | 'walker' | 'glide' | 'garden' | 'doors'>>({})
  // test mode: when the last tap selected a piece
  const selectedAt = useRef(0)
  const rf = useRoomFocus({ enabled: house && !readOnly, b, walking, request: requestStable, canvasEl, obs, keepWallId, onFocus: onFocusStable, extra: extraStable, testApi })
  // the terrace is a place of its own, focused like a room (spec 2.7); without one it is a view
  rf.goUte.current = name => { if (name === TERRACE) { if (terracePlace(b)) { setSheet(null); rf.focusRoom(b.entry, TERRACE, 'list') } else goView('terrass') } }

  /**
   * The house build's Ångra and Gör om: when the step changed nothing in the room she is in but
   * something in another room, the camera goes there first and she is told where ("Ångrade i
   * hallen."). The rooms a step touches are found by comparing the two states: the pieces whose
   * place or look differ (in the room they stand in on either side), and the paint of a room.
   */
  const roomsOfStep = (from: VariantState, to: VariantState): { after: string[]; before: string[] } => {
    const out = { after: [] as string[], before: [] as string[] }
    const put = (side: 'after' | 'before', k: string) => { if (!out[side].includes(k)) out[side].push(k) }
    const add = (k: string) => { put('after', k); put('before', k) }
    const after = applyVariant(base, to), before = applyVariant(base, from)
    const ids = new Set([...Object.keys(from.items), ...Object.keys(to.items), ...from.addedItems.map(i => i.id), ...to.addedItems.map(i => i.id)])
    const same = (a: unknown, c: unknown) => JSON.stringify(a ?? null) === JSON.stringify(c ?? null)
    for (const id of ids) {
      if (same(from.items[id], to.items[id]) && same(from.addedItems.find(i => i.id === id), to.addedItems.find(i => i.id === id))) continue
      for (const [side, bb] of [['after', after], ['before', before]] as const) {
        const it = bb.items.find(i => i.id === id)
        const r = it ? roomOfItem(bb, it) : ''
        if (it && r) put(side, `${itemFloor(bb, it)}|${r}`)
      }
    }
    for (const k of new Set([...Object.keys(from.materials), ...Object.keys(to.materials)])) {
      if (from.materials[k] === to.materials[k]) continue
      const m = /^(?:wall|floor):([^:]+):(.+)$/.exec(k)
      const fi = m ? b.floors.findIndex(f => f.name === m[1]) : -1
      if (m && fi >= 0) add(`${fi}|${m[2]}`)
      else add('*')
    }
    return out
  }
  /**
   * What an Ångra of a colour step brings back, said: "Golvet i köket är som förut." Null when the
   * step changed more than one kind of surface, or anything else than colours.
   */
  const undoneSaid = (from: VariantState, to: VariantState): string | null => {
    const same = (a: unknown, c: unknown) => JSON.stringify(a ?? null) === JSON.stringify(c ?? null)
    if (!same(from.items, to.items) || !same(from.addedItems, to.addedItems) || !same(from.garden, to.garden) || !same(from.walls, to.walls)) return null
    const keys = [...new Set([...Object.keys(from.materials), ...Object.keys(to.materials)])].filter(k => from.materials[k] !== to.materials[k])
    const openings = !same(from.openings, to.openings)
    if (openings) return keys.length ? null : 'Fönstret är som förut.'
    if (!keys.length) return null
    const kind = (k: string) => (k.startsWith('wall:') ? 'wall' : k.startsWith('floor') ? 'floor' : k)
    const kinds = new Set(keys.map(kind))
    if (kinds.size !== 1) return null
    const one = [...kinds][0]
    // the room, when the step was in one room
    const rooms = new Set(keys.map(k => /^(?:wall|floor|floor-colour):[^:]+:(.+)$/.exec(k)?.[1] ?? '*'))
    const where = rooms.size === 1 && !rooms.has('*') ? ` i ${roomInSentence([...rooms][0])}` : one === 'wall' && rooms.size > 1 ? ' i huset' : ''
    const said: Record<string, string> = {
      wall: `Väggarna${where} är som förut.`, floor: `Golvet${where} är som förut.`, fronts: 'Köksluckorna är som förut.', benchtop: 'Bänkskivan är som förut.',
      facade: 'Fasaden är som förut.', roof: 'Taket är som förut.', frames: 'Fönstren och dörrarna är som förut.', gutters: 'Hängrännorna och stuprören är som förut.',
    }
    return said[one] ?? null
  }
  const houseStep = (dir: 'undo' | 'redo') => {
    // "Vart ska fåtöljen?" is open: Ångra means "never mind", so it puts the piece down where it
    // stands and closes the list; it never undoes what is behind the list
    if (house && carryNow.current) { setCarryTo(null); setSheet(null); return }
    const run = dir === 'undo' ? undo : redo
    undoSaid.current = null
    const st = variantsSnapshot(), cur = activeVariant()?.state
    const to = dir === 'undo' ? st.past[st.past.length - 1] : st.future[0]
    const f = rf.focus
    setFurnishStrip(false)
    if (!house || walking || !cur || !to) { run(); return }
    // where the step leaves things (a piece put back in the room it came from), else where it took them from (a piece taken away)
    const { after, before } = roomsOfStep(cur, to)
    if (!f) {
      // Hela huset: a step in one room is undone there, so she sees what changed; a step across the
      // house (a suggestion for every empty room, a colour everywhere) is undone here, and said
      const rooms = after.length ? after : before
      const one = rooms.length === 1 && rooms[0] !== '*' ? rooms[0] : null
      const [fi, ...n] = one ? one.split('|') : []
      const name = n.join('|')
      if (one && rf.place === 'hus' && b.floors[Number(fi)]?.rooms.some(r => r.name === name && !r.addition)) {
        rf.focusRoom(Number(fi), name, 'list')
        run()
        say(`${dir === 'undo' ? 'Ångrade' : 'Gjorde om'} i ${roomInSentence(name)}.`)
        return
      }
      const back = dir === 'undo' ? undoneSaid(cur, to) : null
      undoSaid.current = back
      run()
      say(back ?? (dir === 'undo' ? 'Ångrat.' : 'Gjort om.'))
      return
    }
    const here = `${f.floor}|${f.room}`
    const rooms = after.length ? after : before
    const there = rooms.length && !rooms.includes(here) && !rooms.includes('*') ? rooms[0] : null
    const [fi, ...n] = there ? there.split('|') : []
    const name = n.join('|')
    if (there && b.floors[Number(fi)]?.rooms.some(r => r.name === name && !r.addition)) {
      rf.focusRoom(Number(fi), name, 'list')
      run()
      say(`${dir === 'undo' ? 'Ångrade' : 'Gjorde om'} i ${roomInSentence(name)}.`)
      return
    }
    // a colour step in this room: what came back is said ("Golvet i köket är som förut.")
    const back = dir === 'undo' ? undoneSaid(cur, to) : null
    undoSaid.current = back
    run()
    if (back) say(back)
  }
  const houseUndo = () => houseStep('undo')
  const houseRedo = () => houseStep('redo')
  undoNow.current = house ? houseUndo : undo

  /** "Flytta till ett annat rum": one step moves the piece to a free place in that room; the camera follows it there, selected. */
  const moveToRoom = (id: string, fi: number, roomName: string) => {
    const it = b.items.find(x => x.id === id)
    const r = b.floors[fi]?.rooms.find(x => x.name === roomName)
    if (!it || !r?.polygon) return
    // where she will see it: from the way the room will open, out of the near wall's shadow
    const heading = rf.headingFor(fi, roomName)
    const clear = clearOfNear(r.polygon, heading)
    const o = { size: it.size, height: it.height, elevation: it.elevation }
    const seen = placeNewItem(b, obs, it.catalogId ?? it.type, r.id, fi, { ...o, view: { from: centroidOf(r.polygon), heading, halfFov: 180, range: [0, 100], also: clear } })
    const spot = seen?.inView ? seen : placeNewItem(b, obs, it.catalogId ?? it.type, r.id, fi, o)
    const at: P2 = spot?.at ?? centroidOf(r.polygon)
    const rot = spot ? spot.rot : Number(it.rotation_deg) || 0
    const floor = b.floors[fi].name
    edit(s => { s.items[id] = { ...(s.items[id] ?? {}), at, rotation_deg: rot, floor, room: r.name } })
    rf.focusRoom(fi, roomName, 'list')
    setSel({ kind: 'item', id, floor })
    sayUndo(`${friendlyName(it.name)} står nu i ${roomInSentence(roomName)}.`)
  }

  // ---------- the house build: painting a room, and the house outside (WP4) ----------
  // the paint dock of the room in focus (its tab), and of the outside (Hela huset › Ute)
  const [paintTab, setPaintTab] = useState<PaintTabId | null>(null)
  const [outPaint, setOutPaint] = useState<OutsideTab | null>(null)
  // Måla huset: the window or door she tapped (outlined), and whether only it is painted
  const [outPick, setOutPick] = useState<string | null>(null)
  const [outOnly, setOutOnly] = useState(false)
  useEffect(() => { if (outPaint !== 'frames') { setOutPick(null); setOutOnly(false) } }, [outPaint])
  // the distance she had before painting, for Klar; the wall colour she just put on ("Samma färg i hela huset")
  const paintFrom = useRef<number | null>(null)
  const [wallJust, setWallJust] = useState<string | null>(null)
  const [paintH, setPaintH] = useState(0)
  /** "Måla rummet", or a tap on a wall of the room: the paint dock, and the camera eased to the tab's tilt. */
  const openPaint = (tab: PaintTabId = 'walls') => {
    const f = rf.focus
    if (!chrome || !f || walking || f.room === TERRACE || !can.colours) return
    if (paintTab === tab) return
    setSel(null); setPlacing(false); setSheet(null); setFurnishStrip(false)
    setPaintTab(tab)
    const was = rf.tilt(PAINT_TILT[tab])
    if (paintFrom.current == null && was != null) paintFrom.current = was
  }
  /** Klar: the room's dock again, at the distance she had. */
  const closePaint = (back = true) => {
    setPaintTab(null); setWallJust(null)
    const d = paintFrom.current
    paintFrom.current = null
    if (back && d != null) rf.zoomTo(d)
  }
  // another room, Hela huset or a walk: the dock is the room's again (the camera goes where she goes)
  useEffect(() => { setPaintTab(null); setWallJust(null); paintFrom.current = null }, [rf.focus?.floor, rf.focus?.room, rf.place])
  useEffect(() => { if (rf.place !== 'hus' || rf.houseFloor != null) setOutPaint(null) }, [rf.place, rf.houseFloor])
  // a piece selected (a tap on it): its own dock, the paint dock closes
  useEffect(() => { if (sel && paintTab) closePaint() }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps
  /** What painting the room in focus changes: its walls (an open plan's share of them) and its floor. */
  const paintTarget = useMemo(() => {
    const f = rf.focus
    const fl = f ? b.floors[f.floor] : undefined
    const r = f && fl ? fl.rooms.find(x => x.name === f.room) : undefined
    if (!f || !fl || !r) return null
    const rooms = r.polygon ? [r.name] : paintSpaceAt(b, f.floor, r.at)?.rooms ?? [r.name]
    const floorKey = r.polygon ? `floor:${fl.name}:${r.name}` : `floor:${fl.name}`
    return { floor: fl.name, walls: rooms.map(n => `wall:${fl.name}:${n}`), floorKey, floorTone: `floor-colour:${floorKey.slice('floor:'.length)}`, kitchen: r.type === 'kitchen' }
  }, [rf.focus, b])
  const allWalls = useMemo(() => [...WALL_COLOURS, ...MORE_WALL_COLOURS], [])
  const allFloors = useMemo(() => [...FLOOR_COLOURS, ...MORE_FLOORS], [])
  const kitchenRow = (list: { v: string; label: string }[]): PaintOption[] => list.map(x => ({ key: x.label, name: x.label, swatch: x.v === 'ek' ? OAK_SWATCH : x.v }))
  /** A swatch of the paint dock: this room at once, one undo step, said with its name. */
  const paintRoom = (key: string) => {
    const t = paintTarget, f = rf.focus
    if (!t || !f || !paintTab) return
    const where = roomInSentence(f.room)
    if (key === BEFORE) {
      const keys = paintTab === 'walls' ? t.walls : paintTab === 'floor' ? [t.floorKey, t.floorTone] : [paintTab === 'fronts' ? 'fronts' : 'benchtop']
      edit(st => backToToday(st, keys))
      setWallJust(null)
      sayUndo(paintTab === 'walls' ? `Väggarna i ${where} är som förut.` : paintTab === 'floor' ? `Golvet i ${where} är som förut.` : paintTab === 'fronts' ? 'Köksluckorna är som förut.' : 'Bänkskivan är som förut.')
      return
    }
    if (paintTab === 'walls') {
      const c = allWalls.find(x => x.name === key)
      if (!c) return
      edit(st => { for (const k of t.walls) st.materials[k] = c.c })
      setWallJust(c.name)
      sayUndo(`Väggarna i ${where} är nu ${colourWord(c.name, 'plural')}.`)
    } else if (paintTab === 'floor') {
      const c = allFloors.find(x => x.name === key)
      if (!c) return
      edit(st => { setFloorSurface(st, t.floorKey, c.surface); st.materials[t.floorTone] = c.tone })
      sayUndo(`Golvet i ${where} är nu ${colourWord(c.name)}.`)
    } else {
      const list = paintTab === 'fronts' ? KITCHEN_FRONTS : KITCHEN_BENCHTOPS
      const c = list.find(x => x.label === key)
      if (!c) return
      edit(st => { st.materials[paintTab === 'fronts' ? 'fronts' : 'benchtop'] = c.v })
      sayUndo(paintTab === 'fronts' ? `Köksluckorna är nu ${colourWord(c.label, 'plural')}.` : `Bänkskivan är nu ${colourWord(c.label)}.`)
    }
  }
  // "Som förut": the home as it is today (the locked base idea), what each surface goes back to
  const todayB = useMemo(() => applyVariant(base, baseIdea?.state ?? null), [base, baseIdea])
  /** Puts these materials back as they are today: today's own value, or none (the drawing's). */
  const backToToday = (st: VariantState, keys: string[]) => {
    const today = baseIdea?.state.materials ?? {}
    for (const k of keys) { if (today[k] !== undefined) st.materials[k] = today[k]; else delete st.materials[k] }
  }
  /** Whether these materials are as they are today. */
  const asToday = (keys: string[]) => keys.every(k => (b.materials as Record<string, string | undefined>)[k] === (todayB.materials as Record<string, string | undefined>)[k])
  /** A material's swatch colour: a colour, oak, or a wood named in the drawings (the cherry fronts). */
  const swatchOf = (v: string | undefined, fallback: string) => (!v ? fallback : v.startsWith('#') ? v : v === 'ek' ? OAK_SWATCH : '#8a4b32')
  /** "Samma färg i hela huset": every wall of every floor, one undo step. */
  const paintWholeHouse = (name: string) => {
    const c = allWalls.find(x => x.name === name)
    if (!c) return
    edit(st => { for (const fl of b.floors) { st.materials[`wall:${fl.name}`] = c.c; for (const r of fl.rooms) st.materials[`wall:${fl.name}:${r.name}`] = c.c } })
    setWallJust(null)
    sayUndo(`Alla väggar i huset är nu ${colourWord(c.name, 'plural')}.`)
  }
  // ---------- the house build: the terrace (WP4) ----------
  const onTerrace = house && rf.focus?.room === TERRACE
  /**
   * A free spot on the terrace for a thing of a size: the nearest to the terrace's middle (or to
   * `near`) on a grid, turned as given or a quarter turn, inside the terrace and clear of what
   * stands on it (a parasol is stood under, but not on its foot). null when there is none.
   */
  const terraceFreeSpot = (size: [number, number], near?: P2): { at: P2; rot: number } | null => {
    const t = terracePlace(b)
    if (!t) return null
    const mid = near ?? t.at
    // (on the terrace's own surface: a deck up on a platform is not in the way of the lawn under a balcony, nor the other way round)
    const onIt = b.garden.filter(g => (platformOf(b, g)?.floorLevel ?? b.ground) === t.level)
    const foot = (g: GardenItem): P2[] => [[g.at[0] - 0.35, g.at[1] - 0.35], [g.at[0] + 0.35, g.at[1] - 0.35], [g.at[0] + 0.35, g.at[1] + 0.35], [g.at[0] - 0.35, g.at[1] + 0.35]]
    const others = onIt.flatMap(g => (gardenDefault(g.type).trunk ? [] : gardenDefault(g.type).passable ? [foot(g)] : outlinesOf(g)))
    const boxAt = (at: P2, rot: number): P2[] => { const [w, d] = rot % 180 === 0 ? size : [size[1], size[0]]; return [[at[0] - w / 2, at[1] - d / 2], [at[0] + w / 2, at[1] - d / 2], [at[0] + w / 2, at[1] + d / 2], [at[0] - w / 2, at[1] + d / 2]] }
    const fits = (at: P2, rot: number) => { const o = boxAt(at, rot); return o.every(q => pointInPolygon(q, t.poly)) && !others.some(x => polysOverlap(o, x)) }
    const xs = t.poly.map(q => q[0]), ys = t.poly.map(q => q[1]), STEP = 0.1
    const spots: P2[] = []
    for (let x = Math.min(...xs) + STEP / 2; x < Math.max(...xs); x += STEP) for (let y = Math.min(...ys) + STEP / 2; y < Math.max(...ys); y += STEP) spots.push([x, y])
    spots.sort((p, q) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) - Math.hypot(q[0] - mid[0], q[1] - mid[1]))
    for (const at of [mid, ...spots]) for (const rot of [0, 90]) if (fits(at, rot)) return { at: [Math.round(at[0] * 1000) / 1000, Math.round(at[1] * 1000) / 1000], rot }
    return null
  }
  /** What is said when the terrace has no room left for a thing. */
  const terraceFull = (name: string) => `${friendlyName(name)} får inte plats på terrassen nu. Flytta eller ta bort något där först.`
  /** A garden thing from "Passar på terrassen": on a free spot of the terrace, as near the middle as it goes, selected. */
  const addOnTerrace = (type: GardenType, near?: P2) => {
    const t0 = terracePlace(b)
    if (!t0 || !GARDEN_DEFAULTS[type]) return
    const spot = terraceFreeSpot(GARDEN_DEFAULTS[type].size, near)
    if (!spot) { say(terraceFull(GARDEN_DEFAULTS[type].label.replace(/ \(.*\)$/, ''))); return }
    // a terrace that is a platform: the piece is put on it, so it stands on the deck and stays on it
    const g = newGardenItem(type, spot.at, { rotation_deg: spot.rot, ...(t0.platformId ? { onBalcony: true, platformId: t0.platformId } : {}) })
    edit(st => { st.garden = [...(st.garden ?? []), g] })
    setSel({ kind: 'garden', id: g.id })
    sayUndo(`${friendlyName(g.name)} står på terrassen.`)
  }
  /** A piece of her own (Egna mått, Från nätet) on the terrace: drawn as indoors, standing on the deck. A sentence back when it has no room. */
  const ownOnTerrace = (p: OwnPiece): string | null => {
    const t0 = terracePlace(b)
    if (!t0) return 'Det finns ingen terrass att ställa den på.'
    const size: [number, number] = [p.width / 100, p.depth / 100]
    const spot = terraceFreeSpot(size)
    if (!spot) return terraceFull(p.name)
    const g: GardenItem = {
      ...newGardenItem('egen', spot.at, { rotation_deg: spot.rot, ...(t0.platformId ? { onBalcony: true, platformId: t0.platformId } : {}) }),
      name: p.name, size, height: p.height / 100, color: p.colour, catalogId: itemOf(p).catalogId, model: engineTypeOf(itemOf(p).catalogId), by: p.origin === 'ai' ? 'länk' : 'hand', ...(p.link ? { link: p.link } : {}),
    }
    setSheet(null)
    edit(st => { st.garden = [...(st.garden ?? []), g] })
    setSel({ kind: 'garden', id: g.id })
    sayUndo(`${friendlyName(g.name)} står på terrassen.`)
    return null
  }
  const terracePieces = useMemo(() => {
    const t = onTerrace ? terracePlace(b) : null
    // only what she can move: the terrace's own things, never a tree, a hedge or the ground
    return t ? b.garden.filter(g => (platformOf(b, g)?.floorLevel ?? b.ground) === t.level && TERRACE_THINGS.has(g.type) && pointInPolygon(g.at, t.poly)) : []
  }, [onTerrace, b])

  /** On the terrace: where a garden thing may go, kept on the terrace (it slides along its edge, as a piece along a wall). */
  const onTerraceAt = (g: GardenItem, want: P2, rot: number): P2 => {
    const t = onTerrace ? terracePlace(b) : null
    if (!t || gardenDefault(g.type).shape !== 'box') return want
    const r = limitPose(t.poly, g.size, rot, want, g.at)
    return fitsIn(t.poly, g.size, r.at, rot) ? r.at : pushInside(t.poly, g.size, r.at, rot) ?? r.at
  }
  /** One step of a terrace thing (Vrid, Flytta lite, Vrid lite), kept on the terrace, one undo step. */
  const gardenStep = (g: GardenItem, fn: (at: P2, rot: number) => { at: P2; rot: number }) => {
    const rot0 = Number(g.rotation_deg) || 0
    const next = fn(g.at, rot0)
    const at = onTerraceAt(g, next.at, next.rot)
    edit(st => { st.garden = (st.garden ?? []).map(x => (x.id === g.id ? movedItem(x, at, normDeg(next.rot)) : x)) })
  }
  /** The terrace thing she selected: the same dock as a piece in a room (its name, size and Klar), no colours and no other room. */
  const gardenDock = (g: GardenItem) => {
    const def = pieceDefinite(g.name), pron = itWord(g.name)
    const step = (d: NudgeDir) => {
      const f = api.current?.forward() ?? [0, 1]
      const L = Math.hypot(f[0], f[1]) || 1
      const fw: P2 = [f[0] / L, f[1] / L], right: P2 = [fw[1], -fw[0]]
      const v = d === 'right' ? right : d === 'left' ? mul(right, -1) : d === 'far' ? fw : mul(fw, -1)
      gardenStep(g, (at, rot) => ({ at: add(at, mul(v, 0.1)), rot }))
    }
    const hint = selRow === 'nudge' ? `${tapWord} på pilarna för att flytta lite åt gången.` : selRow === 'turn' ? `${tapWord} för att vrida lite åt gången.`
      : tip?.id === 'val' ? '' : hintOn ? (touch ? `Dra ${def ?? pron} dit du vill ha ${pron}.` : `Dra ${def ?? pron} med musen dit du vill ha ${pron}.`) : ''
    return (
      <SelectionDock title={friendlyName(g.name)} it={def ?? pron} size={sizeWords({ size: g.size })} hint={hint} portrait={vp.h > vp.w} row={selRow} setRow={setSelRow}
        more={pieceMore} setMore={setPieceMore} onHeight={setDockH}
        onDone={() => setSel(null)} onTurn={() => gardenStep(g, (at, rot) => ({ at, rot: rot - 90 }))} onRemove={removeSel}
        colours={[]} onColour={() => {}} onColourReset={() => {}}
        onCopy={copyOnTerrace} onNudge={step} onTurnBy={deg => gardenStep(g, (at, rot) => ({ at, rot: rot + deg }))} />
    )
  }
  /** "En till likadan" on the terrace: on a free spot of it, selected. */
  const copyOnTerrace = () => { if (selGarden) addOnTerrace(selGarden.type as GardenType, selGarden.at) }

  // ---------- the house build: walking (WP4) ----------
  // a piece she tapped while walking: "Vill du ändra soffan?" where she tapped it
  const [walkEdit, setWalkEdit] = useState<{ id: string; x: number; y: number; top?: number; foot?: number } | null>(null)
  useEffect(() => { if (!walking) setWalkEdit(null) }, [walking])
  // the last glide to a tapped spot (for the tests)
  const glideNow = useRef<Glide | null>(null)
  /** "Ja, visa den": the walk ends in the piece's room, seen the way she looked, the piece selected. */
  const editFromWalk = (id: string) => {
    const it = b.items.find(x => x.id === id)
    setWalkEdit(null)
    if (!it) return
    const r = roomOfItem(b, it), fi = itemFloor(b, it)
    if (!r || !b.floors[fi]?.rooms.some(x => x.name === r && !x.addition)) return
    const gaze = walk?.heading
    endWalk(); setChip('rum')
    rf.focusRoom(fi, r, 'list', gaze != null ? { heading: gaze, keep: true } : {})
    setSel({ kind: 'item', id: it.id, floor: it.floor })
  }

  /** The room she is in, its outline: what a dragged or nudged piece stays inside. */
  const focusPoly = useMemo(() => (rf.focus ? limitOf(rf.focus.floor, rf.focus.room) : null), [rf.focus?.floor, rf.focus?.room, b]) // eslint-disable-line react-hooks/exhaustive-deps
  // the house build (after the room focus, whose cut it follows): what hangs on a wall above the cut goes with the wall (wall cupboards, mirrors)
  const wallOfHung = useMemo(() => {
    const m = new Map<string, string>()
    if (!house) return m
    for (const it of b.items) if ((Number(it.elevation) || 0) >= CUT_HEIGHT - 0.02) { const w = snapPose(b, it, { at: it.at, rot: Number(it.rotation_deg) || 0 }).wallId; if (w) m.set(it.id, w) }
    return m
  }, [house, b])
  const cutSig = rf.cutaway
  // one fixtures group per floor: the upper ones slide away with their floors for the plan views
  const hiddenBase = useMemo(() => b.floors.map((_, fi) => (it: FixtureItem) => (!showFurniture && it.furniture) || itemFloor(b, it) !== fi), [showFurniture, b])
  // only the cut floor gets a new test, and only when what it hides changes: the others keep theirs
  const hiddenKeep = useMemo(() => ({ current: new Map<string, (it: FixtureItem) => boolean>() }), [hiddenBase])
  // in a room, what stands tall in another room on the camera's side of hers (an arch between
  // pilasters, a chimney breast, a tall cupboard) goes with the cut walls, so it never stands in front
  // of her room. It is only made invisible (TallHider): leaving it out of the fixtures would build
  // the floor's furniture again at every turn into another sector
  const tallFront = useMemo(() => {
    const f = rf.focus, sector = rf.sector
    if (!house || !f || !cutSig || cutSig.floor !== f.floor || sector == null) return [] as string[]
    const poly = roomPoly(b, f.floor, f.room)
    if (!poly) return [] as string[]
    const mid = areaCentroid(poly), toCam = toCamera(sector)
    // only what stands on the floor: a lamp hung from the ceiling is not in the way, and keeps its light
    // an arch is part of the walls: on her floor it goes with them, in her own room too, so it
    // never stands across the room over the furniture and the move disc
    return b.items.filter(it => itemFloor(b, it) === f.floor && (it.type === 'valvbage' || ((Number(it.elevation) || 0) < 0.3 && (Number(it.elevation) || 0) + it.height > TALL_IN_FRONT && roomOfItem(b, it) !== f.room
      && (it.at[0] - mid[0]) * toCam[0] + (it.at[1] - mid[1]) * toCam[1] > 0))).map(it => it.id)
  }, [house, rf.focus, rf.sector, cutSig, b])
  const hiddenOn = useMemo(() => hiddenBase.map((fn, fi) => {
    if (!cutSig || cutSig.floor !== fi) return fn
    const gone = [...wallOfHung].filter(([, w]) => cutSig.cut.has(w)).map(([id]) => id).sort()
    if (!gone.length) return fn
    const k = `${fi}|${gone.join(',')}`
    let f = hiddenKeep.current.get(k)
    if (!f) { const set = new Set(gone); f = (it: FixtureItem) => fn(it) || set.has(it.id); hiddenKeep.current.set(k, f) }
    return f
  }), [hiddenBase, cutSig, wallOfHung, hiddenKeep])
  extraNow.current = () => ({ selected: sel?.id ?? null, toast: toast?.text ?? null, dock: dockNow(), sheet: pieceMore ? 'more' : sheetNow.current })
  // in a room the tool is always Möblera (or Färger): never Titta
  useEffect(() => { if (house && rf.place === 'rum' && tool === 'none') setTool('mobel') }, [house, rf.place, tool])
  // the plate offered by a tap in another room: "Gå till köket"
  const [plate, setPlate] = useState<{ floor: number; room: string; x: number; y: number; text?: string } | null>(null)
  // the plate is kept inside the picture: beside the tap, or under it when there is no room above
  const plateEl = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const el = plateEl.current, host = el?.parentElement
    if (!el || !host || !plate) return
    const W = host.clientWidth, H = host.clientHeight, w = el.offsetWidth, h = el.offsetHeight, m = 12
    const left = Math.max(m, Math.min(W - w - m, plate.x - w / 2))
    // the stair's plate stands well above the tap: the steps above it stay in sight
    const lift = plate.text ? 64 : 14
    let top = plate.y - h - lift
    if (top < m) top = plate.y + 14
    el.style.left = `${Math.round(left)}px`
    el.style.top = `${Math.round(Math.max(m, Math.min(H - h - m, top)))}px`
    el.style.visibility = 'visible'
  }, [plate])
  /** The house build, in a room: the panel's room list goes to the room she picks (what she adds always goes in the room she is in). */
  const pickRoomCtx = (c: RoomCtx | null) => { const f = rf.focus; if (c && f && (c.floorIdx !== f.floor || c.name !== f.room)) rf.focusRoom(c.floorIdx, c.name) }
  /** The house build: going in from a room starts the walk in that room. */
  const focusStart = (): Start | null => {
    const f = rf.focus
    // on the terrace: a free place on it about three metres from its middle (the table), looking
    // across the terrace to the house, with nothing standing within 1.8 m in the picture
    const t = f?.room === TERRACE ? terracePlace(b) : null
    if (t) {
      const feet = t.level + 0.1
      const body = obs.filter(o => o.y1 > feet + 0.3 && o.y0 < feet + 1.7)
      const free = (q: P2) => { const c = collide(q, 0.35, feet, obs); return Math.hypot(c[0] - q[0], c[1] - q[1]) < 1e-3 }
      const edgeDist = (q: P2) => Math.min(...t.poly.map((a, i) => { const c = t.poly[(i + 1) % t.poly.length], e = sub(c, a), L2 = e[0] * e[0] + e[1] * e[1] || 1; const k = Math.max(0, Math.min(1, ((q[0] - a[0]) * e[0] + (q[1] - a[1]) * e[1]) / L2)); return Math.hypot(q[0] - a[0] - e[0] * k, q[1] - a[1] - e[1] * k) }))
      let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity
      for (const v of t.poly) { xs = Math.min(xs, v[0]); xe = Math.max(xe, v[0]); ys = Math.min(ys, v[1]); ye = Math.max(ye, v[1]) }
      let best: { p: P2; score: number } | null = null
      for (let x = xs + 0.15; x < xe; x += 0.3) for (let y = ys + 0.15; y < ye; y += 0.3) {
        const q: P2 = [x, y]
        if (!pointInPolygon(q, t.poly) || edgeDist(q) < 0.5 || !free(q)) continue
        const d = Math.hypot(t.at[0] - q[0], t.at[1] - q[1])
        if (d < 1.5) continue
        const u: P2 = [(t.at[0] - q[0]) / d, (t.at[1] - q[1]) / d]
        // nothing standing close in the picture (a chair right under her nose)
        const close = body.some(o => { const v = sub(o.c, q), along = v[0] * u[0] + v[1] * u[1]; return along > 0 && along < 1.8 + Math.max(o.hx, o.hy) && Math.abs(v[0] * u[1] - v[1] * u[0]) < along * 0.5 + Math.max(o.hx, o.hy) })
        // looking toward the house rather than away from it
        const toHouse = u[0] * t.toHouse[0] + u[1] * t.toHouse[1]
        const score = -Math.abs(d - 3.2) + toHouse - (close ? 4 : 0)
        if (!best || score > best.score) best = { p: q, score }
      }
      const p = best?.p ?? t.at
      const look: P2 = best ? sub(t.at, p) : t.toHouse
      return { key: 'terrass', label: TERRACE, p, heading: (((Math.atan2(look[0], look[1]) * 180) / Math.PI) + 360) % 360, feet }
    }
    const r = f ? b.floors[f.floor]?.rooms.find(x => x.name === f.room) : undefined
    if (!f || !r) return null
    const spot = walkSpot(b, obs, f.floor, r, { house: features.house })
    return { key: `rum-${f.floor}|${f.room}`, label: roomDisplayName(f.room), p: spot.p, heading: spot.heading, feet: b.floors[f.floor].level + 0.1 }
  }
  /** The room on either side of a point on a surface (a window, a sill, a wall end), when neither side is the room in focus. */
  const roomBeside = (h: Hit, fi: number, own: string): string | null => {
    const p: P2 = [h.point.x, -h.point.z]
    const n: P2 = h.normal && Math.abs(h.normal.y) < 0.7 ? [h.normal.x, -h.normal.z] : [0, 0]
    const sides = [roomAt(b, add(p, mul(n, 0.3)), fi)?.name, roomAt(b, sub(p, mul(n, 0.3)), fi)?.name, roomAt(b, p, fi)?.name]
    if (sides.includes(own)) return null
    return sides.find((x): x is string => !!x) ?? null
  }
  /** The stair, tapped from the hall at its foot or at its top: the hall at its other end. */
  const stairPlateOf = (h: Hit): { floor: number; room: string; text: string } | null => {
    const f = rf.focus
    if (!f) return null
    const p: P2 = [h.point.x, -h.point.z]
    const st = b.stairs.find(x => x.steps.some(step => pointInPolygon(p, step.polygon))) ?? (b.stairs.length === 1 ? b.stairs[0] : undefined)
    if (!st || !st.steps.length) return null
    const foot = roomAt(b, centroidOf(st.steps[0].polygon), st.from)?.name
    const head = roomAt(b, centroidOf(st.steps[st.steps.length - 1].polygon), st.to)?.name
    if (f.floor === st.from && f.room === foot && head) return { floor: st.to, room: head, text: `Gå upp till ${roomInSentence(head)}` }
    if (f.floor === st.to && f.room === head && foot) return { floor: st.from, room: foot, text: `Gå ner till ${roomInSentence(foot)}` }
    return null
  }
  /** Whether a piece stands in the room in focus. */
  const inFocus = (it: FixtureItem) => !rf.focus || (itemFloor(b, it) === rf.focus.floor && roomOfItem(b, it) === rf.focus.room)
  /** The room a tap landed in when it is not the room in focus (a piece, a floor, a wall face), else null. */
  const otherRoomOf = (h: Hit, d: Record<string, unknown>): string | null => {
    const f = rf.focus
    if (!f) return null
    if (d.kind === 'item' && typeof d.id === 'string') {
      const it = b.items.find(x => x.id === d.id)
      if (!it || inFocus(it)) return null
      const r = itemFloor(b, it) === f.floor ? roomOfItem(b, it) : ''
      return r || '-'
    }
    const p: P2 = [h.point.x, -h.point.z]
    if (d.kind === 'floor') {
      const r = (typeof d.room === 'string' ? d.room : undefined) ?? roomAt(b, p, f.floor)?.name
      return r && r !== f.room ? r : null
    }
    if (d.kind === 'wall' && typeof d.id === 'string') {
      const w = b.floors[f.floor]?.walls.find(x => x.id === d.id)
      if (!w) return null
      const u = wallDir(w)
      const at = (n: P2) => paintSpaceAt(b, f.floor, add(add(w.a, mul(u, project(w, p).s)), mul(n, w.thickness / 2 + 0.05)), n)
      const right: P2 = [u[1], -u[0]], left: P2 = [-u[1], u[0]]
      // the top of a wall (its cut, its cap): a wall of the room in focus is her own, whichever side the finger landed on
      if (!h.normal || Math.abs(h.normal.y) >= 0.7) {
        const sides = [at(right), at(left)]
        if (sides.some(x => x?.rooms.includes(f.room))) return null
        return sides.find(x => x?.rooms.length)?.rooms[0] ?? roomBeside(h, f.floor, f.room)
      }
      const space = at([h.normal.x, -h.normal.z])
      if (!space || space.rooms.includes(f.room)) return null
      return space.rooms[0] ?? roomBeside(h, f.floor, f.room)
    }
    // anything else in another room (a window, a sill, a door frame): the room it is in
    if (d.kind === 'stair') return null
    return roomBeside(h, f.floor, f.room)
  }
  /** Shows "Gå till ..." where she tapped; '-' (a piece of unknown room) offers nothing. */
  const offerRoom = (room: string, h: Hit, to?: { floor: number; text: string }) => {
    const f = rf.focus
    const floor = to?.floor ?? f?.floor
    if (!f || floor == null || room === '-' || !b.floors[floor]?.rooms.some(r => r.name === room)) return
    const host = document.querySelector('.viewer .canvas')?.getBoundingClientRect()
    const sp = api.current?.toScreen([h.point.x, -h.point.z], h.point.y)
    if (!host || !sp) return
    setPlate({ floor, room, x: sp[0] - host.left, y: sp[1] - host.top, text: to?.text })
  }
  // the plate goes when she goes, or when the picture turns under it
  useEffect(() => { setPlate(null) }, [rf.focus?.room, rf.place])

  // ---------- the house build: the chrome over the full-screen picture (house/HouseChrome) ----------
  const [sheet, setSheetState] = useState<SheetId | null>(null)
  sheetNow.current = sheet
  // a message that stays (a removal, with its Ångra) goes at her next action once it has been there ten seconds
  useEffect(() => { setToastState(t => (t?.sticky && performance.now() - (t.at ?? 0) >= STICKY_MS ? null : t)) }, [sel?.id, sheet, selRow, pieceMore, rf.focus?.room])
  // ... and at any press or key of hers once the ten seconds are up (not one on the message's own buttons)
  const stickyAt = toast?.sticky ? toast.at ?? 0 : null
  useEffect(() => {
    if (stickyAt == null) return
    const next = (e: Event) => {
      if (performance.now() - stickyAt < STICKY_MS) return
      if ((e.target as Element | null)?.closest?.('.toast3d')) return
      setToastState(t => (t?.sticky && t.at === stickyAt ? null : t))
    }
    window.addEventListener('pointerdown', next, true)
    window.addEventListener('keydown', next, true)
    return () => { window.removeEventListener('pointerdown', next, true); window.removeEventListener('keydown', next, true) }
  }, [stickyAt])
  // the suggestion's strip goes once the suggestion is no longer what she sees (Ångra, a change of her own), when she selects a piece or opens a sheet
  useEffect(() => { if (furnishStrip && (activeVariant()?.state !== furnished.current || sel || sheet)) setFurnishStrip(false) }, [vs, sel, sheet]) // eslint-disable-line react-hooks/exhaustive-deps
  // a piece selected more than half out of the free part of the picture: the room turns the least way to show it
  // (judged once a sheet that closed with the selection has given the picture back, with the free
  // part of the picture as it is then: never the one with the sheet still in it)
  useEffect(() => {
    const it = selItem
    if (!house || readOnly || !it || rf.place !== 'rum' || walking || rf.flying) return
    let gone = false
    const t = window.setTimeout(() => afterSheet(() => {
      const host = document.querySelector('.viewer .canvas')?.getBoundingClientRect()
      if (gone || !host) return
      const level = b.floors[itemFloor(b, it)]?.level ?? 0, ins = insetsRef.current
      const pts = footprint(it, { at: it.at, rot: Number(it.rotation_deg) || 0 }).map(p => api.current?.toScreen(p, level + (Number(it.elevation) || 0) + 0.2) ?? null)
      const inside = pts.filter(q => q && q[0] > host.left + ins.l && q[0] < host.right - ins.r && q[1] > host.top + ins.t && q[1] < host.bottom - ins.b).length
      if (inside * 2 < pts.length) rf.reveal(it.at)
    }, 'reveal'), 80)
    return () => { gone = true; window.clearTimeout(t); cancelAnimationFrame(waits.current.reveal) }
  }, [house, selItem?.id, rf.place]) // eslint-disable-line react-hooks/exhaustive-deps
  const [cover, setCover] = useState<Cover | null>(null)
  const [vp, setVp] = useState(() => (typeof window === 'undefined' ? { w: 1194, h: 834 } : { w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    if (!house) return
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [house])
  // the first open shows the welcome; a browser that keeps nothing goes straight to Hela huset
  const [welcome, setWelcome] = useState(() => house && !readOnly && storageWorks() && !readPref<boolean>('welcome'))
  const [large, setLargeState] = useState(() => house && !!readPref<boolean>('large'))
  const setLarge = (v: boolean) => { setLargeState(v); writePref('large', v || null) }
  const [houseTab, setHouseTab] = useState<HouseTab>(base.entry)
  // the card of the room she came back from, and the plate a card under the mouse lights up
  const [lit, setLit] = useState<{ floor: number; room: string } | null>(null)
  const [plateLit, setPlateLit] = useState<string | null>(null)
  // the tips are shown once each (not in the browser tests unless asked for with ?tips=1)
  const tipsOn = !testMode || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('tips'))
  const [tipsSeen, setTipsSeen] = useState<TipId[]>(() => (house ? readPref<TipId[]>('tips') ?? [] : []))
  const markTip = useCallback((id: TipId) => setTipsSeen(t => { if (t.includes(id)) return t; const n = [...t, id]; writePref('tips', n); return n }), [])
  // when her last change was kept, for the footer of Inställningar
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  /** Opens or closes a sheet (painting is the paint dock, not a sheet: Färger is never left on under one). */
  const setSheet = (next: SheetId | null) => {
    setSheetState(next)
    if (tool === 'farg') { setSel(null); setTool(rf.focus ? 'mobel' : 'none') }
  }
  // out of the room (Hela huset, a walk): what was opened for the room closes
  useEffect(() => {
    if (!house) return
    if (walking) setSheetState(s => (s === 'settings' ? s : null))
    else if (rf.place === 'hus' && !rf.focus) setSheetState(s => (s === 'add' ? null : s))
  }, [house, walking, rf.place, rf.focus, rf.houseFloor])
  // the free part of the picture: the top band, the dock, and whatever a sheet or the list covers
  // (an empty room's card in landscape lifts the room a little, by the lens shift alone: the room is
  // never fitted to it, so the camera stays where it is when the card goes)
  const [emptyUp, setEmptyUp] = useState(false)
  const insetsFor = (cv: Cover | null) => {
    const portrait = vp.h > vp.w
    const ins = { t: 88, b: 112, l: 16, r: 16 }
    if (rf.place === 'hus') { if (portrait) ins.b = Math.round(vp.h * 0.4) + 24; else { ins.l = 360; ins.b = 40 } }
    if (cv?.side === 'right') ins.r = cv.px + 16
    // a sheet taller than most of the screen leaves the room where it was: it would have no room left to fit in
    if (cv?.side === 'bottom') ins.b = Math.max(ins.b, Math.min(cv.px + 16, Math.round(vp.h * 0.6)))
    return ins
  }
  useEffect(() => {
    if (!house) return
    const ins = insetsFor(cover)
    const c = rf.insets
    if (c.t !== ins.t || c.b !== ins.b || c.l !== ins.l || c.r !== ins.r) rf.setInsets(ins)
  }, [house, vp, rf.place, cover]) // eslint-disable-line react-hooks/exhaustive-deps
  const coverRef = useRef(cover)
  coverRef.current = cover
  const insetsRef = useRef(rf.insets)
  insetsRef.current = rf.insets
  const insetsForRef = useRef(insetsFor)
  insetsForRef.current = insetsFor
  /**
   * The house build: runs `fn` once a sheet that was just closed has given the picture back (its
   * cover gone, the free part of the picture measured again, and the room fitted to it and
   * standing still: a sheet from the bottom moves the room when it opens and when it closes), so
   * what is placed "in sight" is placed in the picture she will see. At most three seconds.
   */
  const afterSheet = (fn: () => void, slot: 'add' | 'reveal' = 'add') => {
    const t0 = performance.now()
    let calm = 0, last = ''
    const tick = () => {
      const l = rf.live.current, ins = insetsRef.current, want = insetsForRef.current(null)
      const sig = l ? `${l.heading.toFixed(2)}|${l.dist.toFixed(3)}|${l.elevation.toFixed(2)}|${Math.round(l.pivotPx?.x ?? 0)}|${Math.round(l.pivotPx?.y ?? 0)}` : ''
      const ready = coverRef.current == null && ins.t === want.t && ins.b === want.b && ins.l === want.l && ins.r === want.r && !rf.busy()
      calm = ready && sig === last ? calm + 1 : 0
      last = sig
      if (calm >= 2 || performance.now() - t0 > 3000) { waits.current[slot] = 0; fn(); return }
      waits.current[slot] = requestAnimationFrame(tick)
    }
    cancelAnimationFrame(waits.current[slot])
    waits.current[slot] = requestAnimationFrame(tick)
  }
  const waits = useRef({ add: 0, reveal: 0 })
  useEffect(() => () => { cancelAnimationFrame(waits.current.add); cancelAnimationFrame(waits.current.reveal) }, [])
  // Safari keeps the site's storage longer when asked (and for good on the home screen)
  useEffect(() => { if (!house || readOnly) return; try { void navigator.storage?.persist?.().catch(() => {}) } catch { /* not offered */ } }, [house, readOnly])
  // her one house: the copy the first change makes is "Mitt hus", and it is never mentioned
  useEffect(() => { if (!house) return; setFirstIdeaName('Mitt hus'); return () => setFirstIdeaName('Min idé') }, [house])
  // she is somewhere in the house: the welcome has been seen
  useEffect(() => { if (welcome && (rf.focus || rf.houseFloor != null || walking)) { setWelcome(false); writePref('welcome', true) } }, [welcome, rf.focus, rf.houseFloor, walking])
  useEffect(() => { if (rf.houseFloor != null) setHouseTab(rf.houseFloor) }, [rf.houseFloor])
  useEffect(() => { if (rf.focus) { markTip('hus'); setLit(null) } }, [rf.focus, markTip])
  // where she was, for the next visit: the room (and how she had turned it) or the floor
  const focusNow = useRef(rf.focus)
  focusNow.current = rf.focus
  // the room is kept with the way she had turned it, so the next visit opens on the same side of it:
  // written when she arrives, again whenever she has turned it (checked every second and a half,
  // and at once when the page goes away; Safari does not always say that it does)
  const keptHeading = useRef<number | null>(null)
  const flyingRef = useRef(rf.flying)
  flyingRef.current = rf.flying
  useEffect(() => {
    if (!house || readOnly || welcome || walking) return
    keptHeading.current = null
    if (rf.focus) writePref('last', { place: 'rum', floor: rf.focus.floor, room: rf.focus.room } satisfies LastPlace)
    else if (rf.houseFloor != null) writePref('last', { place: 'hus', floor: rf.houseFloor } satisfies LastPlace)
  }, [house, readOnly, welcome, walking, rf.focus, rf.houseFloor])
  useEffect(() => {
    if (!house || readOnly || welcome || walking) return
    const keep = (force = false) => {
      const f = focusNow.current, h = rf.live.current?.heading
      if (!f || h == null || (!force && flyingRef.current)) return
      const deg = Math.round((((h % 360) + 360) % 360) * 10) / 10
      if (!force && keptHeading.current != null && Math.abs(deg - keptHeading.current) < 1) return
      keptHeading.current = deg
      writePref('last', { place: 'rum', floor: f.floor, room: f.room, heading: deg } satisfies LastPlace)
    }
    const id = window.setInterval(() => keep(), 1500)
    const hide = () => { if (document.visibilityState === 'hidden') keep(true) }
    const gone = () => keep(true)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', gone)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', gone) }
  }, [house, readOnly, welcome, walking, rf.live])
  // once the picture is up: back where she was last time, with a word about where that is
  const restored = useRef(false)
  // back in her room on a later visit: plaster over the picture fades away once the room is set up
  const [reveal, setReveal] = useState(false)
  const houseReady = useRef<() => void>(() => {})
  houseReady.current = () => {
    if (!house || readOnly || restored.current) return
    restored.current = true
    stateSeen.current.ready = true
    if (welcome) return
    const last = readPref<LastPlace>('last')
    const r = last?.place === 'rum' && last.room ? b.floors[last.floor]?.rooms.find(x => x.name === last.room && !x.addition) : undefined
    if (last && r) {
      // no flight in from outside: the plaster blink hides the jump, and the walls in front of
      // the room are already down when the picture shows it
      setReveal(true)
      rf.focusRoom(last.floor, r.name, 'list', { heading: last.heading, instant: true })
      say(`Du är i ${roomInSentence(r.name)}. ${tapWord} på Hela huset för att se alla rum.`, undefined, 8000)
    } else goView(planViewId(last?.place === 'hus' && b.floors[last.floor] ? last.floor : b.entry))
  }
  const roomCounts = useMemo(() => {
    const m = new Map<string, number>()
    if (!house) return m
    for (const it of b.items) {
      if (!it.furniture) continue
      const r = roomOfItem(b, it)
      if (r) { const k = `${itemFloor(b, it)}|${r}`; m.set(k, (m.get(k) ?? 0) + 1) }
    }
    return m
  }, [house, b])
  const countIn = useCallback((fi: number, r: string) => roomCounts.get(`${fi}|${r}`) ?? 0, [roomCounts])
  // the rooms "Möblera alla tomma rum åt mig" tried and could not fill (this visit): with the wet
  // rooms, which keep their fittings, they no longer count as rooms it could still furnish
  const [noSuggestion, setNoSuggestion] = useState<ReadonlySet<string>>(() => new Set())
  const emptyLeft = (skip: ReadonlySet<string>) => b.floors.flatMap((_, fi) => listedRooms(b, fi).filter(r => !keepsFittings(r) && countIn(fi, r.name) === 0 && !skip.has(`${fi}|${r.name}`)).map(r => ({ fi, r })))
  const moreToFurnish = house && emptyLeft(noSuggestion).length > 0
  /** "Sluta gå runt": into the room she stands in, else Hela huset. */
  const walkExit = () => {
    const r = room, fi = walk?.floorIdx
    // the room is seen the way she was looking (spec 2.8): her gaze is the room's heading
    const gaze = walk ? { heading: walk.heading, keep: true } : {}
    if (r && fi != null && !r.addition && !lookIn) { endWalk(); setChip('rum'); rf.focusRoom(fi, r.name, 'list', gaze); return }
    if (lookIn && doorOf) { endWalk(); setChip('rum'); rf.focusRoom(doorOf.fi, doorOf.name, 'list', gaze); return }
    // standing on the terrace: back to the terrace
    const t = house ? terracePlace(b) : null
    if (t && walk && pointInPolygon(walk.p, t.poly)) { endWalk(); setChip('rum'); rf.focusRoom(b.entry, TERRACE, 'list', gaze); return }
    goView(planViewId(fi ?? b.entry))
  }
  // the chrome is the house build's own screen; a read-only view of the house keeps the old one
  const chrome = house && !readOnly
  const chromeRoot = useRef<HTMLDivElement>(null)
  // a pinch on the chrome never zooms the page (Safari)
  useEffect(() => {
    const el = chromeRoot.current
    if (!chrome || !el) return
    const stop = (e: Event) => e.preventDefault()
    el.addEventListener('gesturestart', stop)
    return () => el.removeEventListener('gesturestart', stop)
  }, [chrome])
  /** "Öppna huset": the roof lifts and the camera glides into Hela huset, the ground floor. */
  const openHouse = () => { setWelcome(false); writePref('welcome', true); goView(planViewId(b.entry)) }
  /** "‹ Hela huset": the dollhouse of the floor she was on, the card of the room she left lit. */
  // (from a place outside, the terrace, back to Ute, where she came from)
  const backToHouse = () => { const f = rf.focus; setSheet(null); if (f?.room === TERRACE) { setLit(null); chooseTab('ute'); return } setLit(f); goView(planViewId(f?.floor ?? rf.houseFloor ?? b.entry)) }
  const chooseTab = (t: HouseTab) => { setHouseTab(t); goView(t === 'ute' ? 'snett' : planViewId(t)) }
  const chromeGo = (fi: number, r: string, via: Via) => { setSheet(null); rf.focusRoom(fi, r, via) }
  /** Hela huset: a tap on a room (its floor, a wall, a plate) opens it; a tap on a piece opens its room with the piece selected. */
  const openFromHouse = (h: Hit | null, itemId?: string): boolean => {
    const fi = rf.houseFloor
    if (!chrome || walking || rf.focus || tool === 'farg' || tool === 'measure') return false
    // the house from outside (the welcome, Ute): a tap only looks; painting the outside has its own button
    if (fi == null) return tool === 'none'
    const it = itemId ? b.items.find(x => x.id === itemId) : undefined
    if (it) {
      const r = roomOfItem(b, it), f = itemFloor(b, it)
      if (r && b.floors[f]?.rooms.some(x => x.name === r && !x.addition)) {
        rf.focusRoom(f, r, 'list')
        if (it.furniture) setSel({ kind: 'item', id: it.id, floor: it.floor })
      }
      return true
    }
    if (!h) return true
    const d = resolveHit(b, h)
    if (d.kind === 'item' && typeof d.id === 'string') return openFromHouse(null, d.id)
    const p: P2 = [h.point.x, -h.point.z]
    const name = (d.kind === 'floor' && typeof d.room === 'string' ? d.room : undefined) ?? roomAt(b, p, fi)?.name ?? roomBeside(h, fi, '\u0000')
    const r = name ? b.floors[fi]?.rooms.find(x => x.name === name && !x.addition) : undefined
    if (r) rf.focusRoom(fi, r.name, 'list')
    return true
  }
  // "Visa hela rummet": offered once she has turned or zoomed the room herself and less than 60% of
  // its floor is left in the free part of the picture; a tap frames the room again from where she looks
  const [wholeOffer, setWholeOffer] = useState(false)
  const movedByHand = useRef(false)
  useEffect(() => { movedByHand.current = false; setWholeOffer(false) }, [rf.focus?.floor, rf.focus?.room, rf.flying, rf.topView])
  useEffect(() => {
    const f = rf.focus
    if (!chrome || rf.place !== 'rum' || rf.flying || !f) return
    const r = b.floors[f.floor]?.rooms.find(x => x.name === f.room)
    if (!r?.polygon) return
    const level = b.floors[f.floor].level
    const pts = floorSamples(r.polygon)
    const id = window.setInterval(() => {
      if (!movedByHand.current) return
      const host = document.querySelector('.viewer .canvas')?.getBoundingClientRect()
      if (!host) return
      const ins = rf.insets
      const share = shareInside(pts.map(p => api.current?.toScreen(p, level) ?? null), { l: host.left + ins.l, t: host.top + ins.t, r: host.right - ins.r, b: host.bottom - ins.b })
      setWholeOffer(offerWhole(share, movedByHand.current))
    }, 500)
    return () => window.clearInterval(id)
  }, [chrome, rf.place, rf.flying, rf.focus, rf.insets, b]) // eslint-disable-line react-hooks/exhaustive-deps
  const showWhole = () => { movedByHand.current = false; setWholeOffer(false); resetView() }
  // the tips, one at a time and each once: Hela huset, the first room, the first piece selected
  const tip: { id: TipId; piece?: string; pron?: 'den' | 'det' } | null = !chrome || !tipsOn || welcome || sheet || rf.flying ? null
    : rf.place === 'hus' && rf.houseFloor != null && !tipsSeen.includes('hus') ? { id: 'hus' }
      : rf.place === 'rum' && selItem?.furniture && !tipsSeen.includes('val') ? { id: 'val', piece: pieceDefinite(selItem.name) ?? undefined, pron: itWord(selItem.name) as 'den' | 'det' }
        : rf.place === 'rum' && !sel && !tipsSeen.includes('rum') ? { id: 'rum' } : null
  // a tip goes when she does what it says: turns the room or taps a piece, drags the piece
  useEffect(() => { if (chrome && sel && rf.place === 'rum') markTip('rum') }, [chrome, sel, rf.place, markTip])
  // the first piece's tip is had once she has let go of that piece (Klar, another piece): it does not come back at every new one
  const valFor = useRef<string | null>(null)
  if (tip?.id === 'val' && selItem) valFor.current = selItem.id
  useEffect(() => { if (valFor.current && sel?.id !== valFor.current) { valFor.current = null; markTip('val') } }, [sel?.id, markTip])
  // the quiet "Sparat" plate after the first change of a visit, and the time for Inställningar
  const [savedPlate, setSavedPlate] = useState(false)
  const stateSeen = useRef<{ ready: boolean; state: unknown; once: boolean }>({ ready: false, state: undefined, once: false })
  useEffect(() => {
    const s = stateSeen.current, st = active?.state ?? null
    if (!chrome) return
    if (!s.ready) { s.state = st; return }
    if (st === s.state) return
    s.state = st
    setSavedAt(new Date())
    if (s.once) return
    s.once = true
    setSavedPlate(true)
    const t = setTimeout(() => setSavedPlate(false), 2000)
    return () => clearTimeout(t)
  }, [active?.state]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The stair is cut with the walls when the room in focus is the one it stands in (the hall). */
  const stairCut = (st: (typeof b.stairs)[number]): number | undefined => {
    const f = rf.focus
    const poly = f && f.floor === st.from ? b.floors[f.floor]?.rooms.find(r => r.name === f.room)?.polygon : undefined
    // a step over the room (its middle, or a corner drawn in a little, so a step that only touches the room's edge does not count)
    const over = (q: P2[]) => { const c = centroidOf(q); return pointInPolygon(c, poly!) || q.some(v => pointInPolygon(add(c, mul(sub(v, c), 0.8)), poly!)) }
    return poly && st.steps.some(step => over(step.polygon)) ? CUT_HEIGHT : undefined
  }

  // ---------- clicks in the scene ----------
  const handleHit = (h: Hit | null) => {
    if (carry.current) { endCarry(true); return }
    setPlate(null)
    if (!h) return
    const p: P2 = [h.point.x, -h.point.z]
    if (tool === 'measure') {
      setTapes(ts => {
        const last = ts[ts.length - 1]
        if (last && !last.b) return [...ts.slice(0, -1), { ...last, b: h.point }]
        return [...ts, { a: h.point, b: null }]
      })
      return
    }
    // the house build, Måla huset: a tap on a window or a door picks it ("Bara det här fönstret"),
    // on the facade or the roof turns to its tab; nothing else happens under the dock
    if (chrome && outPaint && rf.place === 'hus' && rf.houseFloor == null && !walking) {
      const d = resolveHit(b, h)
      const o = d.kind === 'opening' && typeof d.id === 'string' ? b.floors.flatMap(f => f.openings).find(x => x.id === d.id) : undefined
      const w = o?.wallId ? b.floors.flatMap(f => f.walls).find(x => x.id === o.wallId) : undefined
      if (o && w?.kind === 'yttervägg') { setOutPaint('frames'); setOutPick(o.id); return }
      if (d.kind === 'roof') { setOutPaint('roof'); return }
      if (d.kind === 'wall') { setOutPaint('facade'); return }
      return
    }
    // the house build, Hela huset: a tap opens the room it landed in
    if (openFromHouse(h)) return
    const d = resolveHit(b, h)
    const id = typeof d.id === 'string' ? d.id : undefined
    // the house build, walking: a door opens or closes, a piece asks "Vill du ändra soffan?", nothing else is selected
    if (chrome && walking) {
      if (d.kind === 'opening' && id) { toggleDoor(id); return }
      const it = d.kind === 'item' && id ? b.items.find(x => x.id === id) : undefined
      const sp = it?.furniture ? api.current?.toScreen([h.point.x, -h.point.z], h.point.y) : null
      // where the piece's top and foot are on screen, under the tap: the plate goes above it
      const lv = it ? b.floors[itemFloor(b, it)]?.level ?? 0 : 0
      const topY = it ? api.current?.toScreen([h.point.x, -h.point.z], lv + (Number(it.elevation) || 0) + it.height)?.[1] : undefined
      const footY = it ? api.current?.toScreen([h.point.x, -h.point.z], lv + (Number(it.elevation) || 0))?.[1] : undefined
      setWalkEdit(it && sp ? { id: it.id, x: sp[0], y: sp[1], top: topY != null ? Math.min(sp[1], topY) : undefined, foot: footY != null ? Math.max(sp[1], footY) : undefined } : null)
      return
    }
    if (walking && tool === 'none' && d.kind === 'opening' && id) { toggleDoor(id); return }
    // the house build, a room in focus: a tap on another room selects nothing and offers to go there
    if (house && rf.focus && !walking) {
      const other = otherRoomOf(h, d)
      if (other) { setSel(null); offerRoom(other, h); return }
      // a wall of her own room opens the paint dock on Väggarna; while it is open, her floor turns it to Golvet
      if (chrome && !comparing && can.colours && rf.focus.room !== TERRACE) {
        // (with a piece selected, the tap only lets go of it, as a tap on the floor does)
        if (d.kind === 'wall') { if (sel) setSel(null); else openPaint('walls'); return }
        if (paintTab && d.kind === 'floor') { openPaint('floor'); return }
        if (paintTab && d.kind !== 'item') return
      }
    }
    // looking at the home as it is (Före): nothing to select
    if (comparing || readOnly) { setSel(null); return }
    // Titta: a tap still does something. A piece of furniture is selected and Möblera comes up
    // quietly (the view stays); a wall or a floor offers "Ändra färg". A drag only turns the view.
    if (tool === 'none') {
      if (d.kind === 'item' && id && can.furnish) { switchQuietly('mobel'); selectItem(id); return }
      if (!((d.kind === 'wall' || d.kind === 'floor') && can.colours)) { setSel(null); return }
    }
    // the ceiling inside is not the roof: it cannot be painted yet
    if (d.kind === 'ceiling') { setSel(null); if (tool === 'farg' || tool === 'none') say(`Innertaket kan inte målas än. ${tapWord} på en vägg.`); return }
    // (on the terrace, in the house build, its garden things are its furniture)
    if (d.kind === 'garden') { if (tool === 'tradgard' || onTerrace) setSel({ kind: 'garden', id: String(d.id).split('#')[0] }); return }
    if (d.kind === 'item' && id) { selectItem(id); return }
    const floorName = typeof d.floor === 'string' ? d.floor : undefined
    const fi = floorName ? b.floors.findIndex(f => f.name === floorName) : floorAt(b, h.point.y - 0.05)
    if (tool === 'mobel') {
      // Möblera: a click on an item (furniture or a fixed fitting) selected it above; a click
      // anywhere else picks the room to work in and selects nothing
      setSel(null)
      // in a room in focus (the house build) the room stays the one she chose
      if (house && rf.focus) return
      const r = roomAt(b, p, Math.max(0, fi))
      if (r) setRoomCtx({ floorIdx: Math.max(0, fi), name: r.name })
      return
    }
    let roomName = typeof d.room === 'string' ? d.room : undefined
    // an open plan has one floor for several rooms: the room is the one the tap landed in
    if (d.kind === 'floor' && !roomName) roomName = roomAt(b, p, Math.max(0, fi))?.name
    let paint: string[] | undefined
    const wall = d.kind === 'wall' ? b.floors[Math.max(0, fi)]?.walls.find(w => w.id === id) : undefined
    if (wall) {
      // the room on the clicked side of the wall: off the face that was hit, or for a click on
      // the top of the wall, off the side of the centre line the click landed on
      const u = wallDir(wall)
      let n: P2
      if (h.normal && Math.abs(h.normal.y) < 0.7) n = [h.normal.x, -h.normal.z]
      else { const side = Math.sign(cross(u, sub(p, wall.a))) || 1; n = [-u[1] * side, u[0] * side] }
      const q = add(add(wall.a, mul(u, project(wall, p).s)), mul(n, wall.thickness / 2 + 0.05))
      const space = paintSpaceAt(b, Math.max(0, fi), q, n)
      roomName = space?.label
      paint = space?.rooms
    }
    setSel({ kind: String(d.kind), id, floor: floorName ?? (d.kind === 'floor' ? b.floors[Math.max(0, fi)]?.name : undefined), room: roomName, paint, point: h.point.toArray() as [number, number, number] })
  }

  /** Whether a point of a mesh is cut away by its material's clip planes (three.js keeps n·p + c ≥ 0). */
  const clippedAway = (o: THREE.Object3D, p: THREE.Vector3) => {
    const m = (o as THREE.Mesh).material
    const planes = (Array.isArray(m) ? m[0] : m)?.clippingPlanes
    return !!planes?.some(pl => pl.distanceToPoint(p) < -0.002)
  }
  /** Whether a mesh is drawn now: it and its parents shown, its material not hidden. */
  const drawn = (o: THREE.Object3D) => {
    const m = (o as THREE.Mesh).material
    if ((Array.isArray(m) ? m[0] : m)?.visible === false) return false
    for (let x: THREE.Object3D | null = o; x; x = x.parent) if (!x.visible) return false
    return true
  }
  /**
   * The house build: what a tap meets, the way she sees it. What a clip plane cuts away (a door frame
   * above the cut, the top of a cut stair) or what is not drawn is not there to tap. In the hall at
   * the foot or the top of the stair, a ray that crosses the stair before anything she sees is a tap
   * on the stair (also through its cut-away top), so a wall under or behind the stair never opens
   * the paint dock instead. The same order serves the tap and the test hook (hitAt).
   */
  const houseTap = <T extends THREE.Intersection>(xs: T[]): { stair: { hit: Hit; plate: { floor: number; room: string; text: string } } | null; seen: T[] } => {
    const solid = xs.filter(x => (x.object as THREE.Mesh).isMesh && pick(x.object) && drawn(x.object))
    const seen = solid.filter(x => !clippedAway(x.object, x.point))
    const st = rf.focus ? solid.find(x => pick(x.object)?.kind === 'stair') : undefined
    if (st && (!seen.length || st.distance <= seen[0].distance + 0.05)) {
      const hit: Hit = { data: pick(st.object)!, point: st.point.clone(), distance: st.distance }
      const plate = stairPlateOf(hit)
      if (plate) return { stair: { hit, plate }, seen }
    }
    return { stair: null, seen }
  }
  const onSceneClick = (e: ThreeEvent<MouseEvent>) => {
    // in Trädgård, GardenControl takes the presses on the plot
    if (walking || e.delta > 4 || tool === 'tradgard') return
    e.stopPropagation()
    if (placing && selItem) {
      const level = b.floors[itemFloor(b, selItem)].level
      const pt = e.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -level), new THREE.Vector3())
      if (pt) placeAt([pt.x, -pt.z])
      return
    }
    // the first solid thing under the pointer; outlines and guide lines do not count, nor the stair
    // when editing a plan view, whose top treads stand above the walls round it
    const plan = editing && cut !== 'alla'
    // the house build: what a clip plane cuts away is not there to tap (a door frame above the cut,
    // whose whole geometry still catches the ray); the product keeps its taps as they are
    // the house build, in the hall at the foot or the top of the stair: a tap on the stair offers the other hall
    if (house) {
      const t = houseTap(e.intersections)
      if (t.stair) { setSel(null); setPlate(null); offerRoom(t.stair.plate.room, t.stair.hit, t.stair.plate); return }
      e.intersections = t.seen
    }
    const i = e.intersections.find(x => (x.object as THREE.Mesh).isMesh && pick(x.object) && !(plan && skipInPlan(pick(x.object)!)))
    const data = i && pick(i.object)
    // the house build, a room in focus: a small piece (a lamp, a vase) is hit 0.5 m wide at least,
    // so a tap just beside it still selects it (spec 2.5.3); only the pieces of her room count
    // (and a small piece standing on another, the lamp on the table, before the table under it)
    if (house && rf.focus && !walking) {
      let root: THREE.Object3D = e.eventObject
      while (root.parent) root = root.parent
      const f = rf.focus
      const it = itemUnder(b, e.ray, root, f.floor, x => x.furniture && roomOfItem(b, x) === f.room, HIT_MIN)
      const hit = data?.kind === 'item' ? b.items.find(x => x.id === data.id) : undefined
      const small = it && Math.max(it.size[0], it.size[1]) < HIT_MIN
      const chosen = it && (!hit || (it.id !== hit.id && small && (Number(it.elevation) || 0) >= (Number(hit.elevation) || 0) - 0.01)) ? it : hit && inFocus(hit) ? hit : null
      // a rug lies under the middle of a furnished room: while another piece is selected, a tap on
      // it is a tap on the floor ("I'm done"); the next tap selects the rug
      if (chosen && sel?.kind === 'item' && sel.id && sel.id !== chosen.id && (entryOf(chosen)?.placement === 'rug' || chosen.type.startsWith('matta'))) { setSel(null); return }
      if (chosen && chosen === it) { selectItem(it.id); return }
    }
    // Möblera in a plan view: a tap on a wall top that leans over a piece of furniture means the furniture
    if ((tool === 'mobel' || (tool === 'none' && can.furnish)) && cut !== 'alla' && data?.kind !== 'item') {
      let root: THREE.Object3D = e.eventObject
      while (root.parent) root = root.parent
      const it = itemUnder(b, e.ray, root, cut)
      if (it) { if (openFromHouse(null, it.id)) return; if (tool === 'none') switchQuietly('mobel'); selectItem(it.id); return }
    }
    if (i && data) tapHit({ data, point: i.point.clone(), distance: i.distance, normal: i.face ? i.face.normal.clone().transformDirection(i.object.matrixWorld) : undefined })
  }
  // Titta on a touch screen: a tap waits out the double-tap window before it selects, so the first
  // tap of a double tap (which flies there) does not select the facade and open its colour bar
  const tapHit = (h: Hit) => {
    // the house build has no double tap to wait for: a tap acts at once
    if (walking || tool !== 'none' || house) { handleHit(h); return }
    const select = (x: Hit) => {
      // the first of two quick clicks is the one whose selection a double click takes back
      const now = performance.now()
      if (!tapSel.current || now - tapSel.current.at > 600) tapSel.current = { before: selNow.current, at: now }
      hitNow.current(x)
    }
    if (!touch) { select(h); return }
    if (tapWait.current) clearTimeout(tapWait.current)
    // the second tap's own click comes after the flight it started (late, when a frame is slow):
    // it selects nothing
    if (skipTap.current && performance.now() - skipTap.current < 1500) { skipTap.current = 0; tapWait.current = null; return }
    tapWait.current = setTimeout(() => { tapWait.current = null; select(h) }, DOUBLE_TAP_MS)
  }
  hitNow.current = handleHit

  // ---------- keys ----------
  const tools = TOOLS.map(t => t.id)
  const keyState = useRef({ b, sel, tool, walking, hover, editing, tools, measure: can.measure, inRoom: false, chrome: false, paint: false })
  keyState.current = { b, sel, tool, walking, hover, editing, tools, measure: can.measure, inRoom: house && rf.place === 'rum', chrome, paint: !!paintTab || !!outPaint }
  const toggleTop = () => rf.setTopView(!rf.topView)
  const actions = useRef({ pickUp, endCarry, turnCarry, setSel, setTool: chooseTool, turnSel, copySel, removeSel, turn: rf.turn, topView: toggleTop, undo: houseUndo, redo: houseRedo, keyNudge: (it: FixtureItem, d: P2) => { void it; void d }, closePaint: () => {} })
  actions.current = { pickUp, endCarry, turnCarry, setSel, setTool: chooseTool, turnSel, copySel, removeSel, turn: rf.turn, topView: toggleTop, undo: house ? houseUndo : undo, redo: house ? houseRedo : redo, keyNudge: (it: FixtureItem, d: P2) => { keyNudgeRef.current(it, d) }, closePaint: () => { if (paintTab) closePaint(); setOutPaint(null) } }

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') free.current = true
      if (typing(e)) return
      const { b, sel, walking, hover, editing } = keyState.current
      const A = actions.current
      const k = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      const item = sel?.kind === 'item' && sel.id ? b.items.find(i => i.id === sel.id) ?? null : null
      if (mod && k === 'z') { e.preventDefault(); if (!keyState.current.tools.length) return; if (e.shiftKey) A.redo(); else A.undo(); return }
      if (mod && k === 'y') { e.preventDefault(); if (keyState.current.tools.length) A.redo(); return }
      if (keyState.current.tool === 'tradgard' && !walking) {
        const d = getDraft()
        if (d) {
          if (k === 'enter') { e.preventDefault(); const g = finishDraft(); if (g) A.setSel({ kind: 'garden', id: g.id }) }
          else if (k === 'escape') setDraft(null)
          else if (k === 'backspace' || k === 'delete') { e.preventDefault(); setDraft({ ...d, points: d.points.slice(0, -1) }) }
          return
        }
        const step = e.shiftKey ? 90 : 15
        if (gardenDrag.cancel) {
          if (k === 'q') gardenDrag.rotate?.(step)
          else if (k === 'r' || k === 'e') gardenDrag.rotate?.(-step)
          else if (k === 'escape') gardenDrag.cancel()
          return
        }
        const g = sel?.kind === 'garden' && sel.id ? b.garden.find(x => x.id === sel.id) : undefined
        if (g) {
          const box = gardenDefault(g.type).shape === 'box'
          if (mod && k === 'd') { e.preventDefault(); A.copySel(); return }
          if (!mod && box && (k === 'r' || k === 'e')) { A.turnSel(-step, true); return }
          if (!mod && box && k === 'q') { A.turnSel(step, true); return }
          if (k === 'delete' || k === 'backspace') { e.preventDefault(); A.removeSel(); return }
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            const f = api.current?.forward() ?? [0, 1]
            const ax: P2 = Math.abs(f[0]) > Math.abs(f[1]) ? [Math.sign(f[0]), 0] : [0, Math.sign(f[1]) || 1]
            const right: P2 = [ax[1], -ax[0]]
            const dir = e.key === 'ArrowUp' ? ax : e.key === 'ArrowDown' ? mul(ax, -1) : e.key === 'ArrowRight' ? right : mul(right, -1)
            const at = add(g.at, mul(dir, e.shiftKey ? 0.1 : 0.01))
            edit(s => { s.garden = (s.garden ?? []).map(x => (x.id === g.id ? movedItem(x, [Math.round(at[0] * 1000) / 1000, Math.round(at[1] * 1000) / 1000]) : x)) }, 'user', { merge: `keys:${g.id}` })
            return
          }
        }
      }
      if (mod && k === 'd' && item && editing) { e.preventDefault(); A.copySel(); return }
      if (mod || e.altKey) return
      const step = e.shiftKey ? 90 : 15
      if (carry.current) {
        if (k === 'q') A.turnCarry(step)
        else if (k === 'r') A.turnCarry(-step)
        else if (k === 'g') A.endCarry(true)
        else if (k === 'escape') A.endCarry(false)
        return
      }
      if (dragActive()) {
        if (k === 'q') rotateDragged(step)
        else if (k === 'r' || k === 'e') rotateDragged(-step)
        else if (k === 'escape') cancelDrag()
        return
      }
      if (walking && editing && k === 'g') {
        const id = hover?.data.kind === 'item' && typeof hover.data.id === 'string' ? hover.data.id : null
        if (id) A.pickUp(id)
        return
      }
      if (editing && item) {
        if (k === 'r' || (!walking && k === 'e')) { A.turnSel(-step, true); return }
        if (k === 'q') { A.turnSel(step, true); return }
        if (k === 'delete' || k === 'backspace') { e.preventDefault(); A.removeSel(); return }
        if (!walking && e.key.startsWith('Arrow')) {
          e.preventDefault()
          const f = api.current?.forward() ?? [0, 1]
          const ax: P2 = Math.abs(f[0]) > Math.abs(f[1]) ? [Math.sign(f[0]), 0] : [0, Math.sign(f[1]) || 1]
          const right: P2 = [ax[1], -ax[0]]
          const dir = e.key === 'ArrowUp' ? ax : e.key === 'ArrowDown' ? mul(ax, -1) : e.key === 'ArrowRight' ? right : mul(right, -1)
          // the house build: 5 cm a press, 1 cm with Shift (spec 2.5.4); the product: 1 cm, 10 cm with Shift
          const dist = keyState.current.chrome ? (e.shiftKey ? 0.01 : 0.05) : e.shiftKey ? 0.1 : 0.01
          // (the house build's steps stay inside her room, as Flytta lite's do)
          if (keyState.current.chrome && keyState.current.inRoom) { A.keyNudge(item, mul(dir, dist)); return }
          const at = add(item.at, mul(dir, dist))
          edit(s => { s.items[item.id] = { ...(s.items[item.id] ?? {}), at: [Math.round(at[0] * 1000) / 1000, Math.round(at[1] * 1000) / 1000] } }, 'user', { merge: `keys:${item.id}` })
          return
        }
      }
      // the house build, a room in focus and nothing selected: ← and → turn the room 45°
      if (!walking && !item && keyState.current.inRoom && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); A.turn(e.key === 'ArrowLeft' ? 45 : -45); return }
      // and T looks at the room from straight above, or back again
      if (!walking && keyState.current.inRoom && k === 't') { A.topView(); return }
      // Esc closes the paint dock (Klar)
      if (k === 'escape' && keyState.current.paint) { A.closePaint(); return }
      // the house build has no modes: F, C and the garden's T do nothing there
      if (keyState.current.chrome && (k === 'f' || k === 'c' || k === 't')) return
      const has = (t: Tool) => keyState.current.tools.includes(t)
      if (k === 'm' && keyState.current.measure) A.setTool('measure')
      else if (k === 'f' && has('mobel')) A.setTool('mobel')
      else if (k === 't' && has('tradgard')) A.setTool('tradgard')
      else if (k === 'c' && has('farg')) A.setTool('farg')
      else if (k === 'escape' && !document.pointerLockElement) { A.setSel(null); setDraft(null); setPlacing(false) }
    }
    const up = (e: KeyboardEvent) => { if (e.key === 'Shift') free.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  const onPreview = useCallback((fn: ((s: VariantState) => void) | null) => {
    if (!fn) { setPreview(null); return }
    const st = structuredClone(activeVariant()?.state ?? emptyState())
    fn(st)
    setPreview(st)
  }, [])

  // where a new garden item goes: the ground in the middle of the view
  const gardenCentre = () => {
    const el = document.querySelector('.viewer .canvas canvas')?.getBoundingClientRect()
    return el ? api.current?.floorPoint(el.left + el.width / 2, el.top + el.height / 2, 0) ?? null : null
  }

  // ---------- Möblera åt mig ----------
  const [style, setStyle] = useState<StyleId>('skandinaviskt-ljust')
  const [suggestion, setSuggestion] = useState<{ scope: { kind: 'home' } | { kind: 'room'; roomId: string }; seed: number } | null>(null)
  const [said, setSaid] = useState('')
  // the room the suggestion is for: where the walker stands, else the room the panel follows
  const furnishRoomOf = (): { id: string; name: string; type: ERoom['type'] } | null => {
    const r = walking && room ? room : roomCtx ? b.floors[roomCtx.floorIdx]?.rooms.find(x => x.name === roomCtx.name) ?? null : null
    return r ? { id: r.id, name: r.name, type: r.type } : null
  }
  const runFurnish = (scope: { kind: 'home' } | { kind: 'room'; roomId: string }, seed: number, withStyle: StyleId = style) => {
    const v = activeVariant()
    const idea = v ? ideaFromVariant(frame, v, undefined, studioProject.model.rev, new Date().toISOString()) : null
    // furniture only: the floors, the walls and the kitchen she has stay as they are
    const plan = planFurnish({ project: houseProject, frame, idea, scope, style: withStyle, seed, surfaces: false, newId: () => newId('furn') })
    setSaid(plan.explanation)
    if (!plan.add.length) {
      const r = scope.kind === 'room' ? b.floors.flatMap(f => f.rooms).find(x => x.id === scope.roomId) : null
      const named = r && house ? roomInSentence(r.name) : ''
      setToast(named && !b.items.some(it => it.furniture && roomOfItem(b, it) === r!.name) ? `${named.charAt(0).toUpperCase() + named.slice(1)} är för ${roomAgree(r!.name, 'liten', 'litet')} för ett förslag. Lägg till en möbel i taget i stället.`
        : scope.kind === 'room' ? 'Här fick vi inte plats med något mer.' : 'Vi hittade inget rum att möblera.')
      return
    }
    // in an idea of its own ("Förslag: ..."), so "Som det ser ut i dag" and her own idea stay as
    // they are; one press on Ångra takes all of it back. The house build has no ideas to show: the
    // suggestion goes into the idea she is in, as one step that Ångra takes back
    if (house) { edit(s => applyFurnish(s, plan), 'auto_furnish'); furnished.current = activeVariant()?.state ?? null }
    else editInSuggestion(`Förslag: ${STYLES[withStyle]?.name ?? 'möbler'}`, s => applyFurnish(s, plan), 'auto_furnish')
    setSuggestion({ scope, seed })
    setSel(null)
    setShowFurniture(true)
    const where = scope.kind === 'room' ? b.floors.flatMap(f => f.rooms).find(r => r.id === scope.roomId)?.name : null
    // the picture shows what was furnished: the room, or the floor plan she is on
    if (!walking) {
      const fi = scope.kind === 'room' ? b.floors.findIndex(f => f.rooms.some(r => r.id === scope.roomId)) : -1
      // the house build stays where she is: in the room it furnished, or in the room she was in
      if (house && scope.kind === 'room' && fi >= 0 && where) { if (rf.focus?.floor !== fi || rf.focus.room !== where) rf.focusRoom(fi, where) }
      else if (house && rf.focus) { /* the whole house was furnished from a room: she stays in it */ }
      else if (scope.kind === 'room' && fi >= 0 && where) { setChip('rum'); setCut(fi); request({ kind: 'room', floor: fi, room: where }) }
      else goView(planViewId(cut === 'alla' ? b.entry : cut))
    }
    const n = plan.add.length
    // the house build, a room: the dock asks "Gillar du förslaget?" (no message over the picture)
    if (house && scope.kind === 'room') { setFurnishStrip(true); setToastState(null); return }
    // the house build, from Hela huset: every empty room has its suggestion
    if (house && scope.kind === 'home') {
      // the rooms that got nothing (too small, or no room left by the doors) are named, not hidden
      const got = new Set(plan.add.map(it => `${itemFloor(b, it)}|${roomOfItem(b, it)}`))
      const left = emptyLeft(new Set()).filter(x => !got.has(`${x.fi}|${x.r.name}`))
      setNoSuggestion(new Set(left.map(x => `${x.fi}|${x.r.name}`)))
      if (!rf.focus) {
        const names = left.map(x => roomInSentence(x.r.name))
        const list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} och ${names[names.length - 1]}`
        sayUndo(!names.length ? `Nu är alla tomma rum möblerade. ${tapWord} på ett rum för att ändra något.`
          : `Nu är de tomma rummen möblerade. I ${list} fick inget förslag plats.`)
        return
      }
    }
    sayUndo(`${n} ${n === 1 ? 'möbel' : 'möbler'} i ${(where && house ? roomInSentence(where) : where) ?? (plan.rooms === 1 ? '1 rum' : `${plan.rooms} rum`)}.`)
  }
  const furnish = (which: 'room' | 'home', roomId?: string) => {
    const r = which === 'room' ? (roomId ? { id: roomId } : furnishRoomOf()) : null
    runFurnish(r ? { kind: 'room', roomId: r.id } : { kind: 'home' }, 0)
  }
  if (testMode) testApi.current = {
    screenOf: (p, h) => api.current?.toScreen(p, h) ?? null,
    furnish: k => { const [fi, ...n] = k.split('|'); const r = b.floors[Number(fi)]?.rooms.find(x => x.name === n.join('|')); if (r) furnish('room', r.id) },
    items: () => b.items.filter(it => it.furniture).map(it => ({ id: it.id, catalogId: it.catalogId, type: it.type, name: it.name, at: [it.at[0], it.at[1]] as [number, number], rot: Number(it.rotation_deg) || 0, size: [it.size[0], it.size[1]] as [number, number], floor: itemFloor(b, it), room: roomOfItem(b, it), elevation: Number(it.elevation) || 0, height: it.height })),
    overlap: id => { const it = b.items.find(x => x.id === id); return it ? overlapWhat(b, it, { at: it.at, rot: Number(it.rotation_deg) || 0 }, passable) : null },
    selectedAt: () => selectedAt.current,
    undoSteps: () => variantsSnapshot().past.length,
    materials: () => ({ ...(b.materials as Record<string, string>) }),
    // what a tap there would meet, by the tap's own rules (houseTap), not a ray of its own
    hitAt: (x, y) => {
      const xs = api.current?.intersect?.(x, y)
      if (!xs) return null
      const t = houseTap(xs)
      if (t.stair) return { kind: 'stair', id: undefined, y: t.stair.hit.point.y }
      const i = t.seen[0]
      if (!i) return null
      const d = resolveHit(b, { data: pick(i.object)!, point: i.point, distance: i.distance, normal: i.face ? i.face.normal.clone().transformDirection(i.object.matrixWorld) : undefined })
      return { kind: String(d.kind), id: typeof d.id === 'string' ? d.id : undefined, y: i.point.y }
    },
    roomWalls: () => {
      const f = rf.focus, poly = f ? roomPoly(b, f.floor, f.room) : null, fl = f ? b.floors[f.floor] : undefined
      if (!f || !poly || !fl) return []
      const cut = rf.cutaway?.cut
      return borderWalls(fl, poly).map(w => ({ id: w.wall.id, mid: w.mid, nIn: w.nIn, level: fl.level, height: fl.ceilingHeight, cut: !!cut?.has(w.wall.id) }))
    },
    doors: () => Object.fromEntries(b.floors.flatMap(f => f.openings.filter(o => o.kind !== 'fönster' && o.kind !== 'öppning').map(o => [o.id, { open: isOpen(o, f.walls.find(w => w.id === o.wallId)), ...(autoDoors[o.id] ?? {}) }]))),
    walker: () => (walking && walk ? { p: [walk.p[0], walk.p[1]], eye: api.current ? (window.__studio?.camera().position[1] ?? 0) : 0, level: b.floors[walk.floorIdx]?.level ?? 0, heading: walk.heading, floor: walk.floorIdx, room: room?.name ?? null } : null),
    garden: () => b.garden.map(g => ({ id: g.id, type: String(g.type), at: [g.at[0], g.at[1]] as [number, number], size: [g.size[0], g.size[1]] as [number, number], rot: Number(g.rotation_deg) || 0 })),
    glide: () => { const g = glideNow.current; return g ? { from: [g.from[0], g.from[1]], to: [g.to[0], g.to[1]], tap: g.tap, t0: g.t0, t1: g.t1 } : null },
  }
  // the house build: the next suggestion replaces the last one when nothing was changed since
  const nextSuggestion = () => {
    if (!suggestion) return
    if (house && furnished.current && activeVariant()?.state === furnished.current && storeCanUndo()) { quietUndo.current = true; undo() }
    runFurnish(suggestion.scope, suggestion.seed + 1)
  }
  /** The house build, in a room: a suggestion for the room she is in. */
  const furnishFocus = () => {
    const f = rf.focus
    const r = f ? b.floors[f.floor]?.rooms.find(x => x.name === f.room) : undefined
    if (r) runFurnish({ kind: 'room', roomId: r.id }, 0)
  }
  const styleOnly = () => {
    const m = styleMaterials({ project: houseProject, frame, style })
    editInSuggestion('Förslag: färger och golv', s => { Object.assign(s.materials, m) }, 'style')
    sayUndo('Väggfärger och golv är bytta i ett eget förslag. Möblerna står kvar.')
  }
  // a home with no furniture at all is offered a furnished example, once
  const offerKey = `planvy:studio:mobleraerbjudande:${studioProject.meta.id}`
  const [offer, setOffer] = useState(() => { try { return localStorage.getItem(offerKey) !== '1' } catch { return true } })
  const closeOffer = () => { setOffer(false); try { localStorage.setItem(offerKey, '1') } catch { /* asked again next visit */ } }
  const unfurnished = !b.items.some(i => i.furniture) && !vs.variants.some(v => v.state.addedItems.length > 0)
  const showOffer = can.autoFurnish && offer && unfurnished && !walking && !comparing && !guide
  // the gift build asks in the Möblera panel, never over the house; the product keeps its card
  const offerInPanel = house
  const hasExamples = b.items.some(isExample)

  // ---------- a picture ----------
  // "Skicka en bild": the view with the home's name in the corner, to the share sheet where there
  // is one (an iPad, a phone), else saved as a file
  const homeName = studioProject.meta.name
  const onShot = useCallback((blob: Blob | null) => {
    setShot(0)
    if (!blob) { say('Bilden gick inte att spara.'); return }
    const now = new Date()
    const filename = `${env.house}-${localDate(now)}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}.png`
    void stampName(blob, homeName).then(png => {
      const file = typeof File === 'function' ? new File([png], filename, { type: 'image/png' }) : null
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
      const save = () => { void saveFile(png, filename); say('Bilden är sparad.') }
      if (!file || !nav.share || !nav.canShare?.({ files: [file] })) { save(); return }
      const send = () => nav.share!({ files: [file], title: homeName }).then(() => say('Bilden är skickad.'), (e: unknown) => {
        // the sheet needs a fresh tap when the picture took a while: offer one; a cancel says nothing
        if ((e as { name?: string })?.name === 'NotAllowedError') say('Bilden är klar.', { label: 'Skicka till familjen', run: () => { void send() } })
        else if ((e as { name?: string })?.name !== 'AbortError') save()
      })
      void send()
    })
  }, [homeName, say])

  // ---------- what is under the mouse, and the hint line ----------
  // the mouse's shape over the picture (house.module.css): a move cross over the chosen piece, a
  // pointing hand over another piece, a door or something in the garden, else the hand that drags the view
  useEffect(() => {
    const el = chromeRoot.current
    if (!el) return
    const d = overHit?.data
    const chosen = !!d && !!sel && (d.kind === 'item' || d.kind === 'garden') && d.kind === sel.kind && d.id === sel.id
    const pressable = !!d && (d.kind === 'item' || d.kind === 'garden' || d.kind === 'opening')
    if (chosen) el.dataset.cursor = 'move'
    else if (pressable) el.dataset.cursor = 'pointer'
    else delete el.dataset.cursor
  }, [overHit, sel])
  const hoverGlow = useCallback((d: Record<string, unknown>) => (tool === 'tradgard' ? d.kind === 'garden' : (tool === 'mobel' || tool === 'farg') && d.kind === 'item'), [tool])
  const overText = (() => {
    const d = overHit?.data
    if (!d) return ''
    if (d.kind === 'floor' && overHit) {
      // an open plan has one floor for several rooms: the room is the one the pointer is in
      const fi = Math.max(0, typeof d.floor === 'string' ? b.floors.findIndex(f => f.name === d.floor) : floorAt(b, overHit.point.y - 0.05))
      const r = (typeof d.room === 'string' ? b.floors[fi]?.rooms.find(x => x.name === d.room) : null) ?? roomAt(b, [overHit.point.x, -overHit.point.z], fi)
      if (r) return `${house ? roomDisplayName(r.name) : r.name}${r.area != null ? `, ${m2(r.area)} m²` : ''}${r.dims ? `, ${r.dims}` : ''}`
    }
    if (d.kind === 'item') { const it = b.items.find(x => x.id === d.id); if (it) return `${it.name}, ${Math.round(it.size[0] * 100)} × ${Math.round(it.size[1] * 100)} cm` }
    if (d.kind === 'garden') { const g = b.garden.find(x => x.id === String(d.id).split('#')[0]); if (g) return g.name }
    return ''
  })()
  const toolHint = (() => {
    if (comparing) return house ? `Du ser huset som det ser ut i dag. ${tapWord} på ${shortName(active?.name ?? 'Min idé')} för att se din idé igen.` : 'Du ser bostaden utan dina ändringar. Tryck Efter för att se din idé igen.'
    if (placing) return `${tapWord} där ${selName.toLowerCase() || 'den'} ska stå.`
    if (tool === 'measure') return touch ? 'Mät: tryck på två punkter.' : 'Mät: klicka på två punkter.'
    if (tool === 'mobel') {
      if (cut === 'alla') return 'Välj en av vyerna som börjar med Inne ovanför bilden för att se in i rummen.'
      return sel?.kind === 'item' ? 'Dra möbeln dit du vill, eller använd knapparna vid den.' : touch ? 'Tryck på en möbel för att välja den, eller lägg till en ny från listan.' : 'Dra en möbel för att flytta den, eller lägg till en ny från listan.'
    }
    if (tool === 'tradgard') return sel?.kind === 'garden' ? 'Dra den dit du vill, eller använd knapparna vid den.' : 'Tryck på något på tomten för att flytta det, eller lägg till nytt från listan.'
    if (tool === 'farg') return sel ? '' : 'Tryck på en vägg, ett golv, taket, fasaden, en möbel eller ytterdörren för att byta färg.'
    // Titta: the tip goes once she has turned the view herself
    if (turned) return ''
    return touch ? 'Dra för att snurra, nyp för att zooma. Tryck på en möbel eller en vägg för att ändra den.' : house ? 'Dra för att snurra, rulla för att zooma. Klicka på en möbel eller en vägg för att ändra den.' : 'Dra för att snurra, rulla för att zooma. Klicka på en möbel eller en vägg för att ändra den, dubbelklicka för att flyga dit.'
  })()
  const hint = placing || comparing ? toolHint : overText || toolHint

  // ---------- describing what the walker looks at ----------
  const selWall = sel?.kind === 'wall' ? b.floors.flatMap((f, i) => f.walls.filter(w => w.id === sel.id).map(w => ({ w, i }))).at(0) : undefined
  const selOpen = sel?.kind === 'opening' ? b.floors.flatMap((f, i) => f.openings.filter(o => o.id === sel.id).map(o => ({ o, i }))).at(0) : undefined
  const hoverWall = hover?.data.kind === 'wall' ? b.floors.flatMap((f, i) => f.walls.filter(w => w.id === hover.data.id).map(w => ({ w, i }))).at(0) : undefined
  const hoverOpen = hover?.data.kind === 'opening' ? b.floors.flatMap((f, i) => f.openings.filter(o => o.id === hover.data.id).map(o => ({ o, i }))).at(0) : undefined
  const hoverItem = hover?.data.kind === 'item' ? b.items.find(i => i.id === hover.data.id) : undefined
  // the measuring lines of the wall or door she looks at while walking. In the gift build they
  // only come with Mät, small and in metres: walking round is about the picture
  const wallMeasures = walking && (features.house ? tool === 'measure' : showDims)
  // the words come from places.ts; the key hints depend on the tool and the device
  const describe = (h: Hit | null) => {
    const text = describeHover(h, b, house ? { dims: showDims, nameOf: roomInSentence } : { dims: showDims })
    if (!text) return ''
    if (hoverOpen && hoverOpen.o.kind !== 'fönster' && !touch) return `${text} (E öppnar och stänger)`
    if (hoverItem && tool === 'mobel' && hoverItem.furniture && !touch) return `${text} (G flyttar)`
    return text
  }
  const walkHint = touch
    ? carryId ? 'Du bär en möbel: den följer siktet. Knapparna nere vrider den och ställer ner den.'
      : tool === 'measure' ? 'Mät: tryck på två punkter.'
        : tool === 'mobel' ? 'Möblera: sikta på en möbel och tryck på Flytta för att bära den. Tryck på en möbel för att välja den.'
          : tool === 'farg' ? 'Färger: tryck på en vägg, ett golv eller en möbel.'
            : 'Dra med fingret för att se dig om, knapparna nere går. Tryck på en dörr för att öppna eller stänga den.'
    : carryId ? 'Du bär en möbel: den följer siktet. Q och R vrider (Shift 90°), klick eller G ställer ner, Esc ångrar.'
      : tool === 'measure' ? 'Mät: klicka på två punkter.'
        : tool === 'mobel' ? 'Möblera: sikta på en möbel och tryck G för att bära den. Klicka för att välja.'
          : tool === 'farg' ? 'Färger: klicka på en vägg, ett golv eller en möbel.'
            : lockMouse ? 'Klicka i bilden för att styra med musen (Esc släpper). W A S D går, Shift springer, E öppnar dörrar.'
              : 'Dra i bilden för att se dig om. Pilarna eller W A S D går, E öppnar dörrar.'

  // the walk's tip line says its piece and fades after five seconds
  useEffect(() => {
    if (!walking) return
    setWalkTip(true)
    const t = setTimeout(() => setWalkTip(false), 5000)
    return () => clearTimeout(t)
  }, [walking, tool, lockMouse])

  // ---------- the buttons next to the selected thing ----------
  // while something is dragged its own guides say what matters
  const dragging = useGuideActive()
  // a touch screen docks the bar of the selected thing along the picture's edge; so does the house
  // build on a laptop, where a bar floating at the piece would run under the plan and the pod
  const docked = touch || chrome
  const anchor = useMemo<[number, number, number] | null>(() => {
    if (!sel || comparing || dragging || tool === 'measure') return null
    // Titta: only a wall or a floor offers something ("Ändra färg")
    if (tool === 'none' && sel.kind !== 'wall' && sel.kind !== 'floor') return null
    if (selItem) {
      const level = b.floors[itemFloor(b, selItem)]?.level ?? 0
      return [selItem.at[0], level + (Number(selItem.elevation) || 0) + selItem.height + 0.1, -selItem.at[1]]
    }
    if (selGarden) {
      const at = selGarden.points?.length ? centroidOf(selGarden.points) : selGarden.at
      return [at[0], standHeight(b, selGarden, b.garden) + selGarden.height + 0.1, -at[1]]
    }
    if (selWall) {
      const w = selWall.w, mid = mul(add(w.a, w.b), 0.5)
      return sel.point && tool !== 'mobel' ? sel.point : [mid[0], b.floors[selWall.i].level + Math.min(2.4, b.floors[selWall.i].ceilingHeight), -mid[1]]
    }
    if (selOpen) return [selOpen.o.at[0], b.floors[selOpen.i].level + selOpen.o.head + 0.15, -selOpen.o.at[1]]
    return sel.point ?? null
  }, [sel, selItem, selGarden, selWall, selOpen, comparing, dragging, tool, b])
  // the swap strip docked on a tablet takes half the picture: when it covers the piece being
  // swapped, the view slides (without turning) so the piece sits in the middle of the part left free
  useEffect(() => {
    if (!swapOpen || !docked || walking || !selItem || (house && rf.orbit)) return
    const it = selItem
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(check) })
    function check() {
      const bar = anchorEl.current?.getBoundingClientRect()
      const canvas = document.querySelector('.viewer .canvas canvas')?.getBoundingClientRect()
      if (!bar || !canvas || canvas.height < 10) return
      const level = b.floors[itemFloor(b, it)]?.level ?? 0
      const h = level + (Number(it.elevation) || 0) + it.height / 2
      const p = api.current?.toScreen(it.at, h)
      const r = Math.max(it.size[0], it.size[1]) * 40
      if (p && !(p[1] + r > bar.top && p[1] - r < bar.bottom && p[0] + r > bar.left && p[0] - r < bar.right)) return
      // the free band above or below the bar, whichever is taller
      const above = bar.top - canvas.top, below = canvas.bottom - bar.bottom
      const mid = above > below ? canvas.top + above / 2 : bar.bottom + below / 2
      request({ kind: 'pan', at: [it.at[0], h, -it.at[1]], x: 0.5, y: (mid - canvas.top) / canvas.height })
    }
    return () => cancelAnimationFrame(raf)
  }, [swapOpen, docked, walking, selItem?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const focusSel = () => {
    if (!anchor || (house && rf.orbit)) return
    const r = selItem ? Math.max(selItem.size[0], selItem.size[1], selItem.height) : selGarden ? Math.max(selGarden.size[0], selGarden.size[1], 1.5) : selWall ? Math.min(4, wallLength(selWall.w)) : 2
    request({ kind: 'focus', at: [anchor[0], anchor[1] - (selItem ? selItem.height / 2 : 0.5), anchor[2]], radius: Math.max(1, r) })
  }
  // the colours of the region the house stands in (umbrian ones in the south)
  const pal = useMemo(() => palettesFor(b.site?.region), [b.site?.region])
  const swaps = useMemo(() => (selItem?.furniture ? swapCandidates(selItem) : []), [selItem])
  /** "Fler färger": the panel beside (or under) the picture. */
  const moreColours = () => { aside.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); aside.current?.scrollTo({ top: 0, behavior: 'smooth' }) }
  const contextBar = (() => {
    if (!anchor || !sel) return null
    // the house build, a room in focus: a piece's actions are in its own dock (SelectionDock)
    if (chrome && selItem && rf.place === 'rum' && !walking) return null
    if (chrome && selGarden && onTerrace && !walking) return null
    const wallOutside = !!selWall && selWall.w.kind === 'yttervägg' && !sel.paint?.length
    const front = !!selOpen && b.entrance?.id === selOpen.o.id
    const box = selGarden ? gardenDefault(selGarden.type).shape === 'box' : !!selItem
    const look = selItem ? FIXTURE_DEFAULTS[selItem.type as FixtureType]?.look ?? [] : []
    // the colours that fit what is selected: in Färger at once, otherwise behind the item's Färg button
    let row: { c: string; label: string }[] | null = null
    let pickColour: ((c: string) => void) | null = null
    let current: string | undefined
    const keys = selWall && !wallOutside ? (sel.paint?.length ? sel.paint.map(r => `wall:${b.floors[selWall.i].name}:${r}`) : [`wall:${b.floors[selWall.i].name}`]) : []
    const painting = tool === 'farg'
    if (selItem && (look.includes('fabric') || look.includes('paint'))) {
      row = look.includes('fabric') ? FABRICS : PAINTS
      current = selItem.color
      pickColour = c => edit(s => { s.items[selItem.id] = { ...(s.items[selItem.id] ?? {}), color: c } })
    } else if (painting && selWall && wallOutside) {
      row = pal.facade; current = b.materials.facade; pickColour = c => edit(s => { s.materials.facade = c })
    } else if (painting && selWall) {
      row = pal.walls; current = b.materials[keys[0]]; pickColour = c => edit(s => { for (const k of keys) s.materials[k] = c })
    } else if (painting && sel.kind === 'roof') {
      row = pal.house; current = b.materials.roof; pickColour = c => edit(s => { s.materials.roof = c })
    } else if (painting && selOpen && !front) {
      // every window and door has the same colour: asked once before all of them change
      row = pal.house; current = b.materials.frames
      pickColour = c => { if (framesAsked) edit(s => { s.materials.frames = c }); else setFramesPending(c) }
    }
    // a floor: just the room tapped, or every room of the floor (the wet rooms keep their tiles)
    const floorIdx = sel.kind === 'floor' && sel.floor ? b.floors.findIndex(f => f.name === sel.floor) : -1
    const floorRooms = floorIdx >= 0 ? b.floors[floorIdx].rooms.filter(r => !r.outdoor && r.type !== 'bathroom' && r.type !== 'wc') : []
    const wholeFloor = floorIdx >= 0 && (floorScope === 'plan' || !sel.room)
    const floorKeys = floorIdx < 0 ? [] : wholeFloor ? [`floor:${sel.floor}`, ...floorRooms.map(r => `floor:${sel.floor}:${r.name}`)] : [`floor:${sel.floor}:${sel.room}`]
    const floorNow = floorKeys.length ? b.materials[floorKeys[floorKeys.length > 1 ? 1 : 0]] ?? b.materials[floorKeys[0]] : undefined
    const inline = painting
    const movable = (!!selItem || !!selGarden) && !painting && tool !== 'none'
    const size = selItem ? `, ${metres(selItem.size[0])} × ${metres(selItem.size[1])} m` : ''
    // the house build names its rooms its own way (roomNames), the product by the data
    const selRoomName = !sel.room ? '' : !house ? sel.room : sel.paint?.length ? roomsPhrase(sel.paint, roomInSentence) : roomInSentence(sel.room)
    const title = selItem ? `${selItem.name}${size}` : selGarden?.name ?? (front ? 'Ytterdörren' : selOpen ? (selOpen.o.kind === 'fönster' ? 'Fönster' : 'Dörr') : selWall ? (wallOutside ? 'Fasaden' : sel.room ? `Vägg i ${selRoomName}` : 'Vägg') : sel.kind === 'roof' ? 'Taket' : floorIdx >= 0 ? `Golv${sel.room ? ` i ${selRoomName}` : ''}` : sel.kind === 'balcony' ? 'Balkongen' : '')
    const close = () => { setSel(null); setPlacing(false) }
    const word = (icon: IconName, text: string) => <><Icon name={icon} /><span>{text}</span></>
    return (
      <div className={`ctxbar${docked ? ' docked' : ''}${swapOpen && selItem ? ' swapping' : ''}`} ref={anchorEl} role="toolbar" aria-label={`Val för ${title || 'det valda'}`}>
        <div className="ctxrow">
          {title && <strong className="ctxname" title={title}>{title}</strong>}
          {tool === 'none' && <button id="ctx-paint" className="primary" onClick={() => switchQuietly('farg')}>{word('farg', 'Ändra färg')}</button>}
          {movable && selItem && swaps.length > 1 && <button id="ctx-swap" className={swapOpen ? 'on' : ''} onClick={() => setSwapOpen(o => !o)} title="Byt mot en annan av samma sort">{word('mobel', 'Byt ut')}</button>}
          {box && movable && <button id="ctx-turn" onClick={() => turnSel(-QUARTER)} title="Vrid ett kvarts varv (R vrider lite i taget)">{word('vridH', 'Vrid')}</button>}
          {movable && !walking && <button id="ctx-move" className={placing ? 'on' : ''} onClick={() => setPlacing(p => !p)} title="Tryck sedan där den ska stå, eller dra den">{word('flytta', 'Flytta')}</button>}
          {movable && walking && selItem?.furniture && <button id="ctx-move" onClick={() => pickUp(selItem.id)} title="Bär den dit du vill">{word('flytta', 'Flytta')}</button>}
          {row && !inline && <button className={colours ? 'on' : ''} onClick={() => setColours(c => !c)} title="Byt färg">{word('farg', 'Färg')}</button>}
          {movable && <button id="ctx-copy" onClick={copySel} title={touch ? 'Kopiera' : 'Kopiera (Ctrl+D)'}>{word('kopia', 'Kopiera')}</button>}
          {removable && <button id="ctx-remove" className="danger" onClick={removeSel} title={touch ? 'Ta bort' : 'Ta bort (Delete)'}>{word('bort', 'Ta bort')}</button>}
          {!docked && <button onClick={focusSel} title="Flyg dit och titta närmare" aria-label="Titta närmare"><Icon name="fokus" /></button>}
          <button id="ctx-done" className="ghost" onClick={close} title={touch ? 'Klar' : 'Klar (Esc)'}>{word('klar', 'Klar')}</button>
        </div>
        {swapOpen && selItem && <div className="ctxrow swaprow"><SwapStrip item={selItem} onPick={swapSel} onClose={() => setSwapOpen(false)} /></div>}
        {floorIdx >= 0 && painting && sel.room && (
          <div className="ctxrow chips scope" role="group" aria-label="Vilket golv">
            <button id="scope-room" className={`chip${!wholeFloor ? ' on' : ''}`} aria-pressed={!wholeFloor} onClick={() => setFloorScope('rum')}>Bara {house ? roomInSentence(sel.room) : sel.room}</button>
            <button id="scope-floor" className={`chip${wholeFloor ? ' on' : ''}`} aria-pressed={wholeFloor} onClick={() => setFloorScope('plan')}>Hela våningen</button>
          </div>
        )}
        {framesPending && (
          <div className="ctxrow ask" role="alertdialog" aria-label="Alla fönster och dörrar">
            <span>Det här ändrar alla fönster och dörrar. Fortsätt?</span>
            <button id="frames-yes" className="primary" onClick={() => { framesAsked = true; const c = framesPending; setFramesPending(null); edit(s => { s.materials.frames = c }) }}>Ja, ändra</button>
            <button id="frames-no" onClick={() => setFramesPending(null)}>Avbryt</button>
          </div>
        )}
        {row && pickColour && !framesPending && (inline ? (
          <div className="ctxrow strip" role="group" aria-label="Färger">
            {row.map(p => <button key={p.c} className={`chip swatchchip${current?.toLowerCase() === p.c.toLowerCase() ? ' on' : ''}`} onClick={() => pickColour!(p.c)}><span className="swatch inline" style={{ background: p.c }} />{p.label}</button>)}
            {withPanel && <button className="chip more" onClick={moreColours}>Fler färger</button>}
          </div>
        ) : colours && (
          <div className="ctxrow swatches">
            {row.map(p => <button key={p.c} className={`swatch${current?.toLowerCase() === p.c.toLowerCase() ? ' on' : ''}`} style={{ background: p.c }} title={p.label} aria-label={p.label} onClick={() => pickColour!(p.c)} />)}
          </div>
        ))}
        {painting && floorIdx >= 0 && (
          <div className="ctxrow strip chips" role="group" aria-label="Golv">
            {pal.floors.map(f => <button key={f.v} className={`chip swatchchip${floorNow === f.v ? ' on' : ''}`} onClick={() => edit(s => { for (const k of floorKeys) setFloorSurface(s, k, f.v) })}><span className="swatch inline" style={{ background: pal.floorSwatch[f.v] ?? '#d9d4ca' }} />{f.label}</button>)}
            {withPanel && <button className="chip more" onClick={moreColours}>Fler val</button>}
          </div>
        )}
        {front && painting && <div className="ctxrow"><EntranceChoice b={b} run={fn => { edit(fn) }} /></div>}
      </div>
    )
  })()

  // ---------- the house build: the selected piece's dock ----------
  /** How far one tap on Vrid turns a piece: a quarter, or an eighth for what is round or stands free (a chair, a lamp, a plant, a rug). */
  const turnStep = (it: FixtureItem) => {
    const row = entryOf(it)
    if (!row) return QUARTER
    const free = new Set(['stol', 'karmstol', 'barstol', 'barstol-hog', 'pall', 'kontorsstol', 'fatolj', 'oronlappsfatolj', 'puff', 'fotpall', 'barnstol'])
    return free.has(row.id) || groupOf(row) === 'lampor' || row.category === 'vaxter' || row.placement === 'rug' ? 45 : QUARTER
  }
  /**
   * One step of "Vrid", "Vrid lite" or "Flytta lite" of the selected piece, from where it stands in
   * the idea now (a second tap can come before the picture has caught up with the first); a run of
   * taps close together is one undo step. It never goes through the walls of her room.
   */
  const stepPose = (it: FixtureItem, next: (p: Pose) => Pose, merge: string, mergeMs = 3000): Pose | null => {
    const inside = focusPoly && fitsIn(focusPoly, it.size, it.at, Number(it.rotation_deg) || 0) ? focusPoly : null
    let done: Pose | null = null
    // taps up to three seconds apart (from when the picture showed the last one) are one step
    edit(s => {
      const e = s.items[it.id] ?? {}
      const cur: Pose = { at: (e.at as P2 | undefined) ?? it.at, rot: Number(e.rotation_deg ?? it.rotation_deg) || 0 }
      const p = next(cur)
      const q = inside ? pushInside(inside, it.size, p.at, p.rot) ?? cur.at : p.at
      done = { at: [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000], rot: normDeg(p.rot) }
      s.items[it.id] = { ...e, at: done.at, rotation_deg: done.rot }
    }, 'user', { merge: `${merge}:${it.id}`, mergeMs })
    return done
  }
  /** The arrow keys (5 cm, 1 cm with Shift): the same steps as Flytta lite, never through her room's walls. */
  keyNudgeRef.current = (it: FixtureItem, d: P2) => { stepPose(it, cur => ({ at: add(cur.at, d), rot: cur.rot }), 'keys', MERGE_KEYS_MS) }
  /** Vrid: a quarter (or an eighth), back to the wall it stood against, and never through the wall. */
  const houseTurn = () => {
    const it = selItem
    if (!it) return
    const step = turnStep(it)
    const done = stepPose(it, cur => {
      const pose = { at: cur.at, rot: normDeg(cur.rot - step) }
      const moved = { ...it, at: cur.at, rotation_deg: cur.rot }
      if (snapPose(b, moved, cur).wallId) { const sn = snapPose(b, moved, pose, undefined, true); if (sn.wallId) return sn.pose }
      return pose
    }, 'turn')
    // turned into something (the sofa onto the coffee table): told as a drop there is
    const what = done ? overlapWhat(b, it, done, passable) : null
    if (what) onHouseCollide(it.id, what)
  }
  /** Flytta lite: 10 cm toward the side of the screen she pressed, along the floor. */
  const nudge = (d: NudgeDir) => {
    const it = selItem
    if (!it) return
    const f = api.current?.forward() ?? [0, 1]
    const L = Math.hypot(f[0], f[1]) || 1
    const fw: P2 = [f[0] / L, f[1] / L], right: P2 = [fw[1], -fw[0]]
    const v = d === 'right' ? right : d === 'left' ? mul(right, -1) : d === 'far' ? fw : mul(fw, -1)
    stepPose(it, cur => ({ at: add(cur.at, mul(v, 0.1)), rot: cur.rot }), 'nudge')
  }
  /** "Flytta den till en ledig plats": the nearest place in the room where it stands in nothing. */
  const moveFree = (id: string) => {
    const it = b.items.find(x => x.id === id)
    if (!it) return
    const poly = limitOf(itemFloor(b, it), roomOfItem(b, it))
    const pose = freeSpot(it, poly)
    if (pose) { edit(s => { s.items[id] = { ...(s.items[id] ?? {}), at: [Math.round(pose.at[0] * 1000) / 1000, Math.round(pose.at[1] * 1000) / 1000], rotation_deg: pose.rot } }); setSel({ kind: 'item', id, floor: it.floor }); return }
    say(`Det finns ingen ledig plats för ${pieceDefinite(it.name) ?? itWord(it.name)} här. Prova att flytta något annat.`)
  }
  /** A drop where the piece stands in something: she is told, with the way to a free place and Ångra. */
  const onHouseCollide = (id: string, what: string) => {
    const it = b.items.find(x => x.id === id)
    const name = it?.name ?? ''
    sayUndo(`${name ? friendlyName(name) : 'Den'} står i vägen för ${inTheWay(what)}.`, { more: { label: `Flytta ${itWord(name)} till en ledig plats`, run: () => moveFree(id), id: 'move-free' } })
  }
  const sizeWords = (it: Pick<FixtureItem, 'size' | 'shape'>) => {
    const m = (v: number) => v.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return it.shape === 'rund' && Math.abs(it.size[0] - it.size[1]) < 0.01 ? `${m(it.size[0])} m i diameter` : `${m(it.size[0])} m bred, ${m(it.size[1])} m djup`
  }
  // the footprints round the selected piece (in its room, on its floor), for where its move disc lies
  const discOthers = useMemo(() => {
    if (!chrome || !selItem) return undefined
    const fi = itemFloor(b, selItem), room = roomOfItem(b, selItem)
    return b.items.filter(o => o.id !== selItem.id && itemFloor(b, o) === fi && roomOfItem(b, o) === room && entryOf(o)?.placement !== 'rug' && (Number(o.elevation) || 0) < 1.2)
      .map(o => footprint(o, { at: o.at, rot: Number(o.rotation_deg) || 0 }))
  }, [chrome, selItem, b])
  // what the selected piece stands in where it was put (the outline stays amber, the hint says it)
  const overlapNow = useMemo(() => (chrome && selItem && rf.place === 'rum' && !walking ? overlapWhat(b, selItem, { at: selItem.at, rot: Number(selItem.rotation_deg) || 0 }, passable) : null), [chrome, selItem, rf.place, walking, b, passable])
  // her own furniture steps (own/useHouseFurniture): a piece from the net or of her own measures, its
  // measures later, "Som på bilderna" and "Tomt hus" for the house and for a room, and a copy to keep
  const hf = useHouseFurniture({
    on: chrome && can.furnish && !walking && !comparing, b, base, listing: baseIdea?.state ?? null, listingB: todayB, state: active?.state ?? null,
    focus: rf.focus && !onTerrace ? rf.focus : null, selectedId: selItem?.id ?? null, project: houseProject, frame, design,
    placeInSight, freeSpot, limitOf, say, sayUndo, select: it => setSel(it ? { kind: 'item', id: it.id, floor: it.floor } : null),
    pulse: id => { setPulseId(id); setTimeout(() => setPulseId(x => (x === id ? null : x)), 1600) },
    closeSheet: () => setSheet(null), afterSheet, onCover: setCover, roomWord: roomInSentence, roomAgree, friendly: friendlyName,
    touch, changed: !!savedAt, quiet: !sheet && !tip && !welcome && !rf.flying, tips: tipsOn,
  })
  // the house host's word on why she starts from the pictures' furnishing, said once
  const startSaid = useRef(false)
  useEffect(() => {
    const n = notices?.find(x => x.id === 'start')
    if (!chrome || !n || startSaid.current || welcome) return
    startSaid.current = true
    say(n.message, undefined, 9000)
  }, [chrome, notices, welcome, say])
  const selDock = (() => {
    const it = selItem
    if (chrome && !it && selGarden && onTerrace && !walking && !comparing) return gardenDock(selGarden)
    if (!chrome || !it || rf.place !== 'rum' || walking || comparing) return null
    const def = pieceDefinite(it.name)
    const look = FIXTURE_DEFAULTS[it.type as FixtureType]?.look ?? []
    const colours: ColourSet[] = []
    if (look.includes('fabric')) colours.push({ id: 'fabric', label: 'Tyg', options: FABRICS.map(x => ({ v: x.c, label: x.label, swatch: x.c })), value: it.color })
    else if (look.includes('paint')) colours.push({ id: 'paint', label: 'Färg', options: PAINTS.map(x => ({ v: x.c, label: x.label, swatch: x.c })), value: it.color })
    if (look.includes('wood')) colours.push({ id: 'wood', label: 'Trä', options: WOOD_FINISHES.map(x => ({ v: x.v, label: x.label, swatch: x.swatch })), value: it.finish ?? 'ek' })
    const room = roomOfItem(b, it)
    const alike = b.items.filter(x => x.id !== it.id && x.furniture && (x.catalogId ?? x.type) === (it.catalogId ?? it.type) && itemFloor(b, x) === itemFloor(b, it) && roomOfItem(b, x) === room)
    const PLURAL: Record<string, string> = { stol: 'stolar', karmstol: 'karmstolar', barstol: 'barstolar', pall: 'pallar', 'fåtölj': 'fåtöljer', kontorsstol: 'kontorsstolar', nattduksbord: 'nattduksbord' }
    const word = it.name.trim().split(/\s+/)[0].toLowerCase()
    const touchNow = touch
    const pron = itWord(it.name), Pron = pron === 'det' ? 'Det' : 'Den'
    // one hint at a time: what the finger is doing now first, then the open row's own, the wall,
    // what it stands in, and the first selections' "Dra fåtöljen ..." (unless the tip says it)
    const hint = dragging && dragFit && !dragFit.free ? `${Pron} står i vägen för ${inTheWay(dragFit.what ?? 'något')}. Du kan ställa ${pron} så ändå.`
      : selRow === 'nudge' ? `${tapWord} på pilarna för att flytta lite åt gången.`
        : selRow === 'turn' ? `${tapWord} för att vrida lite åt gången.`
          : pushHint ? `Vill du ha ${pron} i ett annat rum? ${tapWord} på Mer och Flytta till ett annat rum.`
            : overlapNow ? `${Pron} står i vägen för ${inTheWay(overlapNow)}. Du kan ställa ${pron} så ändå.`
              : tip?.id === 'val' ? ''
                : hintOn ? (touchNow ? `Dra ${def ?? pron} dit du vill ha ${pron}.` : `Dra ${def ?? pron} med musen dit du vill ha ${pron}.`) : ''
    const setLook = (fn: (e: Partial<FixtureItem>) => void) => edit(s => { const e = { ...(s.items[it.id] ?? {}) }; fn(e); s.items[it.id] = e })
    return (
      <SelectionDock title={friendlyName(it.name)} it={def ?? pron} size={sizeWords(it)} hint={hint} portrait={vp.h > vp.w} row={selRow} setRow={setSelRow}
        more={pieceMore} setMore={setPieceMore} onHeight={setDockH}
        onDone={() => setSel(null)} onTurn={houseTurn} onRemove={removeSel}
        swap={it.furniture && swaps.length > 1 ? <SwapStrip item={it} onPick={swapSel} onClose={() => setSelRow('main')} bare hereLabel="Den här" nameText={houseLabel} sizeText={e => sizeWords({ size: [e.size.w, e.size.d], shape: e.shape === 'round' ? 'rund' : undefined })} /> : undefined}
        colours={colours}
        onColour={(kind, v) => setLook(e => { if (kind === 'wood') e.finish = v; else e.color = v })}
        onColourReset={() => edit(s => { const e = { ...(s.items[it.id] ?? {}) }; delete e.color; delete e.finish; s.items[it.id] = e; const added = s.addedItems.find(x => x.id === it.id); if (added) { delete added.color; delete added.finish } })}
        colourAll={alike.length && it.color ? { label: `Samma färg på alla ${PLURAL[word] ?? 'likadana'} i ${roomInSentence(room)}`, run: () => edit(s => { for (const x of alike) s.items[x.id] = { ...(s.items[x.id] ?? {}), color: it.color, ...(it.finish ? { finish: it.finish } : {}) } }) } : undefined}
        onCopy={copySel} onMoveToRoom={() => { setCarryTo(it.id); setSheet('rooms') }} onResize={hf.onResize}
        onNudge={nudge} onTurnBy={deg => stepPose(it, cur => ({ at: cur.at, rot: cur.rot + deg }), 'fine')} />
    )
  })()
  useEffect(() => { if (!selDock) setDockH(0) }, [!!selDock]) // eslint-disable-line react-hooks/exhaustive-deps
  // where the selected piece is on screen (its top and its foot, and its disc), for the message to stay off it
  const avoidNow = useRef<() => ScreenRect | null>(() => null)
  avoidNow.current = () => {
    const it = selItem, a = api.current
    if (!it || !a || !chrome || rf.place !== 'rum' || walking) return null
    const level = b.floors[itemFloor(b, it)]?.level ?? 0, e = level + (Number(it.elevation) || 0)
    const pts: [number, number][] = []
    for (const c of footprint(it, { at: it.at, rot: Number(it.rotation_deg) || 0 })) {
      for (const y of [e, e + it.height]) { const q = a.toScreen(c, y); if (q) pts.push(q) }
    }
    if (moveDisc.id === it.id && moveDisc.at && moveDisc.y != null) {
      for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = a.toScreen([moveDisc.at[0] + d[0] * moveDisc.r, moveDisc.at[1] + d[1] * moveDisc.r], moveDisc.y); if (q) pts.push(q) }
    }
    if (!pts.length) return null
    return { l: Math.min(...pts.map(q => q[0])), r: Math.max(...pts.map(q => q[0])), t: Math.min(...pts.map(q => q[1])), b: Math.max(...pts.map(q => q[1])) }
  }
  const avoidSel = useCallback(() => avoidNow.current(), [])
  // the house build: taps on Vrid or Flytta lite close together are one step, counted from when the picture showed the last one
  useEffect(() => {
    if (!house) return
    let r2 = 0
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => keepMergeOpen()) })
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
  }, [house, vs])
  // a new drag starts without the last one's hint about the wall; after a drop it stays a while to be read, and goes with any other row
  const wasDragging = useRef(false)
  useEffect(() => {
    const started = dragging && !wasDragging.current
    wasDragging.current = dragging
    if (started) { setPushHint(false); return }
    if (dragging || !pushHint) return
    const t = window.setTimeout(() => setPushHint(false), PUSH_HINT_MS)
    return () => window.clearTimeout(t)
  }, [dragging, pushHint])
  useEffect(() => { setPushHint(false) }, [selRow, pieceMore])

  // the light buttons: in the top row on a wide screen, at the end of the views on a narrower one
  const dayBar = (where: 'top' | 'inbar') => (
    <span className={`daybar daybar-${where}`} role="group" aria-label="Ljus">
      {PARTS.map(p => (
        <button key={p.id} id={where === 'top' ? `light-${p.id}` : undefined} className={`vchip small${part === p.id ? ' on' : ''}`} onClick={() => tweenHour(lightParts[p.id])} title={`${p.label}, ${clock(lightParts[p.id])}`}><Icon name={p.icon} /><span>{p.label}</span></button>
      ))}
    </span>
  )
  const roomValue = house ? (rf.focus ? `${rf.focus.floor}|${rf.focus.room}` : '') : chip === 'rum' && view.req.kind === 'room' ? `${view.req.floor}|${view.req.room}` : ''
  const canUndo = storeCanUndo()
  const canRedo = storeCanRedo()
  const roomOptions = b.floors.map((f, fi) => <optgroup key={f.name} label={house ? floorDisplayName(f.name) : f.name}>{rooms.filter(x => x.fi === fi).map(({ r }) => <option key={r.name} value={`${fi}|${r.name}`}>{house ? roomDisplayName(r.name) : r.name}{r.addition ? ' (ej inritat)' : ''}</option>)}</optgroup>)
  // the gift build walks in from the entrance hall; outside is a choice of its own
  const firstStart = house ? STARTS.find(s => s.key !== 'ute') ?? STARTS[0] : STARTS[0]
  const startLabel = (s: Start) => (house && s.key === 'ute' ? 'Gå runt ute' : s.label)
  // Terrassen is a view of the gift build (the camera finds the terrace)
  const views = house && !VIEWS.some(v => v.id === 'terrass') && b.site ? [...VIEWS, { id: 'terrass' as ViewId, label: 'Terrassen', icon: 'tradgard' as IconName, title: 'Terrassen med bordet' }] : VIEWS
  // the walk's "Gå till" shows the room she stands in
  const walkValue = walk && room ? `${walk.floorIdx}|${room.name}` : !start ? '' : start.key.startsWith('rum-') ? start.key.slice(4)
    : house && start.key.startsWith('plan-') && rooms.length > 0 ? `${start.key.slice(5)}|${start.label}` : start.key
  // one line: the room and, in a house with floors, nere or uppe
  const floorWord = (fi: number) => floorWordOf(b, fi)
  // outside: below the entry floor and not over the house (down in a basement she is indoors)
  const hudPlace = room ? `${house ? roomDisplayName(room.name) : room.name}${room.addition ? ' (ej inritat)' : ''}` : onStair ? 'Trappan' : walk && walk.feet < b.floors[b.entry].level - 0.05 && !pointInPolygon(walk.p, b.footprint) ? (b.site ? 'Ute på tomten' : 'Utanför') : '–'
  const hudFloor = walk && (room || onStair) ? floorWord(walk.floorIdx) : ''
  // what is true about keeping her ideas, for the help texts
  const keptText = persistence === 'shared' ? 'Allt du ändrar sparas i din idé, och alla som öppnar samma sida ser dina idéer.'
    : persistence === 'device' || saveState === 'local_only' || saveState === 'saved' ? 'Allt du ändrar sparas i din idé, här på den här enheten.'
      : saveState === 'not_kept' || persistence === null ? 'Allt du ändrar hamnar i din idé och finns kvar tills du stänger sidan.'
        : 'Allt du ändrar hamnar i din idé.'
  const offerRow = showOffer && offerInPanel && (house && rf.focus ? (
    // the house build, in a room: the offer is for this room, and she stays in it
    <div className="furnish-offer inpanel" role="group" aria-label="Möblera åt mig">
      <strong>Ska jag möblera {roomInSentence(rf.focus.room)} åt dig?</strong>
      <span>Du får ett förslag i stilen {STYLES[style]?.name ?? 'Skandinaviskt ljust'}. Du kan flytta, byta och ta bort allt, och Ångra tar tillbaka hela förslaget.</span>
      <span className="btns">
        <button id="offer-furnish" className="primary" onClick={() => { closeOffer(); furnishFocus() }}>Ja, visa ett förslag</button>
        <button id="offer-no" onClick={closeOffer}>Nej tack</button>
      </span>
    </div>
  ) : (
    <div className="furnish-offer inpanel" role="group" aria-label="Möblera åt mig">
      <strong>Vill du se huset möblerat?</strong>
      <span>Vi ställer in möbler i stilen {STYLES[style]?.name ?? 'Skandinaviskt ljust'} i ett eget förslag. Huset som det är i dag finns kvar. Andra stilar finns under Möblera åt mig.</span>
      <span className="btns">
        <button id="offer-furnish" className="primary" onClick={() => { closeOffer(); runFurnish({ kind: 'home' }, 0); showView() }}>Ja, visa ett förslag</button>
        <button id="offer-no" onClick={closeOffer}>Nej tack</button>
      </span>
    </div>
  ))

  const furniturePanel = (
    <>
      {offerRow}
      {can.autoFurnish && !sel && <div className="editpanel"><AutoFurnish house={features.house} roomFirst={house && !!rf.focus} rooms={rooms.map(x => ({ id: x.r.id, name: x.r.name }))} room={furnishRoomOf()} style={style} setStyle={setStyle} explanation={said} hasSuggestion={!!suggestion && hasExamples} onFurnish={(w, id) => { closeOffer(); furnish(w, id); showView() }} onNext={nextSuggestion} onStyleOnly={styleOnly} /></div>}
      <FurniturePanel house={features.house} b={b} sel={sel} setSel={s => (s?.kind === 'item' && s.id ? selectItem(s.id) : setSel(s))} ctx={roomCtx} setCtx={house && rf.focus ? pickRoomCtx : setRoomCtx} onAdd={(t: string, inRoom?: RoomCtx | null) => { addItem(t, undefined, {}, inRoom); showView() }} onDropAt={dropFurniture}
        onAddCustom={features.linkImport === false ? undefined : (t, extra) => { addItem(t, undefined, extra); showView() }} onPreview={onPreview}
        palette={<CatalogPanel room={furnishRoomOf()} onAdd={(id: string, inRoom?: RoomCtx | null) => { addItem(id, undefined, {}, inRoom); showView() }} onDropAt={dropFurniture} />} />
    </>
  )
  const colourPanel = <ColourPanel key={house ? `${roomCtx?.floorIdx ?? ''}|${roomCtx?.name ?? ''}` : undefined} house={features.house} room={roomCtx} b={b} sel={sel} setSel={setSel} onPreview={onPreview} />
  // the house build credits the map in Swedish where it can (the terrain's sources keep their own
  // words): small at the foot of the picture wherever the map is on screen (core/site/types.ts,
  // ODbL), and in Inställningar
  const osmLink = (text: string) => <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{text}</a>
  const houseCredits = chrome && site && showSite && site.attributions.length > 0 ? (
    <p className="map-attribution" data-testid="map-attribution">
      {site.attributions.map((a, i) => (
        <span key={`${a.provider}-${i}`}>{i > 0 ? ' · ' : ''}{a.provider === 'osm' ? <>Kartdata {osmLink('© OpenStreetMaps bidragsgivare')}</> : `Höjddata: ${a.text}`}</span>
      ))}
    </p>
  ) : null
  // Inställningar's footer: whether her work is kept, and when it last was
  const savedLine = (() => {
    const at = savedAt ? `, senast i dag ${clockText(savedAt.getHours() + savedAt.getMinutes() / 60)}` : ''
    const text = saveState === 'failed' || saveState === 'not_kept' ? 'Det gick inte att spara just nu. Det du har gjort finns kvar så länge sidan är öppen.'
      : saveState === 'saving' || saveState === 'unsaved' ? 'Sparar…'
        : saveState === 'saved' ? `Sparat${at}` : `Sparat på den här enheten${at}`
    return <p id="save-state" data-state={saveState} role="status">{text}</p>
  })()
  const uteViews = views.filter(v => planFloorOf(v.id) == null && v.id !== 'terrass')
  const outside = views.some(v => v.id === 'terrass') ? ['Terrassen'] : []
  const walkTitle = !walking ? undefined : room ? `Du går i ${roomInSentence(room.name)}` : onStair ? 'Du går i trappan' : 'Du går runt ute'
  const toastEl = toast && <Toast key={toast.seq} text={toast.text} action={toast.action} more={toast.more} sticky={toast.sticky} ms={toast.ms} onDone={() => setToastState(t => (t?.seq === toast.seq ? null : t))} />
  // the Lägg till sheet of the room in focus (house/AddSheet)
  const focusRoomRow = rf.focus ? b.floors[rf.focus.floor]?.rooms.find(r => r.name === rf.focus!.room) ?? null : null
  const piecesHere = useMemo(() => (house && rf.focus ? b.items.filter(it => it.furniture && itemFloor(b, it) === rf.focus!.floor && roomOfItem(b, it) === rf.focus!.room) : []), [house, b, rf.focus])
  // on the terrace: its own tiles (garden things), placed on a free spot of it
  const terraceSheet = can.furnish && onTerrace ? {
    room: roomInSentence(TERRACE), roomType: 'balcony' as const, pieces: terracePieces.map(g => ({ id: g.id, name: g.name })),
    // (a long word may break only where a hyphen is allowed: "Planterings-låda", never "Planteringslå-da")
    outdoor: { tiles: TERRACE_KINDS.filter(k => GARDEN_DEFAULTS[k]).map(k => ({ id: k, name: softHyphens(houseLabel(GARDEN_DEFAULTS[k].label.replace(/ \(.*\)$/, ''))), size: GARDEN_DEFAULTS[k].size })) },
    onAdd: (id: string) => { setSheet(null); addOnTerrace(id as GardenType) },
    own: { onPlace: ownOnTerrace },
    onPick: (id: string) => { setSheet(null); setSel({ kind: 'garden', id }) },
    onEmpty: () => { setSheet(null); const ids = new Set(terracePieces.map(g => g.id)); if (!ids.size) return; edit(st => { st.garden = (st.garden ?? []).filter(g => !ids.has(g.id)) }); sayUndo('Terrassen är tom nu.', { sticky: true }) },
  } : undefined
  const addSheet = terraceSheet ?? (can.furnish && rf.focus && focusRoomRow ? {
    room: roomInSentence(rf.focus.room), roomType: focusRoomRow.type, pieces: piecesHere,
    // a tile: the sheet closes and the piece stands in sight in the room, selected
    // (once the sheet has given the picture back, so "in sight" is the picture she will see)
    onAdd: (id: string) => { const f = rf.focus!; setSheet(null); afterSheet(() => addRef.current(id, undefined, {}, { floorIdx: f.floor, name: f.room })) },
    onFurnish: can.autoFurnish ? () => { setSheet(null); furnishFocus() } : undefined,
    onPick: (id: string) => { setSheet(null); selectItem(id) },
    onEmpty: hf.onEmptyRoom, onRestore: hf.onRestoreRoom, own: hf.own,
  } : undefined)
  // an empty room's card: "Köket är tomt." (wet rooms keep their fittings and are never called empty)
  const emptyCard = chrome && rf.focus && focusRoomRow && !keepsFittings(focusRoomRow) && piecesHere.length === 0 && !rf.flying && can.furnish
    ? { name: roomInSentence(rf.focus.room), empty: roomAgree(rf.focus.room, 'tom', 'tomt'), onFurnish: can.autoFurnish ? furnishFocus : undefined, onAdd: () => setSheet('add') } : null
  // while the card shows (as HouseChrome shows it), the room is lifted above it in landscape
  const emptyShown = !!emptyCard && !sel && !sheet && !furnishStrip && !comparing && tool !== 'measure'
  useEffect(() => { setEmptyUp(emptyShown) }, [emptyShown])
  // "Flytta till ett annat rum": Byt rum asks where the piece is to go
  const carried = carryTo ? b.items.find(it => it.id === carryTo) ?? null : null
  carryNow.current = sheet === 'rooms' && !!carried
  const carryCard = sheet === 'rooms' && carried ? { title: `Vart ska ${pieceDefinite(carried.name) ?? 'den'}?`, onGo: (fi: number, r: string) => { setCarryTo(null); moveToRoom(carried.id, fi, r) }, onCancel: () => setCarryTo(null) } : null
  /** Annan stil: the suggestion of the room in that style, in place of the one shown. */
  const otherStyle = (st: StyleId) => {
    setStyle(st)
    if (!suggestion) return
    if (furnished.current && activeVariant()?.state === furnished.current && storeCanUndo()) { quietUndo.current = true; undo() }
    runFurnish(suggestion.scope, suggestion.seed + 1, st)
  }
  const paintDock = (() => {
    const t = paintTarget, f = rf.focus
    if (!chrome || !paintTab || !t || !f || rf.place !== 'rum' || walking || comparing) return null
    const tabs = [{ id: 'walls', label: 'Väggarna' }, { id: 'floor', label: 'Golvet' }, ...(t.kitchen ? [{ id: 'fronts', label: 'Köksluckor' }, { id: 'benchtop', label: 'Bänkskivan' }] : [])]
    const m = b.materials as Record<string, string | undefined>
    let options: PaintOption[], more: PaintOption[] | undefined, value: string | null
    const tm = todayB.materials as Record<string, string | undefined>
    let before: { swatch: string; pattern?: string; now: boolean }
    if (paintTab === 'walls') {
      options = WALL_COLOURS.map(x => ({ key: x.name, name: x.name, swatch: x.c }))
      more = MORE_WALL_COLOURS.map(x => ({ key: x.name, name: x.name, swatch: x.c }))
      value = nameOf(allWalls, m[t.walls[0]] ?? m[`wall:${t.floor}`])
      before = { swatch: swatchOf(tm[t.walls[0]] ?? tm[`wall:${t.floor}`], '#efe8da'), now: asToday(t.walls) }
    } else if (paintTab === 'floor') {
      options = FLOOR_COLOURS.map(x => ({ key: x.name, name: x.name, swatch: x.tone, pattern: floorPattern(x.surface, x.tone) }))
      more = MORE_FLOORS.map(x => ({ key: x.name, name: x.name, swatch: x.tone, pattern: floorPattern(x.surface, x.tone) }))
      value = floorChoiceOf(m[t.floorKey] ?? m[`floor:${t.floor}`], m[t.floorTone] ?? m[`floor-colour:${t.floor}`])?.name ?? null
      const tone = swatchOf(tm[t.floorTone] ?? tm[`floor-colour:${t.floor}`], '#d9d4ca')
      before = { swatch: tone, pattern: floorPattern(tm[t.floorKey] ?? tm[`floor:${t.floor}`] ?? '', tone), now: asToday([t.floorKey, t.floorTone]) }
    } else {
      const list = paintTab === 'fronts' ? KITCHEN_FRONTS : KITCHEN_BENCHTOPS
      const k = paintTab === 'fronts' ? 'fronts' : 'benchtop'
      options = kitchenRow(list)
      value = list.find(x => x.v === m[k])?.label ?? null
      before = { swatch: swatchOf(tm[k], '#e9e4d8'), now: asToday([k]) }
    }
    const extra = paintTab === 'walls' && wallJust ? <button type="button" id="paint-whole-house" className={`${hs.btn} ${hs.quiet}`} onClick={() => paintWholeHouse(wallJust)}>Samma färg i hela huset</button> : null
    return (
      <PaintDock title={`Måla ${roomInSentence(f.room)}`} tabs={tabs} tab={paintTab} onTab={id => openPaint(id as PaintTabId)} options={options} more={more} value={value} before={before}
        onPick={paintRoom} extra={extra} onDone={() => closePaint()} portrait={vp.h > vp.w} onHeight={setPaintH} />
    )
  })()
  /** Måla huset utanpå: the outside's materials, each changed at once with Ångra in the message. */
  const outsideDock = chrome && outPaint && rf.place === 'hus' && rf.houseFloor == null && !walking && !comparing ? (
    <OutsidePaint b={b} tab={outPaint} onTab={setOutPaint} portrait={vp.h > vp.w} onHeight={setPaintH} onDone={() => setOutPaint(null)}
      onPaint={(key, c, said) => {
        if (key === 'opening') { const id = outPick; if (id) edit(st => { st.openings[id] = { ...(st.openings[id] ?? {}), color: c } }) }
        else edit(st => { st.materials[key] = c })
        sayUndo(said)
      }}
      onBefore={(key, said) => {
        if (key === 'opening') {
          const id = outPick, was = baseIdea?.state.openings[id ?? '']?.color
          if (id) edit(st => { const e = { ...(st.openings[id] ?? {}) }; if (was) e.color = was; else delete e.color; st.openings[id] = e })
        } else edit(st => backToToday(st, [key]))
        sayUndo(said)
      }}
      today={key => {
        const tm = todayB.materials as Record<string, string | undefined>
        // the facade today is the colour its walls are drawn in (from the drawings), when they have one
        // (a facade of several colours, ochre in front and grey on the sides, shows them all, side by side)
        const tones = key === 'facade' ? [...new Set(todayB.floors.flatMap(f => f.walls).filter(w => w.kind === 'yttervägg' && w.facade?.color).map(w => w.facade!.color!.toLowerCase()))].slice(0, 3) : []
        const pattern = tones.length > 1 ? `linear-gradient(135deg, ${tones.map((c, i) => `${c} ${Math.round((i * 100) / tones.length)}% ${Math.round(((i + 1) * 100) / tones.length)}%`).join(', ')})` : undefined
        return { colour: swatchOf(tones[0] ?? tm[key], '#d9d4ca'), pattern, now: asToday([key]) }
      }}
      picked={(() => {
        const o = outPick ? b.floors.flatMap(f => f.openings).find(x => x.id === outPick) : undefined
        if (!o) return null
        const t = todayB.floors.flatMap(f => f.openings).find(x => x.id === o.id)
        const door = o.kind !== 'fönster' && o.kind !== 'glasparti'
        const fr = (m: Record<string, string | undefined>, x?: typeof o) => x?.color ?? (door ? m.door ?? m.frames : m.frames) ?? '#e9e7e1'
        return { door, colour: fr(b.materials as Record<string, string | undefined>, o), today: fr(todayB.materials as Record<string, string | undefined>, t), only: outOnly, setOnly: setOutOnly }
      })()}
      door={b.entrance ? <EntranceChoice b={b} run={fn => { edit(fn); sayUndo('Ytterdörren är bytt.') }} /> : undefined} />
  ) : null

  const houseChrome = chrome && (
    <HouseChrome
      b={b} title={homeName} place={rf.place} focus={rf.focus} sector={rf.sector} houseFloor={rf.houseFloor} flying={rf.flying} topView={rf.topView}
      welcome={welcome} onWelcome={openHouse} touch={touch} large={large} sheet={sheet} setSheet={setSheet} onCover={setCover}
      canUndo={canUndo} canRedo={canRedo} onUndo={houseUndo} onRedo={houseRedo} onHouse={backToHouse} onWalkExit={walkExit} walkTitle={walkTitle}
      goRoom={chromeGo} tab={houseTab} onTab={chooseTab} lit={lit} plateLit={plateLit} onPlateLit={setPlateLit} count={countIn}
      empty={!b.items.some(i => i.furniture)} views={uteViews} onView={id => goView(id as ViewId)} outside={outside} onUte={n => rf.goUte.current?.(n)}
      onWhole={resetView} onFurnishAll={can.autoFurnish ? () => runFurnish({ kind: 'home' }, 0) : undefined} canFurnish={can.autoFurnish} moreToFurnish={moreToFurnish}
      onWalkHouse={can.walk ? () => enterWalk(firstStart) : undefined} onWalkHere={can.walk ? () => enterWalk(focusStart() ?? firstStart) : undefined}
      onAdd={can.furnish ? () => setSheet('add') : undefined} onPaint={can.colours && !onTerrace ? () => openPaint('walls') : undefined} onPaintOutside={can.colours ? () => { setSheet(null); setOutPaint('facade') } : undefined}
      onTurn={deg => { movedByHand.current = true; rf.turn(deg) }} onZoom={f => { movedByHand.current = true; rf.zoom(f) }} wholeOffer={wholeOffer} onWholeOffer={showWhole} onTop={toggleTop} avoid={avoidSel} selected={!!sel && rf.place === 'rum' && (!!contextBar || !!selDock)}
      add={addSheet} selDock={selDock} dockH={selDock ? dockH : paintDock || outsideDock ? paintH : 0}
      paintDock={paintDock ?? outsideDock ?? undefined} outdoor={onTerrace}
      walkChrome={walking ? <WalkChrome move={move} tip={tipsOn && !tipsSeen.includes('ga')} onTipDone={() => markTip('ga')} onEditClose={() => setWalkEdit(null)}
        edit={(() => { const it = walkEdit ? b.items.find(x => x.id === walkEdit.id) : undefined; return it && walkEdit ? { x: walkEdit.x, y: walkEdit.y, top: walkEdit.top, foot: walkEdit.foot, name: pieceDefinite(it.name) ?? houseLabel(it.name).toLowerCase(), it: itWord(it.name) as 'den' | 'det', onYes: () => editFromWalk(it.id) } : null })()} /> : undefined}
      walker={walking && walk ? { p: walk.p, heading: walk.heading, floor: walk.floorIdx, room: room?.name ?? null } : null} onWalkTo={(fi, r) => goRoom(`${fi}|${r}`)}
      furnishStrip={furnishStrip && rf.place === 'rum' && can.autoFurnish ? <FurnishStrip style={style} onKeep={() => setFurnishStrip(false)} onNext={nextSuggestion} onStyle={otherStyle} onUndo={houseUndo} /> : undefined}
      emptyRoom={emptyCard} carry={carryCard}
      settings={{
        light: can.sun ? { parts: lightParts, part, hour, onPart: p => tweenHour(lightParts[p]), onHour: h => { if (anim.current) { cancelAnimationFrame(anim.current); anim.current = null } setHour(h) } } : null,
        rooms: showRooms, setRooms: setShowRooms, dims: showDims, setDims: setShowDims,
        site: b.site ? showSite : undefined, setSite: setShowSite, large, setLarge,
        ideas: can.ideas ? { base, comparing, setComparing } : null,
        furniture: can.furnish ? { furnishing: hf.furnishing, onListing: hf.onListing, onEmpty: hf.onEmptyHouse, saveCopy: hf.saveCopy, loadCopy: hf.loadCopy } : null,
        touch, kept: persistence === 'account' || persistence === 'device' ? persistence : null,
        onSnapshot: can.snapshot ? () => { setSheet(null); setShot(s => s + 1) } : undefined, snapshotBusy: shot > 0,
        onTips: () => { setTipsSeen([]); writePref('tips', null); setSheet(null) },
        onMeasure: can.measure ? () => { setSheet(null); setTapes([]); if (tool !== 'measure') chooseTool('measure') } : undefined,
        style, setStyle, walkFov: can.walk ? { value: walkFov, set: setWalkFov } : undefined, lockMouse: can.walk && !touch ? { on: lockMouse, set: setLockMouse } : undefined,
        onReset: () => { setShowDims(false); setShowRooms(true); setShowSite(true); setLockMouse(false); setStyle('skandinaviskt-ljust') },
        saved: savedLine, credits: houseCredits,
      }}
      modes={can.furnish && baseIdea ? <Modes id="house-modes" furnishing={hf.furnishing} onListing={hf.onListing} onEmpty={hf.onEmptyHouse} /> : undefined} overlay={hf.overlay}
      tip={tip} onTipDone={markTip} comparing={comparing} onCompareOff={() => setComparing(false)}
      measuring={tool === 'measure'} onMeasureDone={() => { setTapes([]); chooseTool('measure') }} credits={houseCredits} savedPlate={savedPlate}
      coverRight={cover?.side === 'right' ? cover.px : 0} coverBottom={cover?.side === 'bottom' ? cover.px : 0} toast={toastEl}
    />
  )

  return (
    <RoomNamingContext.Provider value={house ? HOUSE_NAMING : PLAIN_NAMING}>
    <div className={`grid${readOnly ? ' readonly' : ''}`}>
      <Card wide>
        <div ref={chromeRoot} className={`studiostack${house ? ' house' : ''}${chrome ? ` ${hs.full}${large ? ` ${hs.large}` : ''}` : ''}`}
          style={chrome && cover ? { ['--cover-r' as string]: cover.side === 'right' ? `${cover.px}px` : '0px', ['--cover-b' as string]: cover.side === 'bottom' ? `${cover.px}px` : '0px' } : undefined}>
        {!chrome && <StudioHead name={studioProject.meta.name} readOnly={readOnly} saveState={saveState} persistence={plainKept} features={features} notices={notices} onRequest={onRequest} ideaId={active?.id ?? null} />}
        {!chrome && <><div className="v3top">
          {TOOLS.length > 0 && <div className="modebar" role="group" aria-label="Vad vill du göra">
            {/* the house build, in a room: being there is furnishing it, so there is no Titta to press */}
            {TOOLS.filter(t => !(house && t.id === 'none' && rf.place === 'rum')).map(t => (
              <button key={t.id} id={`mode-${t.id}`} className={tool === t.id ? 'on' : ''} aria-pressed={tool === t.id} onClick={() => chooseTool(t.id)} title={t.key && !touch ? `${t.label} (${t.key})` : t.label}>
                <Icon name={t.icon} size={22} /><span>{t.label}</span>
              </button>
            ))}
          </div>}
          {can.sun && dayBar('top')}
          <div className="v3actions">
            {!readOnly && <button id="undo" className="big barundo" onClick={undo} disabled={!canUndo} title={touch ? 'Ångra' : 'Ångra (Ctrl+Z)'}><Icon name="undo" /><span>Ångra</span></button>}
            {!readOnly && <button id="redo" className="big barundo" onClick={redo} disabled={!canRedo} title={touch ? 'Gör om' : 'Gör om (Ctrl+Shift+Z)'}><Icon name="redo" /><span>Gör om</span></button>}
            {can.snapshot && <button id="snapshot" className="big" onClick={() => setShot(s => s + 1)} disabled={shot > 0} title={persistence === 'shared' ? 'Skicka en bild av det du ser. Alla som öppnar samma sida ser också dina idéer.' : 'Skicka en bild av det du ser'}><Icon name="bild" /><span>Skicka en bild</span></button>}
            <Menu label={readOnly ? 'Visa' : 'Fler verktyg'} className="more tools3d">
              {can.measure && <button id="tool-measure" className={tool === 'measure' ? 'on' : ''} onClick={e => { closeMenu(e.currentTarget); chooseTool('measure') }}><Icon name="mat" size={18} /> Mät</button>}
              <div className="menusec">
                <strong>Visa</strong>
                <label className="check"><input id="chk-dims" type="checkbox" checked={showDims} onChange={e => setShowDims(e.target.checked)} /> Mått</label>
                <label className="check"><input id="chk-rooms" type="checkbox" checked={showRooms} onChange={e => setShowRooms(e.target.checked)} /> Rumsnamn</label>
                <label className="check"><input id="chk-furn" type="checkbox" checked={showFurniture} onChange={e => setShowFurniture(e.target.checked)} /> Möbler</label>
                {b.site && <label className="check"><input id="chk-site" type="checkbox" checked={showSite} onChange={e => setShowSite(e.target.checked)} /> Grannar</label>}
              </div>
              {can.walk && !touch && <div className="menusec">
                <strong>Gå runt</strong>
                <label className="check"><input id="chk-lock" type="checkbox" checked={lockMouse} onChange={e => setLockMouse(e.target.checked)} /> Fånga musen när jag går (för vana spelare)</label>
              </div>}
              {can.sun && <div className="menusec">
                <strong>{house ? 'Solen' : 'Solen, exakt'}</strong>
                {!house && <input id="sun-date" type="date" value={date} onChange={e => setDate(e.target.value || today)} aria-label="Datum" />}
                <span className="sunrow"><input id="sun-hour" type="range" min={4} max={23} step={0.25} value={hour} onChange={e => { if (anim.current) { cancelAnimationFrame(anim.current); anim.current = null } setHour(Number(e.target.value)) }} aria-label="Klockslag" /><em>{clock(hour)}</em></span>
              </div>}
              {persistence === 'shared' && <p className="menunote">Alla som öppnar samma sida ser dina idéer.</p>}
              <QualitySelect />
              {!readOnly && <button onClick={e => { closeMenu(e.currentTarget); setGuide(true) }}><Icon name="hjalp" size={18} /> Visa tipsen igen</button>}
            </Menu>
          </div>
        </div>
        {tool === 'measure' && (
          <div className="toolnote">
            <Icon name="mat" size={18} />
            <span>Mät</span>
            {tool === 'measure' && tapes.length > 0 && <button onClick={() => setTapes([])}>Rensa måtten</button>}
            <button onClick={() => chooseTool('none')}><Icon name="klar" size={16} /> Klar</button>
          </div>
        )}
        {can.ideas && <IdeasBar house={features.house} persistence={plainKept} saveState={saveState} base={base} before={comparing} setBefore={setComparing} />}
        <div className="camerabar" role="group" aria-label="Vyer">
          {walking ? (
            <>
              <button id="walk-exit" className="vchip go" onClick={() => goView(openPlan ? planViewId(b.entry) : 'snett')}><Icon name="ut" /><span>{b.plinth ? 'Lämna huset' : 'Sluta gå'}</span></button>
              <label className="vselect">
                <Icon name="rum" />
                <select id="walk-start" value={walkValue} onChange={e => {
                  const s = STARTS.find(x => x.key === e.target.value)
                  if (s) enterWalk(s)
                  else if (e.target.value) goRoom(e.target.value)
                }} aria-label="Gå till">
                  <option value="" disabled>Gå till…</option>
                  {/* in the gift build every room is in the lists below, so the places are only outside */}
                  <optgroup label="Platser">{STARTS.filter(s => !(house && s.key.startsWith('plan-') && rooms.length > 0)).map(s => <option key={s.key} value={s.key}>{startLabel(s)}</option>)}</optgroup>
                  {roomOptions}
                </select>
              </label>
            </>
          ) : (
            <>
              {can.walk && <button id="walk-go" className="vchip go" onClick={() => enterWalk((house && focusStart()) || firstStart)} title="Gå runt som om du var där"><Icon name="ga" /><span>{b.plinth ? 'Gå in i huset' : 'Gå runt här inne'}</span></button>}
              <label className={`vselect${chip === 'rum' && !byHand ? ' on' : ''}`}>
                <Icon name="rum" />
                <select id="go-room" value={roomValue} onChange={e => { if (e.target.value) goRoom(e.target.value) }} aria-label="Gå till rum">
                  <option value="">Gå till rum…</option>
                  {roomOptions}
                </select>
              </label>
              {views.map(v => (
                <button key={v.id} id={`view-${v.id}`} className={`vchip${chip === v.id && !byHand ? ' on' : ''}`} onClick={() => goView(v.id)} title={v.title}><Icon name={v.icon} /><span>{v.label}</span></button>
              ))}
            </>
          )}
          {can.sun && dayBar('inbar')}
        </div></>}
        <div className={`viewer${withPanel ? ' with-panel' : ''}${!walking && cut !== 'alla' ? ' plan' : ''}${walking ? ' walk' : ''}${comparing ? ' before' : ''}${contextBar && docked ? ' docked-bar' : ''}`} data-testid="studio-viewer" data-readonly={readOnly} data-furniture={b.items.filter(i => i.furniture).length} data-examples={b.items.filter(isExample).length} data-mode={walking ? 'walk' : 'view'} data-neighbours={b.site?.buildings.length ?? 0} data-roads={b.site?.roads.length ?? 0} {...(house ? { 'data-place': rf.place, 'data-room': rf.focus ? `${rf.focus.floor}|${rf.focus.room}` : undefined, 'data-selected': sel?.id ?? undefined, 'data-dock': dockNow(), 'data-sheet': sheet ?? undefined, 'data-hour': hour } : {})}>
          <div className="canvas" ref={host} onDragOver={e => { if (e.dataTransfer.types.includes('application/x-nya-mobel') || e.dataTransfer.types.includes('application/x-nya-tradgard')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }} onDrop={onDropItem}>
            <Canvas key={canvasKey} shadows="percentage" dpr={renderDpr()} gl={house ? { stencil: true } : undefined} camera={{ position: [focus[0] - 60, 70, -focus[1] + 70], fov: 45, near: 0.05, far: 3000 }} onCreated={({ gl }) => {
              gl.localClippingEnabled = true; gl.toneMapping = THREE.NeutralToneMapping
              // iPad Safari can drop the picture under memory pressure: say so and draw it again on a
              // fresh canvas. The design lives outside three.js and is not touched.
              const el = gl.domElement
              el.addEventListener('webglcontextlost', e => { e.preventDefault(); setLost(true); setTimeout(() => setCanvasKey(k => k + 1), 600) }, { once: true })
            }}>
              <SunLight date={date} hour={hour} b={b} walking={walking} indoorFill={house} />
              <TreeFade on={house} walking={walking} house={rf.treeTarget?.at ?? treeHouse.at} radius={rf.treeTarget?.radius ?? treeHouse.radius} clear={house && (!!rf.orbit || (chrome && welcome))} />
              <RoomLights b={b} on={dark} walking={walking} roof={showRoof} plan={walking || cut === 'alla' ? null : cut} />
              <Effects walking={walking} house={house || undefined} />
              {/* without a site there is only a ground plate, which stays when the neighbours are hidden */}
              {(showSite || !b.site) && <Site site={b.site} plot={b.plot} footprint={b.footprint} ground={b.ground} showBoundaries={!walking || showDims} showPrickmark={fromAbove && showDims} hideBuildings={house ? rf.place === 'rum' : undefined} holes={b.groundHoles} wells={outdoorWells} dug={planFloor != null && planFloor < b.entry ? b.floors[planFloor].level : null} />}
              <group onClick={onSceneClick}>
                {house
                  ? <House b={b} visibleFloors={visibleFloors} showRoof={showRoof} roofOpacity={1} doors={shownDoors} doorPoses={autoDoors} selectedId={sel?.id ?? null} cutaway={rf.cutaway} liftMode="rise" warmCut={CUT_HEIGHT} />
                  : <House b={b} visibleFloors={visibleFloors} showRoof={showRoof} roofOpacity={1} doors={shownDoors} doorPoses={autoDoors} selectedId={sel?.id ?? null} />}
                {/* a stair is drawn with the floor it starts on, its railings with the floor it reaches */}
                {b.stairs.map(st => (
                  <Lift key={st.id} show={st.from === 0 || visibleFloors.includes(st.from)} mode={house ? 'rise' : undefined}>
                    <Stair b={b} stair={st} cut={planFloor === st.from ? (stairCut(st) ?? PLAN_CUT) : undefined} warm={house ? STAIR_CUTS : undefined} />
                  </Lift>
                ))}
                {b.stairs.map(st => <Lift key={`r-${st.id}`} show={visibleFloors.includes(st.to)} mode={house ? 'rise' : undefined}><StairRailings b={b} stair={st} /></Lift>)}
                {b.floors.map((f, fi) => {
                  const group = <Fixtures items={items} floorLevel={floorLevel} selectedId={sel?.kind === 'item' && !(chrome && rf.place === 'rum' && !walking) ? sel.id ?? null : null} ceiling={ceilingAbove} ceilingAt={ceilingAtFloor} kitchen={kitchen} hidden={hiddenOn[fi]} selectionBox={!(chrome && rf.place === 'rum' && !walking)} />
                  return fi === 0 ? <group key={f.id}>{group}</group> : <Lift key={f.id} show={visibleFloors.includes(fi)} mode={house ? 'rise' : undefined}>{group}</Lift>
                })}
              </group>
              {house && <TallHider ids={tallFront} />}
              <GardenScene b={b} selectedId={sel?.kind === 'garden' ? sel.id ?? null : null} hiddenAbove={planFloor != null && b.floors[planFloor + 1] ? b.floors[planFloor + 1].level - 0.4 : undefined} />
              {gardening && !walking && <><GardenWarnings b={b} /><DraftPreview /></>}
              {/* the house build names the room she walks in at the top ("Du går i köket"): no labels in the picture, which would stand behind the top bar */}
              {showRooms && (walking ? !chrome && walk && room && <RoomLabels b={b} floorIdx={curFloor} height={2.05} near={{ p: walk.p, radius: 6, seen: labelSeen }} compact={!showDims} nameOf={house ? roomDisplayName : undefined} />
                // the house build, a room in focus: only that room's own label
                // in a room its name stands at the top of the picture (#room-title), never over the room itself
                // Hela huset in the house build: the name plates (house/NamePlates) name the rooms
                : house && (rf.focus || (chrome && rf.houseFloor != null)) ? null
                  : cut !== 'alla' && <RoomLabels b={b} floorIdx={cut} height={0.1} compact={tool === 'mobel' || !showDims} fadeAt={selItem?.at ?? null} nameOf={house ? roomDisplayName : undefined} />)}
              {chrome && outPaint === 'frames' && outPick && <PickedOutline b={b} id={outPick} />}
              {house && <RoomVeil b={b} floorIdx={rf.focus?.floor ?? 0} room={rf.focus?.room ?? null} on={rf.veil} {...(dark || part === 'kvall' || part === 'natt' ? VEIL_DARK : VEIL_LIGHT)} />}
              {showAdditions && (walking || cut !== 'alla') && !(house && rf.place === 'rum') && <QuietWhileDragging><AdditionTags b={b} floors={[curFloor]} height={walking ? 1.3 : 0.3} near={walking && walk ? { p: walk.p, radius: 4.5 } : undefined} detail={!walking && showRooms} /></QuietWhileDragging>}
              {showDims && fromAbove && b.plot.length > 2 && <PlotDims b={b} distances={distances} />}
              {wallMeasures && hoverWall && <WallDims w={hoverWall.w} openings={b.floors[hoverWall.i].openings} level={b.floors[hoverWall.i].level} light={features.house} />}
              {wallMeasures && hoverOpen && (() => { const w = b.floors[hoverOpen.i].walls.find(x => x.id === hoverOpen.o.wallId); return w ? <OpeningDims o={hoverOpen.o} w={w} level={b.floors[hoverOpen.i].level} light={features.house} /> : null })()}
              <Tapes tapes={tapes} />
              <LineWarmup />
              {!house && <Guides />}
              {/* the house build: the selected piece's outline and move disc on the floor, and the ring under the room's middle while it turns */}
              {chrome && selItem && rf.place === 'rum' && !walking && <MoveDisc item={selItem} level={b.floors[itemFloor(b, selItem)]?.level ?? 0} inside={inFocus(selItem) ? focusPoly ?? undefined : undefined} others={discOthers} state={dragging && dragFit ? (dragFit.free ? 'free' : 'bad') : overlapNow ? 'bad' : 'sel'} />}
              {chrome && rf.place === 'rum' && rf.orbit && !walking && <TurnRing pivot={rf.orbit.pivot} heading={() => (rf.live.current && !rf.live.current.flying ? rf.live.current.heading : null)} />}
              <CanvasBridge api={api} />
              <Probe />
              <ReadySignal onReady={() => { setLost(false); onReady(); houseReady.current() }} />
              {!chrome && <CompassDriver el={compass} northDeg={b.northDeg} />}
              {chrome && <PlateDriver b={b} floor={rf.place === 'hus' && !rf.flying ? rf.houseFloor : null} free={rf.insets} />}
              {anchor && (docked ? <DockSide el={anchorEl} at={anchor} tall={swapOpen || tool === 'farg'} /> : <AnchorDriver el={anchorEl} at={anchor} />)}
              {walking
                ? <Walk b={b} obs={obs} planObs={chrome ? openObs : undefined} start={start ?? firstStart} startKey={startKey} move={move} onState={setWalk} onHover={setHover} onAim={handleHit} pointerLock={lockMouse} fov={walkFov}
                    tapWalk={chrome} startPitch={chrome ? WALK_PITCH : 0} onGlide={chrome ? g => { glideNow.current = g; setWalkEdit(null); if (g.t1 == null) markTip('ga') } : undefined} onInteract={h => { if (carry.current) turnCarry(free.current ? -90 : -15); else if (h?.data.kind === 'opening' && typeof h.data.id === 'string') toggleDoor(h.data.id) }} />
                : house
                  // the house build: no double tap to fly, and in a room or a floor the camera turns round it
                  ? <CameraRig b={b} cmd={view} dblFly={false} onUserMove={() => { setByHand(true); setTurned(true); setPlate(null); if (rf.place === 'rum') { markTip('rum'); movedByHand.current = true } }} onFly={onFly} orbit={rf.orbit && emptyUp && vp.w > vp.h ? { ...rf.orbit, shiftUp: EMPTY_CARD_LIFT } : rf.orbit} />
                  : <CameraRig b={b} cmd={view} dblFly={!placing && !draft && tool !== 'measure'} onUserMove={() => { setByHand(true); setTurned(true) }} onFly={onFly} />}
              {!walking && <HoverTracker enabled={!touch} glow={hoverGlow} onHover={setOverHit} skip={planFloor != null ? skipInPlan : undefined} />}
              {!walking && <GardenControl b={b} enabled={(gardening || onTerrace) && !comparing} selectedId={sel?.kind === 'garden' ? sel.id ?? null : null} onSelect={id => setSel(id ? { kind: 'garden', id } : null)} onDrawPoint={p => { const d = getDraft(); if (d) setDraft({ ...d, points: [...d.points, p] }) }} drawing={!!draft} free={free} onPlace={placing && selGarden ? placeAt : null} limit={onTerrace ? terracePlace(b)?.poly ?? null : null} />}
              {!walking && <DragController b={b} enabled={editing && !placing} furnish={tool === 'mobel'} house={false} planFloor={planFloor} sel={sel} onSelect={s => (s.kind === 'item' ? selectItem(s.id) : setSel(s))} onPreview={onPreview} onTap={tapHit} pulseId={pulseId} onCollide={what => say(`Den står lite i vägen för ${what.toLowerCase()}. Det gör inget, dra den om du vill.`)}
                canGrab={house ? id => { const it = b.items.find(x => x.id === id); return !it || !rf.focus || inFocus(it) } : undefined}
                {...(house ? {
                  // the house build: the piece stays in her room, a press round it (or on its disc) grabs it,
                  // a drag that starts on another piece turns the room (the mouse too), and an overlap is amber
                  limitTo: rf.focus && selItem && inFocus(selItem) ? focusPoly : null, onPushOut: () => setPushHint(true),
                  grabMargin: 0.35, mouseNeedsSelect: true, grabOnDrag, tintBad: false,
                  onFit: (free: boolean, what?: string) => setDragFit({ free, what }),
                  onCollide: (what: string) => { if (selItem) onHouseCollide(selItem.id, what) }, overlapRules: passable,
                  // a drag on a piece that is not selected turns the room (D8); the first times she is told how to move it
                  onDragOther: (id: string) => {
                    const it = b.items.find(x => x.id === id)
                    if (!it || dragTold.current >= 3) return
                    dragTold.current++
                    const name = pieceDefinite(it.name)
                    say(`${tapWord} på ${name ?? itWord(it.name)} först för att flytta ${name ? itWord(it.name) : 'den'}.`)
                  },
                } : {})} />}
              {walking && carryId && <Carry b={b} carry={carry} free={free} />}
              {shot > 0 && <Snapshot key={shot} onShot={onShot} />}
            </Canvas>
            {!readOnly && !chrome && (
              <div className="canvasundo" role="group" aria-label="Ångra" data-keepclear>
                <button id="canvas-undo" onClick={undo} disabled={!canUndo} title={touch ? 'Ångra' : 'Ångra (Ctrl+Z)'}><Icon name="undo" /><span>Ångra</span></button>
                <button id="canvas-redo" onClick={redo} disabled={!canRedo} title={touch ? 'Gör om' : 'Gör om (Ctrl+Shift+Z)'}><Icon name="redo" /><span>Gör om</span></button>
              </div>
            )}
            {!chrome && <div className="corner3d" data-keepclear>
              <button className="compass3d" onClick={() => { if (!walking) request({ kind: 'north', northDeg: b.northDeg }) }} title={walking ? 'Norr' : 'Vrid så att norr är uppåt'} aria-label="Kompass: vrid så att norr är uppåt">
                <span ref={compass} className="needle"><b>N</b></span>
              </button>
              {!walking && <button id="reset-view" className="reset3d" onClick={resetView} title="Tillbaka till vyn du valde"><Icon name="hem" size={18} /><span>Återställ vyn</span></button>}
            </div>}
            {/* the house build's walk has its own chrome (house/WalkChrome); the crosshair only with the mouse captured */}
            {walking && chrome && lockMouse && <div className="crosshair" aria-hidden="true" />}
            {walking && !chrome && (
              <>
                <div className="crosshair" aria-hidden="true" />
                <div className="hud">
                  <span className="hudline"><strong>{hudPlace}</strong>{hudFloor && <span className="hudfloor">, {hudFloor}</span>}</span>
                  {lookIn && <span>Du står i dörren till {house ? roomInSentence(lookIn.name) : definite(lookIn.name)}.</span>}
                  {showDims && room && <span>{room.area != null ? `${room.area.toLocaleString('sv-SE')} m²` : ''}{room.dims ? ` · ${room.dims}` : ''}</span>}
                  {showDims && hover && !carryId && <span className="hov">{describe(hover)}</span>}
                  {!showDims && hover && !carryId && hoverOpen && hoverOpen.o.kind !== 'fönster' && !touch && <span className="hov">E öppnar och stänger dörren</span>}
                  {(walkTip || carryId) && <span className="muted tip">{walkHint}</span>}
                </div>
                {tool === 'mobel' && (carryId ? (
                  <div className="carrybar">
                    <button onClick={() => turnCarry(15)} aria-label="Vrid åt vänster"><Icon name="vridV" /></button>
                    <button className="on" onClick={() => endCarry(true)}>Ställ ner</button>
                    <button onClick={() => turnCarry(-15)} aria-label="Vrid åt höger"><Icon name="vridH" /></button>
                  </div>
                ) : hoverItem?.furniture && !sel ? (
                  <div className="carrybar"><button onClick={() => pickUp(hoverItem.id)}>Flytta {hoverItem.name.toLowerCase()}</button></div>
                ) : null)}
                <MovePad move={move} />
              </>
            )}
            {active && can.ideas && !chrome && <div className={`variant-badge${comparing ? ' before' : ''}`} data-keepclear>{comparing ? (baseIdea ? 'Som i dag' : 'Före: utan dina ändringar') : active.base ? 'Som i dag' : `Idé: ${active.name}`}</div>}
            {readOnly && <div className="sharelabel" role="note">{SHARE_LABEL}</div>}
            {/* the map's credits stay on screen whenever anything made from the map is drawn (ODbL) */}
            {!chrome && site && showSite && site.attributions.length > 0 && (
              <p className="map-attribution" data-testid="map-attribution">
                {site.attributions.map((a, i) => (
                  <span key={`${a.provider}-${i}`}>{i > 0 ? ' · ' : ''}{a.provider === 'osm' ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{a.text}</a> : a.text}</span>
                ))}
              </p>
            )}
            {showOffer && !offerInPanel && (
              <div className="furnish-offer" role="dialog" aria-label="Möblera åt mig">
                <strong>Vill du se bostaden möblerad?</strong>
                <span>Vi ställer in möbler som exempel. Du kan flytta, byta ut eller ta bort allt efteråt.</span>
                <span className="btns">
                  <button id="offer-furnish" className="primary" onClick={() => { closeOffer(); runFurnish({ kind: 'home' }, 0) }}>Möblera åt mig</button>
                  <button id="offer-no" onClick={closeOffer}>Nej tack</button>
                </span>
              </div>
            )}
            {!walking && gardening && draft && (
              <div className="variant-badge draw garden-draw">
                <span>{draft.points.length === 0 ? 'Tryck där det ska börja' : 'Tryck nästa punkt'}</span>
                <button disabled={!draft.points.length} onClick={() => setDraft({ ...draft, points: draft.points.slice(0, -1) })}>Ångra punkt</button>
                <button className="primary" disabled={draft.points.length < (gardenDefault(draft.type).shape === 'area' ? 3 : 2)} onClick={() => { const g = finishDraft(); if (g) setSel({ kind: 'garden', id: g.id }) }}>Klar</button>
                <button onClick={() => setDraft(null)}>Avbryt</button>
              </div>
            )}
            {!walking && !chrome && hint && !draft && !guide && !(contextBar && docked && !placing) && <div className={`hint3d${placing ? ' placing' : ''}`}><span>{hint}</span>{placing && <button onClick={() => setPlacing(false)}>Avbryt</button>}</div>}
            {contextBar}
            {house && plate && <button key={`${plate.x}|${plate.y}`} ref={plateEl} id={plate.text ? 'stair-go' : 'neighbour-plate'} className={hs.plate} style={{ left: plate.x, top: plate.y, visibility: 'hidden' }} onClick={() => { const pl = plate; setPlate(null); rf.focusRoom(pl.floor, pl.room, 'neighbour') }}>{plate.text ?? `Gå till ${roomInSentence(plate.room)}`}</button>}
            {house && rf.blink > 0 && <div key={rf.blink} className={hs.blink} aria-hidden="true" />}
            {chrome && reveal && <div className={hs.reveal} aria-hidden="true" onAnimationEnd={() => setReveal(false)} />}
            {lost && <div className="lost3d" role="status">Bilden laddas om…</div>}
            {guide && !walking && !chrome && <Guide house={features.house} persistence={plainKept} onClose={() => setGuide(false)} />}
            {toast && !chrome && toastEl}
          </div>
          {chrome && houseChrome}
          {withPanel && !chrome && (
            <aside className="side" ref={aside}>
              {comparing ? <p className="hint big">Du ser huset som det är i dag. Tryck på din idé ovanför bilden för att fortsätta med den.</p>
                : gardening ? <GardenPanel b={b} selId={sel?.kind === 'garden' ? sel.id ?? null : null} setSel={id => setSel(id ? { kind: 'garden', id } : null)} centre={gardenCentre} pointAt={groundAt} />
                  : tool === 'mobel'
                    ? furniturePanel
                    : colourPanel}
            </aside>
          )}
        </div>
        </div>
      </Card>

      {!readOnly && !chrome && (
        <Card title={touch ? 'Så fungerar bilden' : 'Så fungerar 3D-vyn'}>
          <ul className="list">
            {touch ? <>
              <li><strong>Titta runt:</strong> dra med ett finger för att snurra och nyp med två för att zooma.{house ? '' : ' Dubbeltryck på något för att flyga dit.'} Raden ovanför bilden har färdiga vyer, och de som börjar med Inne lyfter bort det som ligger ovanför så att du ser in i rummen.</li>
              <li><strong>Gå runt:</strong> tryck på {b.plinth ? 'Gå in i huset' : 'Gå runt här inne'}. Dra med fingret för att se dig om och använd knapparna nere i bilden för att gå. Gå till tar dig direkt till ett rum.</li>
              <li><strong>Möblera:</strong> tryck på en möbel i bilden. Knapparna som kommer upp byter ut, vrider, flyttar, kopierar och tar bort. Nya möbler hittar du i listan, och Möblera åt mig ger ett förslag.</li>
              <li><strong>Färger:</strong> tryck på en vägg eller ett golv. Färgerna kommer upp direkt i bilden.</li>
            </> : <>
              <li><strong>Titta runt:</strong> dra för att snurra, rulla för att zooma{house ? '' : ' och dubbelklicka på något för att flyga dit'}. Raden ovanför bilden har färdiga vyer, och de som börjar med Inne lyfter bort det som ligger ovanför så att du ser in i rummen. Återställ vyn tar dig tillbaka.</li>
              <li><strong>Gå runt:</strong> dra i bilden för att se dig om. W A S D eller pilarna går och E öppnar och stänger dörren du tittar på. Gå till tar dig direkt till ett rum.</li>
              <li><strong>Möblera (F):</strong> klicka på en möbel och dra den dit du vill. Den fäster mot väggar, och medan du drar syns avståndet till väggarna. Knapparna vid en vald möbel byter ut, vrider, flyttar, kopierar och tar bort. Möblera åt mig ger ett förslag.</li>
              <li><strong>Färger (C):</strong> klicka på en vägg eller ett golv. Färgerna kommer upp direkt vid det du klickade på.</li>
            </>}
            <li><strong>Dina idéer:</strong> {keptText} Huset som det är i dag ändras aldrig, och Ångra finns alltid uppe till vänster i bilden.{features.editPlan === false || !onRequest ? '' : ' Vill du rätta en vägg eller en dörr trycker du på Ändra planlösningen.'}</li>
            <li><strong>Ljus och bild:</strong> Morgon, Dag, Kväll och Natt flyttar solen. Skicka en bild skickar eller sparar det du ser.</li>
            <li><strong>Bra att veta:</strong> möbler, färger och material är exempel, och mått är ungefärliga. Mät på plats innan du köper något.</li>
          </ul>
        </Card>
      )}
    </div>
    </RoomNamingContext.Provider>
  )
}

/**
 * The house build: hides the things (by item id) that stand tall in front of the room in focus, and
 * shows them again when she turns. Looked for a few times a second, so a piece built again (an edit)
 * is hidden too.
 */
const RAYCAST = Symbol('raycast')
/** Shows or hides a thing; a hidden thing is not hit by a tap either (a tap goes through to what is behind it). */
function show(o: THREE.Object3D, on: boolean) {
  o.visible = on
  o.traverse(c => {
    const k = c as THREE.Object3D & { [RAYCAST]?: THREE.Object3D['raycast'] }
    if (!on && !k[RAYCAST]) { k[RAYCAST] = c.raycast; c.raycast = () => {} }
    if (on && k[RAYCAST]) { c.raycast = k[RAYCAST]!; delete k[RAYCAST] }
  })
}
function TallHider({ ids }: { ids: readonly string[] }) {
  const scene = useThree(s => s.scene)
  const st = useMemo(() => ({ hidden: new Set<THREE.Object3D>(), next: 0, key: '' }), [])
  useFrame(() => {
    const key = ids.join(',')
    const now = performance.now()
    if (key === st.key && now < st.next) return
    st.key = key
    st.next = now + 300
    const want = new Set(ids)
    const keep = new Set<THREE.Object3D>()
    // a thing with a light in it (a floor lamp) stays: hiding a light would change every program's light count
    const lit = (o: THREE.Object3D) => { let l = false; o.traverse(c => { if ((c as THREE.Light).isLight) l = true }); return l }
    if (want.size) scene.traverse(o => { if (o.userData.kind === 'item' && want.has(o.userData.id as string) && !lit(o)) keep.add(o) })
    for (const o of st.hidden) if (!keep.has(o)) show(o, true)
    for (const o of keep) if (!st.hidden.has(o)) show(o, false)
    st.hidden = keep
  })
  useEffect(() => () => { for (const o of st.hidden) show(o, true) }, [st])
  return null
}

/** On a touch screen the bar of the selected thing docks at the bottom, or at the top when the thing is down there. */
function DockSide({ el, at, tall = false }: { el: MutableRefObject<HTMLElement | null>; at: [number, number, number]; tall?: boolean }) {
  const size = useThree(s => s.size)
  const v = useMemo(() => ({ p: new THREE.Vector3(), side: '' }), [])
  useFrame(({ camera }) => {
    const e = el.current
    if (!e) return
    v.p.set(at[0], at[1], at[2]).project(camera)
    const y = ((1 - v.p.y) / 2) * size.height
    // the anchor is the top of the thing: what is below it would be under a bar at the bottom
    // a tall bar (the swap strip is open) cannot avoid the thing by the old rule: it goes to the
    // half of the picture the thing is not in
    const side = v.p.z < 1 && (tall ? y > size.height * 0.45 : y > size.height - (e.offsetHeight || 70) - 90) ? 'top' : ''
    if (side === v.side) return
    v.side = side
    if (side) e.dataset.side = side
    else delete e.dataset.side
  })
  return null
}
