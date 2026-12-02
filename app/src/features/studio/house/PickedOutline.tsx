// The window or door she tapped in "Måla huset" (Fönster och dörrar): a terracotta frame round it
// on both faces of its wall, so she sees which one "Bara det här fönstret" paints.
import { Line } from '@react-three/drei'
import { add, mul, project, wallDir, type Building, type P2 } from '../../../engine/building'

const RING = '#c0532d'

export function PickedOutline({ b, id }: { b: Building; id: string }) {
  const fi = b.floors.findIndex(f => f.openings.some(o => o.id === id))
  const f = b.floors[fi]
  const o = f?.openings.find(x => x.id === id)
  const w = o?.wallId ? f.walls.find(x => x.id === o.wallId) : undefined
  if (!f || !o || !w) return null
  const u = wallDir(w), n: P2 = [u[1], -u[0]]
  const mid = add(w.a, mul(u, project(w, o.at).s))
  const y0 = f.level + o.sill - 0.04, y1 = f.level + o.head + 0.04
  const v = (p: P2, y: number): [number, number, number] => [p[0], y, -p[1]]
  return (
    <group>
      {[1, -1].map(side => {
        const c = add(mid, mul(n, side * (w.thickness / 2 + 0.04)))
        const a = add(c, mul(u, -o.width / 2 - 0.04)), e = add(c, mul(u, o.width / 2 + 0.04))
        return <Line key={side} points={[v(a, y0), v(e, y0), v(e, y1), v(a, y1), v(a, y0)]} color={RING} lineWidth={4} />
      })}
    </group>
  )
}
