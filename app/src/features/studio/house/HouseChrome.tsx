// The house build's screen over the full-bleed picture, keyed on where she is: the welcome on the
// first open, Hela huset (the list of rooms and the name plates), a room (its heading, the plan, the
// view pod and the dock) and the walk. Sheets (Lägg till, Måla, Byt rum, Inställningar) open over
// any of them and close back to the same place. Studio.tsx owns the state; this lays it out.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { Building } from '../../../engine/building'
import { AddSheet, type AddTab } from './AddSheet'
import { Dock } from './Dock'
import { EmptyRoom } from './EmptyRoom'
import { HouseList, type HouseTab } from './HouseList'
import { NamePlates } from './NamePlates'
import { PlanInset } from './PlanInset'
import { RoomSwitch } from './RoomSwitch'
import { SettingsSheet, type SettingsProps } from './SettingsSheet'
import { isPortrait, type Cover } from './Sheet'
import { Tip } from './Tips'
import { TopBar } from './TopBar'
import { ViewPod } from './ViewPod'
import { Welcome } from './Welcome'
import { displayName, floorLine, roomInSentence } from './names'
import type { TipId } from './prefs'
import type { Place, RoomFocus } from './useRoomFocus'
import hs from './house.module.css'

export type SheetId = 'add' | 'rooms' | 'settings'

export interface HouseChromeProps {
  b: Building
  title: string
  place: Place
  focus: RoomFocus | null
  /** the 45° sector she looks from in a room (the plan shows which way she looks) */
  sector?: number | null
  /** the floor shown as a dollhouse; null when looking at the house from outside */
  houseFloor: number | null
  flying: boolean
  topView: boolean
  welcome: boolean
  onWelcome: () => void
  touch: boolean
  large: boolean
  sheet: SheetId | null
  setSheet: (s: SheetId | null) => void
  /** what a sheet or a panel covers at the edges */
  onCover: (c: Cover | null) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onHouse: () => void
  onWalkExit: () => void
  /** the heading while walking: "Du går i köket" */
  walkTitle?: string
  goRoom: (floor: number, room: string, via: 'plan' | 'list') => void
  tab: HouseTab
  onTab: (t: HouseTab) => void
  lit: RoomFocus | null
  plateLit: string | null
  onPlateLit: (key: string | null) => void
  count: (floor: number, room: string) => number
  empty: boolean
  views: { id: string; label: string; title?: string }[]
  onView: (id: string) => void
  outside: string[]
  onUte: (name: string) => void
  onWhole: () => void
  onFurnishAll?: () => void
  canFurnish: boolean
  /** an empty room is left that a suggestion could fill */
  moreToFurnish: boolean
  onWalkHouse?: () => void
  onWalkHere?: () => void
  onAdd?: () => void
  onPaint?: () => void
  onPaintOutside?: () => void
  onTurn: (deg: number) => void
  onZoom: (f: number) => void
  onTop: () => void
  /** a piece or a surface is selected: its bar takes the bottom, the dock steps aside */
  selected: boolean
  /** where the selected piece is on screen (page px, its disc included): a message steps out of its way */
  avoid?: () => ScreenRect | null
  /** the Lägg till sheet's contents (AddSheet); without it the sheet is not offered */
  add?: Omit<Parameters<typeof AddSheet>[0], 'onClose' | 'onCover' | 'tab'> & { tab?: AddTab }
  /** the selected piece's dock (SelectionDock), in place of the room's dock */
  selDock?: ReactNode
  /** "Gillar du förslaget?" in place of the room's dock */
  furnishStrip?: ReactNode
  /** the room has no furniture: the card with its two ways to begin */
  emptyRoom?: { name: string; empty?: string; onFurnish?: () => void; onAdd?: () => void } | null
  /** a piece on its way to another room: Byt rum asks "Vart ska fåtöljen?" and a card moves it there */
  carry?: { title: string; onGo: (floor: number, room: string) => void; onCancel: () => void } | null
  /** the height of the dock of a selected piece (px), so the plan and the pod stand above it */
  dockH?: number
  settings: Omit<SettingsProps, 'onClose' | 'onCover'>
  tip: { id: TipId; piece?: string; pron?: 'den' | 'det' } | null
  onTipDone: (id: TipId) => void
  comparing: boolean
  onCompareOff: () => void
  measuring: boolean
  onMeasureDone: () => void
  credits?: ReactNode
  /** "Visa hela rummet": offered after she turned or zoomed most of the room out of the picture */
  wholeOffer?: boolean
  onWholeOffer?: () => void
  /** the quiet "Sparat" after the first change of a visit */
  savedPlate?: boolean
  /** how much of the right edge a sheet covers, in px: the pod and the room's name move beside it */
  coverRight?: number
  /** how much of the bottom a sheet covers in portrait, in px */
  coverBottom?: number
  /** the message of the moment (with its Ångra): laid over the chrome, in the part of the picture left free */
  toast?: ReactNode
  /** the paint dock (Måla rummet, or Måla huset outside) in place of the dock (house/PaintDock) */
  paintDock?: ReactNode
  /** the walk's own buttons, tip and plate (house/WalkChrome) */
  walkChrome?: ReactNode
  /** while walking: where she stands, for the plan's dot, and a room on the plan walks her there */
  walker?: { p: [number, number]; heading: number; floor: number; room: string | null } | null
  onWalkTo?: (floor: number, room: string) => void
  /** the room in focus is the terrace (a place outside): its heading says "ute" and there is no plan */
  outdoor?: boolean
  /** "Som på bilderna" and "Tomt hus", at the foot of the list in Hela huset */
  modes?: ReactNode
  /** laid over everything: a question that waits for an answer, a sheet of its own, a tip (features/studio/own) */
  overlay?: ReactNode
}

