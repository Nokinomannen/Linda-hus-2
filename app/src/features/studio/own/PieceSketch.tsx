// A custom piece drawn in its true proportions: a small line drawing seen from the front and a
// little from above and from the right, with its three measures written on it and a person of
// 170 cm beside it, so 60 cm and 260 cm do not look alike. It follows every press of plus and
// minus. An SVG, not a second 3D picture: nothing to load and nothing to wait for.
import type { PieceKind } from '../../../core/import'
import os from './own.module.css'

type Box = { x: [number, number]; y: [number, number]; z: [number, number]; tone?: number; line?: 'doors' | 'shelves' }

// depth goes up and to the right at 35°, at 45 % of its length (a cabinet projection: the front keeps its shape)
const KX = Math.cos((35 * Math.PI) / 180) * 0.45, KY = Math.sin((35 * Math.PI) / 180) * 0.45
const px = (x: number, z: number) => x + z * KX
const py = (y: number, z: number) => -(y + z * KY)

/** The boxes of a kind, far ones first. x across the width from 0, y up, z from the front (0) back (d). cm. */
function boxes(kind: PieceKind, w: number, d: number, h: number): Box[] {
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  if (kind === 'soffa' || kind === 'fatolj') {
    const arm = c(w * 0.1, 4, 22), back = c(d * 0.24, 3, 26), seat = h * 0.52, armH = Math.min(h, seat + c(h * 0.2, 2, 18))
    return [
      { x: [0, w], y: [0, h], z: [d - back, d] },
      { x: [0, arm], y: [0, armH], z: [0, d - back] },
      { x: [arm, w - arm], y: [0, seat], z: [0, d - back], tone: 0.06 },
      { x: [w - arm, w], y: [0, armH], z: [0, d - back] },
    ]
  }
  if (kind === 'sang') {
    const head = c(d * 0.04, 2, 8), base = h * 0.45
    return [
      { x: [0, w], y: [0, Math.max(h, 10)], z: [d - head, d] },
      { x: [0, w], y: [0, base], z: [0, d - head], tone: -0.08 },
      { x: [0, w], y: [base, h * 0.8], z: [0, d - head], tone: 0.1 },
    ]
  }
  if (kind === 'bord') {
    const t = c(h * 0.07, 2, 5), leg = c(Math.min(w, d) * 0.08, 2, 7)
    const at = (x0: number, z0: number): Box => ({ x: [x0, x0 + leg], y: [0, h - t], z: [z0, z0 + leg], tone: -0.06 })
    return [at(0, d - leg), at(w - leg, d - leg), at(0, 0), at(w - leg, 0), { x: [0, w], y: [h - t, h], z: [0, d] }]
  }
  if (kind === 'hylla') return [{ x: [0, w], y: [0, h], z: [0, d], line: 'shelves' }]
  if (kind === 'skap') return [{ x: [0, w], y: [0, h], z: [0, d], line: 'doors' }]
  return [{ x: [0, w], y: [0, h], z: [0, d] }]
}

const hexRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
/** A colour made lighter (k > 0) or darker (k < 0). */
function shade(hex: string, k: number): string {
  const v = /^#[0-9a-f]{6}$/i.test(hex) ? hexRgb(hex) : [179, 171, 158]
  const to = k > 0 ? 255 : 0, a = Math.abs(k)
  return `rgb(${v.map(c => Math.round(c + (to - c) * a)).join(' ')})`
}

const pts = (list: [number, number][]) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

