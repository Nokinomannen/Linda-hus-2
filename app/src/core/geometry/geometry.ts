/** Point in metres in a local plan frame: x east-ish, y north-ish. */
export type P2 = [number, number]

export const dist = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** Shortest distance from point p to segment ab. */
export function pointSegment(p: P2, a: P2, b: P2) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
  const q: P2 = [a[0] + t * dx, a[1] + t * dy]
  return { d: dist(p, q), q }
}

export const edges = (poly: P2[]) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]] as [P2, P2])

/**
 * For each plot edge, the shortest distance to the house outline and the two points
 * that realise it. Assumes the house lies inside the plot, so the nearest point pair
 * always involves a vertex of one of the two polygons.
 */
export function boundaryDistances(plot: P2[], house: P2[]) {
  return edges(plot).map(([a, b]) => {
    let best = { d: Infinity, from: house[0], to: a }
    for (const h of house) {
      const r = pointSegment(h, a, b)
      if (r.d < best.d) best = { d: r.d, from: h, to: r.q }
    }
    for (const [c, e] of edges(house)) {
      for (const p of [a, b]) {
        const r = pointSegment(p, c, e)
        if (r.d < best.d) best = { d: r.d, from: r.q, to: p }
      }
    }
    return { edge: [a, b] as [P2, P2], ...best }
  })
}

export function area(poly: P2[]) {
  let s = 0
  for (const [a, b] of edges(poly)) s += a[0] * b[1] - b[0] * a[1]
  return Math.abs(s) / 2
}

export function bbox(poly: P2[]) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

export const mid = (a: P2, b: P2): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
