// Hela huset's name plates: a plaster button over every room of the floor shown, at the room's
// label point. The buttons are ordinary HTML in the chrome; PlateDriver (inside the canvas) moves
// them every frame to where their rooms are on screen. Biggest room first; a plate that would cover
// one already placed is nudged aside, and hidden only when no spot near its room is free (or the
// room is outside the part of the picture no panel covers).
// Rooms under 3 m² get no plate (they are in the list).
import { useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Building } from '../../../engine/building'
import { displayName, listedRooms, roomKey } from './names'
import hs from './house.module.css'

/** The plates' elements, by room key: filled by NamePlates, read by PlateDriver. */
const plateEls = new Map<string, HTMLButtonElement>()
const MIN_AREA = 3

interface Anchor { key: string; p: [number, number, number]; rank: number }

function anchorsOf(b: Building, floor: number): Anchor[] {
  const f = b.floors[floor]
  if (!f) return []
  return listedRooms(b, floor).filter(r => (r.area ?? 0) >= MIN_AREA).map(r => ({ key: roomKey(floor, r.name), p: [r.at[0], f.level + 0.35, -r.at[1]], rank: r.area ?? 0 }))
}

export function NamePlates({ b, floor, onRoom, lit }: { b: Building; floor: number; onRoom: (floor: number, room: string) => void; lit?: string | null }) {
  const rooms = listedRooms(b, floor).filter(r => (r.area ?? 0) >= MIN_AREA)
  return (
    <div className={hs.plates} aria-label="Rummen i bilden" role="group">
      {rooms.map(r => {
        const key = roomKey(floor, r.name)
        return (
          <button key={key} type="button" className={`${hs.nameplate}${lit === key ? ` ${hs.lit}` : ''}`} data-plate={key}
            ref={el => { if (el) plateEls.set(key, el); else plateEls.delete(key) }}
            onClick={() => onRoom(floor, r.name)}>{displayName(b, floor, r.name)}</button>
        )
      })}
    </div>
  )
}

/** Inside the canvas: puts the plates of `floor` on their rooms; `free` is the part of the canvas no panel covers. */
export function PlateDriver({ b, floor, free }: { b: Building; floor: number | null; free: { t: number; b: number; l: number; r: number } }) {
  const size = useThree(s => s.size)
  const anchors = useMemo(() => (floor == null ? [] : anchorsOf(b, floor).sort((x, y) => y.rank - x.rank)), [b, floor])
  const st = useMemo(() => ({ v: new THREE.Vector3(), last: new Map<string, string>() }), [])
  useFrame(({ camera }) => {
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = []
    const m = 20
    for (const a of anchors) {
      const el = plateEls.get(a.key)
      if (!el) continue
      st.v.set(a.p[0], a.p[1], a.p[2]).project(camera)
      const w = el.offsetWidth || 120, h = el.offsetHeight || 48
      const x0 = Math.round(((st.v.x + 1) / 2) * size.width - w / 2), y0 = Math.round(((1 - st.v.y) / 2) * size.height - h / 2)
      // where a plate would cover one already placed (or stand under the list), it is nudged a
      // plate's height or half a width aside before it is given up: every big room keeps its plate
      let x = x0, y = y0, clear = false
      if (st.v.z < 1) {
        for (const [dx, dy] of [[0, 0], [0, h + 8], [0, -(h + 8)], [w / 2 + 8, 0], [-(w / 2 + 8), 0], [0, 2 * (h + 8)], [0, -2 * (h + 8)]]) {
          const cx = Math.round(x0 + dx), cy = Math.round(y0 + dy)
          const box = { x0: cx - 6, y0: cy - 4, x1: cx + w + 6, y1: cy + h + 4 }
          const inside = cx >= Math.max(m, free.l) && cx + w <= size.width - Math.max(m, free.r) && cy >= free.t && cy + h <= size.height - Math.max(m, free.b)
          if (!inside || placed.some(p => p.x0 < box.x1 && box.x0 < p.x1 && p.y0 < box.y1 && box.y0 < p.y1)) continue
          x = cx; y = cy; clear = true
          placed.push(box)
          break
        }
      }
      const style = clear ? `${x},${y}` : 'hidden'
      if (st.last.get(a.key) === style && el.style.visibility !== '') continue
      st.last.set(a.key, style)
      if (clear) { el.style.transform = `translate(${x}px, ${y}px)`; el.style.visibility = 'visible' }
      else el.style.visibility = 'hidden'
    }
  })
  return null
}
