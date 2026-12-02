// Small pieces of the 3D page's surface: line icons, the first-visit guide, a short message that
// fades out and the catalogue entries. Plain SVG and DOM, no canvas.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const PATHS: Record<string, ReactNode> = {
  titta: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  mobel: <><path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3" /><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2z" /><path d="M5 18v2M19 18v2" /></>,
  trad: <><path d="M12 22v-7" /><path d="M12 2a6 6 0 0 0-5.2 9A4.6 4.6 0 0 0 9 18h6a4.6 4.6 0 0 0 2.2-7A6 6 0 0 0 12 2z" /></>,
  farg: <><path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.4 17 3 12 3z" /><circle cx="7.5" cy="11" r="1.2" fill="currentColor" /><circle cx="10" cy="7.2" r="1.2" fill="currentColor" /><circle cx="14.5" cy="7.2" r="1.2" fill="currentColor" /><circle cx="17" cy="11" r="1.2" fill="currentColor" /></>,
  fler: <><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  bild: <><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H7l2-2.5h6L17 6h1.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" /><circle cx="12" cy="12.5" r="3.8" /></>,
  ga: <><circle cx="13" cy="4.5" r="2" /><path d="m9 21 2.2-6.5L14 17v4" /><path d="M7 12.5 9.5 8.5h4l2.5 4 2.5 1" /><path d="m11.2 14.5 1-6" /></>,
  ut: <><path d="M10 4H5v16h5" /><path d="m15 8 4 4-4 4" /><path d="M19 12H9" /></>,
  snett: <><path d="M3 10.5 12 4l9 6.5V20H3z" /><path d="M9.5 20v-6h5v6" /></>,
  gata: <><path d="M5 21 9.5 3M19 21 14.5 3" /><path d="M12 6v2.5M12 12v2.5M12 18v2" /></>,
  tradgard: <><path d="M3 20h18" /><path d="M7 20v-4" /><circle cx="7" cy="12.5" r="3.5" /><path d="M13 20v-6l4-3 4 3v6" /></>,
  baksida: <><path d="M21 10.5 12 4l-9 6.5V20h18z" /><path d="M6 13h4v3H6z" /><path d="M14 13h4v3h-4z" /></>,
  tomt: <><path d="M4 4h16v16H4z" /><path d="M8 8h6v5H8z" /><path d="M4 16h5" strokeDasharray="2 2" /></>,
  plan: <><path d="M4 4h16v16H4z" /><path d="M4 11h7v9" /><path d="M11 14h9" /><path d="M14 4v7" /></>,
  rum: <><path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z" /><circle cx="12" cy="10.5" r="2.2" /></>,
  sol: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></>,
  morgon: <><path d="M3 18h18M5.5 21h13" /><path d="M7 18a5 5 0 0 1 10 0" /><path d="M12 3v4M9.5 5.5 12 3l2.5 2.5M4.6 10.6l1.6 1.2M19.4 10.6l-1.6 1.2" /></>,
  kvall: <><path d="M3 18h18M5.5 21h13" /><path d="M7 18a5 5 0 0 1 10 0" /><path d="M12 3v4M9.5 4.5 12 7l2.5-2.5M4.6 10.6l1.6 1.2M19.4 10.6l-1.6 1.2" /></>,
  natt: <><path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a6.8 6.8 0 0 0 10 10z" /></>,
  fokus: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" /></>,
  vridV: <><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" /><path d="M3.5 3.5v5h5" /></>,
  vridH: <><path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1l2.6 2.6" /><path d="M20.5 3.5v5h-5" /></>,
  kopia: <><rect x="8.5" y="8.5" width="12" height="12" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  bort: <><path d="M4 7h16" /><path d="M9.5 7V4.5h5V7" /><path d="m6 7 1 13h10l1-13" /><path d="M10 11v5.5M14 11v5.5" /></>,
  flytta: <><path d="M12 2.5v19M2.5 12h19" /><path d="m9 5.5 3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3" /></>,
  hjalp: <><circle cx="12" cy="12" r="9.5" /><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .9-1 1.6v.6" /><circle cx="12" cy="17" r=".6" fill="currentColor" /></>,
  hem: <><path d="m3 11 9-8 9 8" /><path d="M5.5 9.5V20h13V9.5" /></>,
  mat: <><path d="M3 16.5 16.5 3l4.5 4.5L7.5 21z" /><path d="m7 12.5 2 2M10 9.5l2 2M13 6.5l2 2" /></>,
  vagg: <><path d="M3 5h18v14H3z" /><path d="M3 12h18M9 5v7M15 12v7" /></>,
  jamfor: <><path d="M12 3v18" /><path d="M4.5 6.5h4.5v11H4.5z" /><path d="M15 6.5h4.5v11H15z" strokeDasharray="2 1.6" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  sok: <><circle cx="10.5" cy="10.5" r="6" /><path d="m20 20-5-5" /></>,
  klar: <><path d="m5 12.5 4.5 4.5L19 7" /></>,
  stang: <><path d="M6 6l12 12M18 6 6 18" /></>,
  dorr: <><path d="M6 21V3h12v18" /><path d="M3 21h18" /><circle cx="14.5" cy="12" r=".8" fill="currentColor" /></>,
  ide: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" /></>,
}

