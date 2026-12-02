// Between the project's design (core/model: ideas, in the house and site frames, by stable ids)
// and the engine's working copy (engine/store: variants, in world metres, by floor and room names).
//
// The project's design is the truth: it is what the ProjectStore keeps and what a share link
// shows. The engine edits a variant; after every edit the changed variant is turned back into an
// idea and saved. Pure functions, no React, no three.js.
import type { ConfirmedModel, Design, FixtureOverride, FurnitureItem, GardenItem as ModelGardenItem, HouseProject, ISOTime, Id, Idea, P2, ProjectMeta, SiteModel, SurfaceChoice } from '../../../core/model'
import { emptyState, type Building, type FixtureItem, type VariantState } from '../../../engine/building'
import { OWN_GARDEN, buildBuilding } from '../../../engine/buildBuilding'
import { gardenDefault, type GardenItem } from '../../../engine/garden'
import type { Variant } from '../../../engine/store'

const r4 = (v: number) => Math.round(v * 1e4) / 1e4
const normDeg = (a: number) => Math.round(((((a + 180) % 360) + 360) % 360 - 180) * 100) / 100
const EXTERIOR = new Set(['facade', 'roof', 'plinth', 'frames', 'door', 'gutters', 'flashing', 'railing'])
const isColour = (v: string) => /^#[0-9a-f]{3,8}$/i.test(v)

/** What the studio is given about a home (StudioProject of the contract), as the HouseProject the engine builds from. */
export function projectFor(meta: Pick<ProjectMeta, 'id' | 'name' | 'locale'> & Partial<ProjectMeta>, model: ConfirmedModel, site: SiteModel | null): HouseProject {
  const now = '1970-01-01T00:00:00.000Z'
  return {
    schemaVersion: 1,
    meta: { audience: 'private', createdAt: now, updatedAt: now, features: {}, ...meta } as ProjectMeta,
    documents: [], analysis: [],
    model: { ...model, site },
    design: { activeIdeaId: null, ideas: [] },
  } as unknown as HouseProject
}

/** The frame the engine draws a project in, and the names it knows floors and rooms by. */
export interface Frame {
  /** the home without any idea */
  base: Building
  rot: number
  toWorld: (p: P2) => P2
  toHouse: (p: P2) => P2
  levelOf: (floor: string) => Id | undefined
  roomId: (floor: string, room: string) => Id | undefined
}

export function frameOf(project: HouseProject, base: Building = buildBuilding(project, null, { warn: () => {} })): Frame {
  const site = project.model?.site
  const rot = site?.placement.rotationDeg ?? 0, pos: P2 = site ? site.placement.position : [0, 0]
  const cos = Math.cos((rot * Math.PI) / 180), sin = Math.sin((rot * Math.PI) / 180)
  return {
    base, rot,
    toWorld: p => (site ? [p[0] * cos - p[1] * sin + pos[0], p[0] * sin + p[1] * cos + pos[1]] : [p[0], p[1]]),
    toHouse: p => {
      if (!site) return [r4(p[0]), r4(p[1])]
      const dx = p[0] - pos[0], dy = p[1] - pos[1]
      return [r4(dx * cos + dy * sin), r4(-dx * sin + dy * cos)]
    },
    levelOf: floor => base.floors.find(f => f.name === floor)?.id,
    roomId: (floor, room) => base.floors.find(f => f.name === floor)?.rooms.find(r => r.name === room)?.id,
  }
}

// ---------------------------------------------------------------------------------------------
// idea -> variant
// ---------------------------------------------------------------------------------------------

/** An idea as the engine's variant: its furniture as added items, its overrides, colours and garden. */
export function variantFromIdea(project: HouseProject, frame: Frame, idea: Idea): Variant {
  const full = buildBuilding(project, idea, { warn: () => {} })
  const base = frame.base
  const baseIds = new Set(base.items.map(i => i.id))
  const state: VariantState = emptyState()
  for (const it of full.items) if (!baseIds.has(it.id)) state.addedItems.push({ ...it, added: true })
  for (const [id, ov] of Object.entries(idea.fixtureOverrides)) {
    if (!baseIds.has(id)) continue
    if (ov === null) { state.items[id] = null; continue }
    const it = full.items.find(x => x.id === id)
    if (!it) continue
    const e: Partial<FixtureItem> = {}
    if (ov.pose) { e.at = it.at; e.rotation_deg = it.rotation_deg; e.elevation = it.elevation }
    if (ov.size) e.size = it.size
    if (ov.height != null) e.height = it.height
    if (ov.look?.color) e.color = ov.look.color
    if (ov.look?.finish) e.finish = ov.look.finish
    state.items[id] = e
  }
  for (const [k, v] of Object.entries(full.materials)) if (base.materials[k] !== v) state.materials[k] = v
  state.garden = full.garden
  return {
    id: idea.id, name: idea.name, created: idea.createdAt.slice(0, 10), createdAt: idea.createdAt, state,
    ...(idea.base ? { base: true } : {}),
    // an idea made by "Möblera åt mig" that the customer has not changed herself
    ...(idea.createdBy === 'ai' ? { suggestion: true } : {}),
  }
}

