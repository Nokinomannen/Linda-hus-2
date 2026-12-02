// A compact way to write catalogue rows. The result is plain data (CatalogItem); nothing here
// runs after the module has loaded.
import type { BuilderParams, CatalogCategory, CatalogItem, ItemSize, Origin, RoomType } from '../types'

const ORIGIN: Record<string, Origin> = { E: 'existing', V: 'variant', N: 'new', G: 'gltf-candidate' }

type Span = [min: number, max: number]

export interface RowOptions extends Partial<Omit<CatalogItem, 'id' | 'name' | 'category' | 'size' | 'model' | 'origin' | 'roomTypes'>> {
  rooms?: RoomType[]
  /** builder switches, see BuilderParams */
  flags?: string[]
  tall?: string[]
  /** how far the customer may stretch it, in cm per axis; axes left out are fixed */
  stretch?: { w?: Span; d?: Span; h?: Span }
}

const m = (cm: number) => Math.round(cm * 10) / 1000

/**
 * Returns a row writer for one catalogue section. `defaults` apply to every row of the section
 * unless the row says otherwise.
 *
 * row(id, name, [w, d, h] in cm, impl, options): impl is 'E:soffa' (engine builder at its own
 * size), 'V:soffa' (engine builder, other size or flags), 'N:piano' (builder from
 * catalog/builders) or 'G:motionscykel' (as N, and a candidate for a glTF model later).
 */
export function section(category: CatalogCategory, defaults: RowOptions = {}) {
  return function row(id: string, name: string, cm: [number, number, number], impl: string, options: RowOptions = {}): CatalogItem {
    const o = { ...defaults, ...options }
    const [kind, builder] = [impl.slice(0, 1), impl.slice(2)]
    if (!ORIGIN[kind] || impl[1] !== ':' || !builder) throw new Error(`catalogue row ${id}: bad impl "${impl}"`)
    const size: ItemSize = { w: m(cm[0]), d: m(cm[1]), h: m(cm[2]) }
    if (o.stretch) {
      const s = o.stretch
      size.min = { w: s.w ? m(s.w[0]) : size.w, d: s.d ? m(s.d[0]) : size.d, h: s.h ? m(s.h[0]) : size.h }
      size.max = { w: s.w ? m(s.w[1]) : size.w, d: s.d ? m(s.d[1]) : size.d, h: s.h ? m(s.h[1]) : size.h }
    }
    const params: BuilderParams = {}
    if (o.flags?.length) params.flags = [...o.flags]
    if (o.tall?.length) params.tall = [...o.tall]
    const item: CatalogItem = {
      id,
      name,
      category,
      roomTypes: [...(o.rooms ?? [])],
      size,
      shape: o.shape ?? 'box',
      placement: o.placement ?? 'floor',
      elevation: o.elevation ?? 0,
      clearance: o.clearance ?? 0,
      wallSnap: o.wallSnap ?? 'none',
      collide: o.collide ?? 'solid',
      model: { kind: 'procedural', builder, params },
      looks: [...(o.looks ?? [])],
      fixed: o.fixed ?? false,
      outdoor: o.outdoor ?? false,
      tier: o.tier ?? 2,
      origin: ORIGIN[kind],
      tags: [...(o.tags ?? [])],
      searchWords: [...(o.searchWords ?? [])],
    }
    if (o.styleRole) item.styleRole = o.styleRole
    if (o.building) item.building = true
    if (o.onWindow) item.onWindow = true
    if (o.surfaceAt != null) item.surfaceAt = o.surfaceAt
    if (o.seat) item.seat = true
    if (o.light) item.light = { ...o.light }
    return item
  }
}
