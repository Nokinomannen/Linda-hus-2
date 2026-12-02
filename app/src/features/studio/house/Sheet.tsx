// A sheet over the picture: on the right in landscape and on a laptop, from the bottom in portrait.
// It traps the keyboard's focus while open, closes on Esc and on its own Stäng, and reports what it
// covers so the room slides into the part of the picture left free (the lens shift). The picture
// itself stays live beside it: the room can still be turned.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Icon } from '../../../engine/ui'
import hs from './house.module.css'

export interface Cover { side: 'right' | 'bottom'; px: number }

export const isPortrait = () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth

export function Sheet({ id, title, onClose, children, width = 420, height = 0.55, onCover, head, outsideCloses = false }: {
  id: string
  title: string
  onClose: () => void
  /** a press anywhere outside the sheet closes it (and does what it pressed: a floor tab, a view, the picture) */
  outsideCloses?: boolean
  children: ReactNode
  /** its width on the right, in px */
  width?: number
  /** its height from the bottom in portrait, as a share of the screen */
  height?: number
  /** what it covers, measured once it is laid out (null when it closes) */
  onCover?: (c: Cover | null) => void
  /** more in its head, after the title (tabs) */
  head?: ReactNode
}) {
  const el = useRef<HTMLDivElement>(null)
  const portrait = isPortrait()
  const cover = useRef(onCover)
  cover.current = onCover
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const e = el.current
    if (!e) return
    // measured from its layout box, not its painted one: the sheet slides in (a transform), and a
    // measure taken during the slide would leave the room's bar and the pod partly under it
    const report = () => {
      const host = e.offsetParent as HTMLElement | null
      if (!host) return
      cover.current?.(isPortrait() ? { side: 'bottom', px: Math.round(host.clientHeight - e.offsetTop) } : { side: 'right', px: Math.round(host.clientWidth - e.offsetLeft) })
    }
    report()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(report)
    ro?.observe(e)
    return () => { ro?.disconnect(); cover.current?.(null) }
  }, [])

  useEffect(() => {
    if (!outsideCloses) return
    const down = (ev: PointerEvent) => {
      const t = ev.target as Node | null
      // (a question asked over the sheet, or a message, is not outside it)
      if (!t || el.current?.contains(t) || (t as HTMLElement).closest?.('[role="dialog"], [role="alertdialog"], [role="status"]')) return
      close.current()
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [outsideCloses])

  // the keyboard stays in the sheet; Esc closes it; focus goes back where it was
  useEffect(() => {
    const e = el.current
    const before = document.activeElement as HTMLElement | null
    e?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); close.current(); return }
      if (ev.key !== 'Tab' || !e) return
      const all = [...e.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"]), summary')].filter(x => x.offsetParent !== null)
      if (!all.length) return
      const first = all[0], last = all[all.length - 1]
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus() }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('keydown', key, true); if (before && document.contains(before)) before.focus?.({ preventScroll: true }) }
  }, [])

  // a pinch on the sheet never zooms the page (Safari)
  useEffect(() => {
    const e = el.current
    if (!e) return
    const stop = (ev: Event) => ev.preventDefault()
    e.addEventListener('gesturestart', stop)
    return () => e.removeEventListener('gesturestart', stop)
  }, [])

  return (
    <div ref={el} id={id} role="dialog" aria-modal="true" aria-label={title}
      className={`${hs.sheet} ${hs.plateBox} ${portrait ? hs.bottom : hs.right}`}
      style={portrait ? { ['--sheet-h' as string]: `${Math.round(height * 100)}%` } : { ['--sheet-w' as string]: `${width}px` }}>
      <div className={hs.sheetHead}>
        <h2>{title}</h2>
        <button type="button" className={hs.btn} onClick={onClose} data-autofocus id={`${id}-close`}><Icon name="stang" /><span>Stäng</span></button>
      </div>
      {head}
      <div className={hs.sheetBody} data-sheet-body>{children}</div>
    </div>
  )
}