export type IconName = keyof typeof PATHS

/** A 24 × 24 line icon in the current text colour. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}

// ---------- pointer and screen ----------
/** Whether a media query matches, followed live (a touch iPad with a trackpad changes its answer). */
export function useMedia(query: string): boolean {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
  const [on, setOn] = useState(get)
  useEffect(() => {
    const m = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined
    if (!m) return
    const change = () => setOn(m.matches)
    change()
    m.addEventListener?.('change', change)
    return () => m.removeEventListener?.('change', change)
  }, [query])
  return on
}

/** A finger rather than a mouse: words for fingers and no key names. */
export const useCoarsePointer = () => useMedia('(pointer: coarse)')

// ---------- first visit ----------
const GUIDE_KEY = 'planvy:3d-guide-v1'
export function guideSeen() { try { return localStorage.getItem(GUIDE_KEY) === '1' } catch { return false } }
function markSeen() { try { localStorage.setItem(GUIDE_KEY, '1') } catch { /* not remembered: shown again next visit */ } }

export interface GuideProps {
  onClose: () => void
  /** where the ideas are kept, as StudioProps.persistence: the card says they are saved only when they are */
  persistence?: 'shared' | 'device' | null
  /** the gift build of one house: "Som det ser ut i dag" stays as it is */
  house?: boolean
  /** the name of the button that starts the walk; by default read from the page (#walk-go) */
  walkLabel?: string
}

/** The words the save sentence of the second card uses, or nothing where the studio does not know. */
function savedText(p: GuideProps['persistence']) {
  if (p === 'shared') return 'Dina idéer sparas, och alla som öppnar sidan ser dem.'
  if (p === 'device') return 'Dina idéer sparas på den här enheten.'
  if (p === null) return 'Det du ändrar sparas inte när du stänger sidan.'
  return ''
}

/** Where the always-there Ångra sits: the one on the picture, else the one in the bar above it. */
function undoRect(): DOMRect | null {
  for (const id of ['canvas-undo', 'undo']) {
    const r = document.getElementById(id)?.getBoundingClientRect()
    if (r && r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth) return r
  }
  return null
}

/** A small label under the Ångra button with an arrow up to it, while the guide is open. */
function UndoPointer() {
  const [r, setR] = useState<DOMRect | null>(null)
  useEffect(() => {
    let raf = 0
    const update = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setR(undoRect())) }
    update()
    // the page may still be settling (fonts, the panel): look again a little later
    const t = setTimeout(update, 400)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { cancelAnimationFrame(raf); clearTimeout(t); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [])
  if (!r) return null
  const left = Math.max(8, Math.min(window.innerWidth - 220, r.left))
  return createPortal(
    <div className="undo-pointer" aria-hidden="true" style={{ position: 'fixed', left, top: r.bottom + 6, zIndex: 70, pointerEvents: 'none', display: 'grid', justifyItems: 'start', gap: 2 }}>
      <svg width="22" height="18" viewBox="0 0 22 18" style={{ marginLeft: Math.max(4, Math.min(r.width / 2 - 11 + (r.left - left), 180)) }}>
        <path d="M11 2v15M4 9l7-7 7 7" fill="none" style={{ stroke: 'var(--surface, #fff)' }} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11 2v15M4 9l7-7 7 7" fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span style={{ padding: '6px 12px', borderRadius: 999, background: 'var(--accent)', color: 'var(--on-accent)', font: '600 14px/1.3 system-ui, sans-serif', boxShadow: '0 6px 18px rgb(0 0 0 / 0.25)', whiteSpace: 'nowrap' }}>Ångra finns alltid här</span>
    </div>,
    document.body,
  )
}