export function PieceSketch({ kind, width, depth, height, colour }: { kind: PieceKind; width: number; depth: number; height: number; colour: string }) {
  const w = width, d = depth, h = height
  const PERSON = 170, GAP = Math.max(18, w * 0.08)
  // what has to fit: the piece, the person to its left, and the three measures round it
  const minX = -GAP - 48, maxX = px(w, d) + 8
  const minY = Math.min(py(h, d), -PERSON) - 8, maxY = 8
  const boxW = maxX - minX, boxH = maxY - minY
  // text and lines keep their size whatever the piece's: the drawing is scaled, the labels are not
  const VW = 320, VH = 190, PAD_B = 26, PAD_R = 58
  const k = Math.min((VW - PAD_R) / boxW, (VH - PAD_B) / boxH)
  const X = (x: number) => (x - minX) * k + 4
  const Y = (y: number) => (y - minY) * k + 4
  const P = (x: number, y: number, z: number): [number, number] => [X(px(x, z)), Y(py(y, z))]
  const stroke = 'var(--h-umber, #6b5d52)'
  const cm = (v: number) => `${Math.round(v)} cm`
  const faces = boxes(kind, w, d, h).map((b, i) => {
    const t = b.tone ?? 0
    const front = pts([P(b.x[0], b.y[0], b.z[0]), P(b.x[1], b.y[0], b.z[0]), P(b.x[1], b.y[1], b.z[0]), P(b.x[0], b.y[1], b.z[0])])
    const top = pts([P(b.x[0], b.y[1], b.z[0]), P(b.x[1], b.y[1], b.z[0]), P(b.x[1], b.y[1], b.z[1]), P(b.x[0], b.y[1], b.z[1])])
    const side = pts([P(b.x[1], b.y[0], b.z[0]), P(b.x[1], b.y[0], b.z[1]), P(b.x[1], b.y[1], b.z[1]), P(b.x[1], b.y[1], b.z[0])])
    const lines: [number, number, number, number][] = []
    if (b.line === 'shelves') {
      const n = Math.max(1, Math.min(12, Math.round(h / 35)))
      for (let j = 1; j < n; j++) { const y = (h * j) / n; const a = P(0, y, 0), c = P(w, y, 0); lines.push([a[0], a[1], c[0], c[1]]) }
    }
    if (b.line === 'doors') {
      const n = Math.max(1, Math.min(10, Math.round(w / 50)))
      for (let j = 1; j < n; j++) { const x = (w * j) / n; const a = P(x, h * 0.06, 0), c = P(x, h, 0); lines.push([a[0], a[1], c[0], c[1]]) }
    }
    return (
      <g key={i} stroke={stroke} strokeWidth={1.2} strokeLinejoin="round">
        <polygon points={top} fill={shade(colour, 0.22 + t)} />
        <polygon points={side} fill={shade(colour, -0.16 + t)} />
        <polygon points={front} fill={t ? shade(colour, t) : colour} />
        {lines.map((l, j) => <line key={j} x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} strokeWidth={1} opacity={0.7} />)}
      </g>
    )
  })
  // the person: 170 cm, standing on the floor line to the left (a head, shoulders, and legs down to the floor)
  const cx = X(-GAP - 22), feet = Y(0), head = 11 * k
  const at = (dx: number, up: number) => `${(cx + dx * k).toFixed(1)},${(feet - up * k).toFixed(1)}`
  const body = `M${at(-9, 0)} L${at(-11, 82)} L${at(-19, 92)} L${at(-21, 138)} Q${at(-21, 146)} ${at(-12, 146)} L${at(12, 146)} Q${at(21, 146)} ${at(21, 138)} L${at(19, 92)} L${at(11, 82)} L${at(9, 0)} L${at(1.5, 0)} L${at(0, 78)} L${at(-1.5, 0)} Z`
  const ground = Y(0)
  const wA = P(0, 0, 0), wB = P(w, 0, 0), dB = P(w, 0, d), hT = P(w, h, d)
  const mid = (wA[0] + wB[0]) / 2
  return (
    <svg className={os.sketch} viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={`${cm(w)} bred, ${cm(d)} djup och ${cm(h)} hög, bredvid en människa på 170 cm`} data-sketch={`${Math.round(w)}x${Math.round(d)}x${Math.round(h)}`}>
      <line x1={4} y1={ground} x2={VW - 4} y2={ground} stroke={stroke} strokeWidth={1} opacity={0.35} />
      <g fill="none" stroke={stroke} strokeWidth={1.4} opacity={0.55} strokeLinecap="round">
        <circle cx={cx} cy={feet - PERSON * k + head} r={head} />
        <path d={body} strokeLinejoin="round" />
      </g>
      {faces}
      <g className={os.sketchText} fill="var(--h-ink, #2a2421)">
        {/* the width under the front, the depth after it under the floor line, the height beside the far corner */}
        <text x={mid} y={ground + 17} textAnchor="middle">{cm(w)}</text>
        <text x={Math.max(wB[0] + 8, mid + 34)} y={ground + 17} textAnchor="start" opacity={0.8}>{cm(d)} djup</text>
        <text x={dB[0] + 7} y={Math.min((dB[1] + hT[1]) / 2 + 4, ground - 12)} textAnchor="start">{cm(h)}</text>
      </g>
    </svg>
  )
}