/** The list on the left in Hela huset (landscape) is this wide, from the edge, with a gap. */
const LIST_RIGHT = 24 + 320 + 12
/** In a room, the plan on the left and the view pod on the right reach this far in from the edges. */
const PLAN_RIGHT = 24 + 226 + 12, POD_LEFT = 24 + 190 + 12
/** The plan's height in portrait (with its tabs and its line), and where it stands. */
const PLAN_H = 262

/**
 * Where the message of the moment goes: never under the list, a sheet, the plan or the pod, and
 * never under a finger at the edge. Beside a sheet on the right it goes up under the room's name;
 * above a sheet from the bottom; in Hela huset beside the list; in a room between the plan and the
 * pod (in portrait above them).
 */
function toastZone(p: HouseChromeProps, portrait: boolean): CSSProperties {
  const at = (o: { l?: number; r?: number; top?: string; bottom?: string }): CSSProperties => ({ left: `${o.l ?? 16}px`, right: `${o.r ?? 16}px`, top: o.top ?? 'auto', bottom: o.bottom ?? 'auto' })
  if (p.welcome) return at({ top: '104px' })
  if (p.sheet && !portrait && p.coverRight) return at({ r: p.coverRight + 16, top: '104px' })
  if (p.sheet && portrait && p.coverBottom) return at({ bottom: `${p.coverBottom + 12}px` })
  // painting: the message goes up under the heading, never over the walls, the floor or the door she just changed
  if (p.paintDock && (p.place === 'rum' || p.place === 'hus')) return portrait ? at({ top: `${TOP_CLEAR_PORTRAIT}px` }) : at({ l: p.place === 'rum' ? PLAN_RIGHT : 16, r: p.place === 'rum' ? POD_LEFT : 16, top: `${TOP_CLEAR}px` })
  if (p.place === 'hus') return portrait ? at({ bottom: 'calc(40% + 28px)' }) : at({ l: LIST_RIGHT, r: p.houseFloor != null ? POD_LEFT : 16, bottom: '40px' })
  const docked = p.selected || !!p.paintDock
  if (p.place === 'rum') return portrait ? at({ bottom: `calc(${docked ? 'var(--h-bottom) + var(--dock-h, 132px) + 20px' : 'var(--h-bottom) + 96px'} + ${PLAN_H}px)` }) : at({ l: PLAN_RIGHT, r: POD_LEFT, bottom: p.emptyRoom && !docked && !p.furnishStrip ? '220px' : '132px' })
  return at({ bottom: '132px' })
}