/**
 * Two short cards on the first visit, reopened from Fler verktyg: how to look round, and what a
 * tap does. An arrow shows where Ångra is. On a small screen the cards sit at the bottom edge of
 * the screen, so their buttons are always in view.
 */
export function Guide({ onClose, persistence, house, walkLabel }: GuideProps) {
  const touch = useCoarsePointer()
  const narrow = useMedia('(max-width: 600px), (max-height: 500px)')
  const [walk, setWalk] = useState(walkLabel ?? '')
  useEffect(() => { setWalk(walkLabel ?? document.getElementById('walk-go')?.textContent?.trim() ?? '') }, [walkLabel])
  const [i, setI] = useState(0)
  const walkText = walk ? ` ${touch ? 'Tryck' : 'Klicka'} på ${walk} för att gå runt som om du var där.` : ''
  const cards: { icon: IconName; title: string; text: string }[] = [
    {
      icon: 'titta',
      title: 'Dra för att titta runt',
      text: (touch ? 'Dra med ett finger för att snurra runt huset och nyp med två fingrar för att zooma.' : 'Dra med musen för att snurra runt huset och rulla för att zooma.') + walkText,
    },
    {
      icon: 'mobel',
      title: 'Tryck på en möbel eller en vägg',
      text: [
        'Då kommer knappar fram för att flytta, vrida, byta färg eller ta bort. Möblera och Färger finns längst upp.',
        house ? 'Det du ändrar blir en egen idé, och huset som det ser ut i dag finns kvar.' : '',
        savedText(persistence),
      ].filter(Boolean).join(' '),
    },
  ]
  const c = cards[i]
  const close = () => { markSeen(); onClose() }
  const node = (
    <div className={`guide3d${narrow ? ' narrow' : ''}`} role="dialog" aria-label="Kom igång"
      style={narrow ? { position: 'fixed', left: 0, right: 0, bottom: 0, top: 'auto', transform: 'none', width: 'auto', zIndex: 60 } : undefined}>
      <div className="card3d" style={narrow ? { borderRadius: '16px 16px 0 0', paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' } : undefined}>
        <span className="gicon"><Icon name={c.icon} size={28} /></span>
        <h3>{c.title}</h3>
        <p>{c.text}</p>
        <div className="dots" aria-hidden="true">{cards.map((_, k) => <span key={k} className={k === i ? 'on' : ''} />)}</div>
        <div className="gbtns">
          <button className="linkish" onClick={close}>Hoppa över</button>
          {i > 0 && <button onClick={() => setI(i - 1)}>Tillbaka</button>}
          {i < cards.length - 1 ? <button className="primary" onClick={() => setI(i + 1)}>Nästa</button> : <button className="primary" onClick={close}>Börja</button>}
        </div>
      </div>
      <UndoPointer />
    </div>
  )
  return narrow ? createPortal(node, document.body) : node
}

/**
 * A short message over the view that goes away by itself. `action` adds a button (for example
 * Ångra); `ms` is how long it stays: 3200 by default, 6000 with a button, so there is time to press it.
 */
export function Toast({ text, onDone, action, more, sticky = false, ms = action ? 6000 : 3200 }: {
  text: string; onDone: () => void; action?: { label: string; run: () => void; id?: string }; ms?: number
  /** a second button, before `action` (the house build: "Flytta den till en ledig plats" before Ångra) */
  more?: { label: string; run: () => void; id?: string }
  /** stays until the page takes it away (it fades in, and never out by itself) */
  sticky?: boolean
}) {
  // the page renders often (walking reports several times a second): only a new text restarts the clock
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => { if (sticky) return; const t = setTimeout(() => done.current(), ms); return () => clearTimeout(t) }, [text, ms, sticky])
  return (
    <div className={`toast3d${sticky ? ' sticky' : ''}`} role="status" style={ms === 3200 || sticky ? undefined : { animationDuration: `${ms}ms` }}>
      {text}
      {more && <button type="button" id={more.id} className="toast-action" onClick={() => { more.run(); done.current() }}>{more.label}</button>}
      {action && <button type="button" id={action.id} className="toast-action" onClick={() => { action.run(); done.current() }}>{action.label}</button>}
    </div>
  )
}

// ---------- the catalogues ----------
/** A thing's footprint seen from above, fitted in a small box: its proportions at a glance. */
export function Footprint({ size, shape }: { size: [number, number]; shape?: 'round' | 'line' | 'area' | 'box' }) {
  const W = 30, H = 22
  if (shape === 'line') return <svg className="fp" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d="M3 17 L12 6 L20 14 L27 5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></svg>
  if (shape === 'area') return <svg className="fp" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d="M4 18 L6 5 L19 3 L27 11 L22 19 Z" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" /></svg>
  const [w, d] = [Math.max(0.05, size[0]), Math.max(0.05, size[1])]
  const k = Math.min((W - 4) / w, (H - 4) / d)
  const rw = Math.max(3, w * k), rd = Math.max(3, d * k)
  return (
    <svg className="fp" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {shape === 'round'
        ? <ellipse cx={W / 2} cy={H / 2} rx={rw / 2} ry={rd / 2} fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.4} />
        : <rect x={(W - rw) / 2} y={(H - rd) / 2} width={rw} height={rd} rx={1.5} fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.4} />}
    </svg>
  )
}