export function variantsFromDesign(project: HouseProject, frame: Frame, design: Design): { variants: Variant[]; activeId: string | null } {
  const variants = design.ideas.map(i => variantFromIdea(project, frame, i))
  return { variants, activeId: variants.some(v => v.id === design.activeIdeaId) ? design.activeIdeaId : null }
}

// ---------------------------------------------------------------------------------------------
// variant -> idea
// ---------------------------------------------------------------------------------------------

function furnitureOf(frame: Frame, it: FixtureItem): FurnitureItem | null {
  const levelId = frame.levelOf(it.floor)
  if (!levelId) return null
  const look = it.color || it.finish ? { ...(it.color ? { color: it.color } : {}), ...(it.finish ? { finish: it.finish } : {}) } : null
  return {
    id: it.id, catalogId: it.catalogId ?? it.type, name: it.name, levelId,
    pose: { at: frame.toHouse(it.at), rotationDeg: normDeg((Number(it.rotation_deg) || 0) - frame.rot), elevation: Number(it.elevation) || 0 },
    size: [it.size[0], it.size[1]], height: it.height,
    ...((it.shape ?? '').startsWith('rund') ? { shape: 'round' as const } : {}),
    ...(look ? { look } : {}),
    ...(it.link ? { link: it.link } : {}),
    placedBy: it.placedBy ?? (it.link ? 'link' : 'user'),
    ...(it.params ? { params: it.params } : {}),
  }
}

function surfacesOf(frame: Frame, materials: Record<string, string>): SurfaceChoice[] {
  const out: SurfaceChoice[] = []
  for (const [key, value] of Object.entries(materials)) {
    if (value == null || value === '') continue
    const [kind, floor, ...rest] = key.split(':')
    const room = rest.join(':')
    const levelId = floor ? frame.levelOf(floor) : undefined
    const roomId = floor && room ? frame.roomId(floor, room) : undefined
    if (kind === 'wall' && roomId) out.push({ target: { kind: 'room_walls', roomId }, material: { color: value } })
    else if (kind === 'wall' && levelId && !room) out.push({ target: { kind: 'level_walls', levelId }, material: { color: value } })
    else if (kind === 'floor' && roomId) out.push({ target: { kind: 'room_floor', roomId }, material: { surface: value } })
    else if (kind === 'floor' && levelId && !room) out.push({ target: { kind: 'level_floor', levelId }, material: { surface: value } })
    else if ((key === 'fronts' || key === 'benchtop')) out.push({ target: { kind: 'kitchen', part: key }, material: isColour(value) ? { color: value } : { surface: value } })
    else if (EXTERIOR.has(key) && isColour(value)) out.push({ target: { kind: 'exterior', part: key as 'facade' }, material: { color: value } })
    // anything else the engine keeps under a key of its own (the entrance's leaves, a tinted floor)
    else out.push({ target: { kind: 'option', key }, material: {}, option: value })
  }
  return out
}

function gardenOf(frame: Frame, g: GardenItem): ModelGardenItem {
  const bal = frame.base.balcony
  const own = g.onBalcony && g.platformId ? frame.base.platforms.find(p => p.id === g.platformId)?.id : undefined
  const on = own ?? (g.onBalcony && bal ? frame.base.platforms.find(p => p.polygon === bal.polygon || p === bal)?.id : undefined)
  const toM = (p: P2): P2 => (on ? frame.toHouse(p) : [r4(p[0]), r4(p[1])])
  const look = { ...(g.style ? { style: g.style } : {}), ...(g.ivy ? { ivy: true } : {}), ...(g.color ? { color: g.color } : {}) }
  return {
    id: g.id, catalogId: g.catalogId ? `${OWN_GARDEN}${g.catalogId}` : g.type, name: g.name, shape: gardenDefault(g.type).shape,
    at: toM(g.at), size: [g.size[0], g.size[1]], rotationDeg: normDeg((Number(g.rotation_deg) || 0) - (on ? frame.rot : 0)), height: g.height,
    ...(g.points ? { points: g.points.map(toM) } : {}),
    ...(Object.keys(look).length ? { look } : {}),
    ...(on ? { onPlatformId: on } : {}),
    ...(g.link ? { link: g.link } : {}),
    placedBy: g.by === 'förslag' ? 'ai' : g.by === 'länk' ? 'link' : 'user',
  }
}

/**
 * A variant as the idea to save. `prev` is the idea as it was (its creation time, who made it and
 * any what-if on walls are kept); `modelRev` is the model revision the edit was made against.
 */