/** The gap kept between the message and the bar of a selected piece. */
const BAR_GAP = 12

/**
 * How far the message has to move to stay clear of the bar of the selected piece (`.ctxbar`, laid
 * out by the studio, not here): up above the bar when the bar is in the lower half, down under it
 * when the bar is at the top. Measured, since the bar wraps to two rows when it needs to.
 */
function useClearOfBar(on: boolean, top: boolean, zone: RefObject<HTMLDivElement | null>) {
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    if (!on) { setShift(0); return }
    let raf = 0, last = 0
    const check = () => {
      const msg = zone.current?.firstElementChild as HTMLElement | null | undefined, bar = document.querySelector<HTMLElement>('#sel-dock, #paint-dock, #outside-dock, .ctxbar.docked')
      let need = 0
      if (msg && bar && bar.getClientRects().length > 0) {
        const r = msg.getBoundingClientRect(), br = bar.getBoundingClientRect()
        // where the message would be without the shift
        const t = top ? r.top - last : r.top + last, b = t + r.height
        const across = br.left < r.right && br.right > r.left
        const meets = br.top < b + BAR_GAP && br.bottom > t - BAR_GAP
        // a message at the bottom goes up over the bar; one at the top goes down under it (never by
        // more than a third of the screen: then the bar is not where the message is)
        if (across && meets) need = top ? br.bottom + BAR_GAP - t : b - (br.top - BAR_GAP)
        if (need > window.innerHeight / 3) need = 0
      }
      need = Math.max(0, Math.round(need))
      if (need !== last) { last = need; setShift(need) }
      raf = requestAnimationFrame(check)
    }
    check()
    return () => cancelAnimationFrame(raf)
  }, [on, top, zone])
  return shift
}

export interface ScreenRect { l: number; t: number; r: number; b: number }
/** Where a message goes when it would cover the piece she works on: under the top bar (px from the top). */
const TOP_CLEAR = 104, TOP_CLEAR_PORTRAIT = 152
const areaOf = (a: ScreenRect, c: ScreenRect) => Math.max(0, Math.min(a.r, c.r) - Math.max(a.l, c.l)) * Math.max(0, Math.min(a.b, c.b) - Math.max(a.t, c.t))

/**
 * Whether the message, low in the picture where it usually is, would cover the selected piece (or
 * its disc): then it goes up under the top bar, unless it would cover more of the piece there.
 * Measured every frame while both are there (the room turns, the piece is dragged); where the
 * message's foot is when low is read from the zone while it is low, and remembered while it is up.
 */
function useOutOfTheWay(on: boolean, avoid: (() => ScreenRect | null) | undefined, zone: RefObject<HTMLDivElement | null>, topPx: number) {
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    if (!on || !avoid) { setUp(false); return }
    let raf = 0, last = false, line: number | null = null
    const check = () => {
      const z = zone.current, msg = z?.firstElementChild as HTMLElement | null | undefined
      const a = avoid()
      if (z && !last) line = z.getBoundingClientRect().top
      let want = last
      if (msg && a && line != null) {
        const r = msg.getBoundingClientRect()
        const host = (z!.offsetParent as HTMLElement | null)?.getBoundingClientRect()
        const pad = 8, box = { l: a.l - pad, t: a.t - pad, r: a.r + pad, b: a.b + pad }
        const low = areaOf({ l: r.left, r: r.right, t: line - r.height, b: line }, box)
        const topY = (host?.top ?? 0) + topPx
        const high = areaOf({ l: r.left, r: r.right, t: topY, b: topY + r.height }, box)
        want = low > 0 && high < low
      }
      if (want !== last) { last = want; setUp(want) }
      raf = requestAnimationFrame(check)
    }
    check()
    return () => cancelAnimationFrame(raf)
  }, [on, avoid, zone, topPx])
  return up
}

