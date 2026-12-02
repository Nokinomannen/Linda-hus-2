// Small layout pieces shared by every page. No data imports.
import { useState, type ReactNode } from 'react'

export function Card({ title, children, wide }: { title?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`card${wide ? ' wide' : ''}`}>
      {title && <h2>{title}</h2>}
      {children}
    </section>
  )
}

export function Stat({ label, value, sub }: { label: string; value: string; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

/** One line that opens to show details: the main building block of every list. */
export function Row({ title, meta, badges, children, open }: { title: ReactNode; meta?: ReactNode; badges?: ReactNode; children?: ReactNode; open?: boolean }) {
  // `open` only says how the row starts; after that it is the reader's, so a row does not snap shut
  // when its content changes (deciding a choice that started open)
  const [startOpen] = useState(open)
  if (!children) {
    return (
      <div className="row-item">
        <div className="row-head"><span className="row-title">{badges}{title}</span>{meta && <span className="row-meta">{meta}</span>}</div>
      </div>
    )
  }
  return (
    <details className="row-item" open={startOpen}>
      <summary className="row-head"><span className="row-title">{badges}{title}</span>{meta && <span className="row-meta">{meta}</span>}</summary>
      <div className="row-body">{children}</div>
    </details>
  )
}

/** Page heading with a one-sentence explanation of what the page is for. */
export function PageHead({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pagehead">
      <h1>{title}</h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </header>
  )
}

/** Colour of a tile or section: sea for neutral, coral for urgent, sun for pending, pine for fine. */
export type Tone = 'sea' | 'coral' | 'sun' | 'pine' | 'plum' | 'grey'

/** Titled group of rows. */
export function Section({ title, count, note, tone, children }: { title: string; count?: number; note?: ReactNode; tone?: Tone; children: ReactNode }) {
  return (
    <section className={tone ? `section t-${tone}` : 'section'}>
      <h2>{title}{count != null && <span className="count">{count}</span>}</h2>
      {note && <p className="muted">{note}</p>}
      <div className="rows">{children}</div>
    </section>
  )
}

/** Segmented tabs inside a page. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}{t.count != null && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