export function ideaFromVariant(frame: Frame, v: Variant, prev: Idea | undefined, modelRev: number, now: ISOTime): Idea {
  const s = v.state
  const furniture: FurnitureItem[] = []
  const added = new Set(s.addedItems.map(i => i.id))
  for (const it of s.addedItems) {
    const e = s.items[it.id]
    if (e === null) continue
    const f = furnitureOf(frame, e ? { ...it, ...e } : it)
    if (f) furniture.push(f)
  }
  const fixtureOverrides: Record<Id, FixtureOverride | null> = {}
  for (const [id, e] of Object.entries(s.items)) {
    if (added.has(id)) continue
    const bi = frame.base.items.find(x => x.id === id)
    if (!bi) continue
    if (e === null) { fixtureOverrides[id] = null; continue }
    const it = { ...bi, ...e }
    const ov: FixtureOverride = {}
    if (e.at || e.rotation_deg != null || e.elevation != null) ov.pose = { at: frame.toHouse(it.at), rotationDeg: normDeg((Number(it.rotation_deg) || 0) - frame.rot), elevation: Number(it.elevation) || 0 }
    if (e.size) ov.size = [it.size[0], it.size[1]]
    if (e.height != null) ov.height = it.height
    if (e.color || e.finish) ov.look = { ...(e.color ? { color: e.color } : {}), ...(e.finish ? { finish: e.finish } : {}) }
    if (Object.keys(ov).length) fixtureOverrides[id] = ov
  }
  return {
    id: v.id, name: v.name,
    createdAt: prev?.createdAt ?? v.createdAt ?? now, updatedAt: now,
    // a suggestion is the AI's until the customer changes it; then it is hers
    createdBy: v.suggestion ? 'ai' : prev?.createdBy && prev.createdBy !== 'ai' ? prev.createdBy : 'user',
    modelRev,
    furniture, fixtureOverrides,
    surfaces: surfacesOf(frame, s.materials),
    garden: (s.garden ?? []).map(g => gardenOf(frame, g)),
    ...(prev?.remodel ? { remodel: prev.remodel } : {}),
    ...(v.base ? { base: true } : {}),
  }
}

// ---------------------------------------------------------------------------------------------
// what changed between two snapshots of the working copy
// ---------------------------------------------------------------------------------------------

/** The part of the engine's store the diff reads. */
export interface VariantsLike { variants: Variant[]; activeId: string | null; cause?: 'user' | 'auto_furnish' | 'style' | 'link_import' | 'undo' | 'redo' }

export type DesignChangeOut =
  | { kind: 'idea_changed'; ideaId: Id; what: 'furniture' | 'fixtures' | 'surfaces' | 'garden' | 'name' | 'reconciled'; by: 'user' | 'auto_furnish' | 'style' | 'link_import' | 'undo' | 'redo' }
  | { kind: 'idea_added'; ideaId: Id }
  | { kind: 'idea_removed'; ideaId: Id }
  | { kind: 'active_idea'; ideaId: Id | null }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function whatChanged(before: Variant, after: Variant, added: Set<string>): 'furniture' | 'fixtures' | 'surfaces' | 'garden' | 'name' {
  const a = before.state, b = after.state
  if (!same(a.addedItems, b.addedItems)) return 'furniture'
  if (!same(a.items, b.items)) return Object.keys({ ...a.items, ...b.items }).some(id => !added.has(id) && !same(a.items[id], b.items[id])) ? 'fixtures' : 'furniture'
  if (!same(a.materials, b.materials)) return 'surfaces'
  if (!same(a.garden ?? [], b.garden ?? [])) return 'garden'
  return before.name !== after.name ? 'name' : 'furniture'
}

/**
 * The design after a change of the working copy, and what to tell the host. An idea whose variant
 * is the same object as before is the same idea object as before, so the host can compare by
 * identity. With nothing changed the design returned is the one given.
 */
export function diffDesign(frame: Frame, before: VariantsLike, after: VariantsLike, design: Design, modelRev: number, now: ISOTime): { design: Design; changes: DesignChangeOut[] } {
  const changes: DesignChangeOut[] = []
  const ideas = after.variants.map(v => {
    const pv = before.variants.find(x => x.id === v.id)
    const prev = design.ideas.find(i => i.id === v.id)
    if (pv === v && prev) return prev
    const idea = ideaFromVariant(frame, v, prev, modelRev, now)
    if (pv && prev) changes.push({ kind: 'idea_changed', ideaId: v.id, what: whatChanged(pv, v, new Set(v.state.addedItems.map(i => i.id))), by: after.cause ?? 'user' })
    else changes.push({ kind: 'idea_added', ideaId: v.id })
    return idea
  })
  for (const i of design.ideas) if (!after.variants.some(v => v.id === i.id)) changes.push({ kind: 'idea_removed', ideaId: i.id })
  if (after.activeId !== design.activeIdeaId) changes.push({ kind: 'active_idea', ideaId: after.activeId })
  return changes.length ? { design: { activeIdeaId: after.activeId, ideas }, changes } : { design, changes }
}