function ToastZone({ p, portrait }: { p: HouseChromeProps; portrait: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const base = toastZone(p, portrait)
  const topPx = portrait ? TOP_CLEAR_PORTRAIT : TOP_CLEAR
  const watch = !!p.toast && p.selected && p.place === 'rum' && base.top === 'auto'
  const up = useOutOfTheWay(watch, p.avoid, ref, topPx)
  const style: CSSProperties = up ? { ...base, top: `${topPx}px`, bottom: 'auto' } : base
  const top = style.top !== 'auto'
  const shift = useClearOfBar(!!p.toast && (p.selected || !!p.paintDock), top, ref)
  if (!p.toast) return null
  const moved: CSSProperties = !shift ? style : top ? { ...style, top: `calc(${style.top} + ${shift}px)` } : { ...style, bottom: `calc(${style.bottom} + ${shift}px)` }
  return <div ref={ref} className={hs.toastZone} data-at={top ? 'top' : 'bottom'} data-moved={up ? 'up' : undefined} style={moved}>{p.toast}</div>
}

export function HouseChrome(p: HouseChromeProps) {
  const { b, focus, place } = p
  const portrait = isPortrait()
  const close = () => p.setSheet(null)
  const inRoom = place === 'rum' && !!focus
  const walking = place === 'ga'
  const bottomSheet = portrait && !!p.sheet
  const roomName = focus ? displayName(b, focus.floor, focus.room) : ''
  const sub = focus ? (p.topView ? `Du ser ${roomInSentence(focus.room)} ovanifrån` : p.outdoor ? 'ute vid huset' : floorLine(b, focus.floor)) : ''
  const docked = p.selected || !!p.paintDock

  if (p.welcome) {
    return (
      <div className={`${hs.chrome} houseChrome${p.large ? ` ${hs.large}` : ''}`} data-chrome="welcome">
        <Welcome onOpen={p.onWelcome} />
        {p.credits && <div className={hs.credits}>{p.credits}</div>}
        <ToastZone p={p} portrait={portrait} />
      </div>
    )
  }
  return (
    <div className={`${hs.chrome} houseChrome${p.large ? ` ${hs.large}` : ''}`} data-chrome={place} data-sel={docked || undefined} data-cover={p.coverRight ? 'right' : undefined}
      style={p.coverRight || p.dockH ? { ...(p.coverRight ? { ['--cover-r' as string]: `${p.coverRight}px` } : {}), ...(p.dockH ? { ['--dock-h' as string]: `${p.dockH}px` } : {}) } : undefined}>
      {place === 'hus' && p.houseFloor != null && !p.flying && <NamePlates b={b} floor={p.houseFloor} onRoom={(fi, r) => p.goRoom(fi, r, 'list')} lit={p.plateLit} />}
      <TopBar
        back={walking ? 'walk' : inRoom ? 'hus' : null} onBack={walking ? p.onWalkExit : p.onHouse}
        title={inRoom ? roomName : walking ? p.walkTitle : undefined} sub={inRoom ? sub : undefined}
        canUndo={p.canUndo} canRedo={p.canRedo} onUndo={p.onUndo} onRedo={p.onRedo}
        onRooms={inRoom ? () => p.setSheet('rooms') : undefined} onSettings={() => p.setSheet('settings')} touch={p.touch} />
      {p.comparing && (
        <div className={`${hs.banner} ${hs.plateBox}`} role="status" id="compare-banner">
          <span>Du ser huset som det är i dag.</span>
          <button type="button" id="compare-off" className={`${hs.btn} ${hs.olive}`} onClick={p.onCompareOff}>Tillbaka till min idé</button>
        </div>
      )}
      {p.measuring && (
        <div className={`${hs.measure} ${hs.plateBox}`} role="status" id="measure-plate">
          <span>{p.touch ? 'Du mäter. Tryck på två punkter. Tryck på Klar när du är klar.' : 'Du mäter. Klicka på två punkter. Klicka på Klar när du är klar.'}</span>
          <button type="button" id="measure-done" className={`${hs.btn} ${hs.olive}`} onClick={p.onMeasureDone}>Klar</button>
        </div>
      )}
      {place === 'hus' && !(portrait && p.sheet) && !p.paintDock && (
        <HouseList b={b} title={p.title} tab={p.tab} onTab={p.onTab} lit={p.lit} count={p.count} empty={p.empty}
          onRoom={(fi, r) => p.goRoom(fi, r, 'list')} onHover={p.onPlateLit} views={p.views} onView={p.onView} outside={p.outside} onUte={p.onUte}
          onFurnishAll={p.onFurnishAll} canFurnish={p.canFurnish} moreToFurnish={p.moreToFurnish} onWalk={p.onWalkHouse} onPaintOutside={p.onPaintOutside} modes={p.modes} />
      )}
      {inRoom && !bottomSheet && !p.outdoor && <PlanInset b={b} focus={focus} sector={p.sector} onGo={(fi, r) => p.goRoom(fi, r, 'plan')} />}
      {/* outside every room (the terrace, the garden) there is no plan: she is not in the house */}
      {walking && p.walker?.room && !bottomSheet && <PlanInset b={b} focus={{ floor: p.walker.floor, room: p.walker.room }} walker={p.walker} onGo={(fi, r) => p.onWalkTo?.(fi, r)} width={portrait ? 150 : 170} height={portrait ? 108 : 122} />}
      {walking && !p.sheet && p.walkChrome}
      {((inRoom) || (place === 'hus' && p.houseFloor != null && !portrait)) && !bottomSheet && (
        <ViewPod onTurn={p.onTurn} onZoom={p.onZoom} top={inRoom ? p.topView : undefined} onTop={inRoom ? p.onTop : undefined} />
      )}
      {inRoom && !p.selected && !p.sheet && !p.furnishStrip && !p.paintDock && <Dock onAdd={p.onAdd} onPaint={p.onPaint} onWalk={p.onWalkHere} />}
      {inRoom && !p.selected && !p.sheet && !p.paintDock && p.furnishStrip}
      {inRoom && !p.selected && !p.sheet && !p.furnishStrip && !p.paintDock && p.emptyRoom && !p.comparing && !p.measuring && <EmptyRoom {...p.emptyRoom} />}
      {!p.selected && !p.sheet && p.paintDock}
      {/* in portrait "Vart ska ...?" fills the screen from below: the piece's dock would sit over the top bar's Ångra */}
      {inRoom && !(bottomSheet && p.sheet === 'rooms') && p.selDock}
      {p.tip && !p.sheet && <Tip id={p.tip.id} piece={p.tip.piece} pron={p.tip.pron} onDone={() => p.onTipDone(p.tip!.id)} />}
      {!p.sheet && p.credits && <div className={hs.credits}>{p.credits}</div>}
      {inRoom && p.wholeOffer && !p.sheet && !p.comparing && !p.measuring && <button type="button" id="room-whole-plate" className={`${hs.btn} ${hs.wholeRoom}`} onClick={p.onWholeOffer}>Visa hela rummet</button>}
      {p.savedPlate && <div className={`${hs.saved} ${hs.plateBox}`} role="status" id="saved-plate">Sparat</div>}

      {p.sheet === 'add' && p.add && <AddSheet {...p.add} onClose={close} onCover={p.onCover} />}
      {p.sheet === 'rooms' && p.carry && (
        <RoomSwitch b={b} focus={focus} count={p.count} title={p.carry.title} outside={[]} onUte={() => {}}
          onGo={(fi, r) => { const c = p.carry!; close(); c.onGo(fi, r) }} onWhole={() => { p.carry!.onCancel(); close() }} onClose={() => { p.carry!.onCancel(); close() }} onCover={p.onCover} carrying />
      )}
      {p.sheet === 'rooms' && !p.carry && (
        <RoomSwitch b={b} focus={focus} count={p.count} onGo={(fi, r) => { close(); p.goRoom(fi, r, 'list') }} outside={p.outside} onUte={n => { close(); p.onUte(n) }}
          onWhole={() => { close(); p.onWhole() }} onClose={close} onCover={p.onCover} />
      )}
      {p.sheet === 'settings' && <SettingsSheet {...p.settings} onClose={close} onCover={p.onCover} />}
      <ToastZone p={p} portrait={portrait} />
      {p.overlay}
    </div>
  )
}