const cm = (m: number) => `${Math.round(m * 100)}`

/**
 * One entry of a catalogue: its footprint, name and size. A click adds it; with a mouse it can be
 * dragged into the view (HTML drag and drop, `mime`), with a finger by dragging sideways out of the
 * list (the list itself still scrolls up and down). `onDropAt` gets the screen point it was let go at.
 */
export function CatalogueItem({ type, label, size, shape, mime, active, onAdd, onDropAt, title }: {
  type: string; label: string; size: [number, number]; shape?: 'round' | 'line' | 'area' | 'box'; mime: string; active?: boolean
  onAdd: () => void; onDropAt?: (type: string, x: number, y: number) => void; title?: string
}) {
  const dims = shape === 'line' || shape === 'area' ? 'rita' : `${cm(size[0])} × ${cm(size[1])}`
  const startTouch = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' || !onDropAt) return
    const btn = e.currentTarget
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId
    let ghost: HTMLDivElement | null = null
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      const dx = ev.clientX - x0, dy = ev.clientY - y0
      if (!ghost) {
        // sideways out of the list: a drag; up and down is the list scrolling
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.2) return
        ghost = document.createElement('div')
        ghost.className = 'dragghost'
        ghost.textContent = label
        document.body.appendChild(ghost)
        try { btn.setPointerCapture(id) } catch { /* not capturable */ }
      }
      ev.preventDefault()
      ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.viewer .canvas')
      ghost.classList.toggle('over', !!over)
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!ghost) return
      ghost.remove()
      // the click after a drag is not an "add here"
      const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }
      btn.addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => btn.removeEventListener('click', stop, { capture: true }), 400)
      if (ev.type === 'pointerup' && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.viewer .canvas')) onDropAt(type, ev.clientX, ev.clientY)
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  return (
    <button className={`catitem${active ? ' on' : ''}`} draggable={!!onDropAt}
      onDragStart={e => { e.dataTransfer.setData(mime, type); e.dataTransfer.effectAllowed = 'copy' }}
      onPointerDown={startTouch} onClick={onAdd} title={title ?? (onDropAt ? 'Tryck för att lägga till, eller dra in i bilden' : 'Tryck för att lägga till')}>
      <Footprint size={size} shape={shape} />
      <span className="catname">{label}</span>
      <span className="catdims">{dims}</span>
    </button>
  )
}
