// Every value the product assumes when the documents do not say. One place, so the 2D check can
// list "things we guessed" and explain each one. `sv` is shown to the customer as it stands.
import type { FieldProvenance, OpeningKind, Provenance, WallKind } from './types'

interface DefaultEntry<T> { value: T; unit?: 'm' | 'deg' | 'color' | 'enum' | 'count'; sv: string }

const d = <T>(value: T, unit: DefaultEntry<T>['unit'], sv: string): DefaultEntry<T> => ({ value, unit, sv })

export const DEFAULTS = {
  // ---- levels ----
  'level.ceilingHeight': d(2.5, 'm', 'Takhöjden står inte på ritningen. Vi har räknat med 2,5 m, som är vanligt i svenska bostäder.'),
  'level.slabThickness': d(0.3, 'm', 'Bjälklagets tjocklek syns inte på ritningen. Vi har räknat med 0,3 m mellan våningarna.'),
  'level.entryElevation.house': d(0.2, 'm', 'Vi vet inte hur högt golvet ligger över marken. Vi har räknat med 0,2 m.'),
  'level.entryElevation.apartment': d(0, 'm', 'För en lägenhet räknar vi golvet som nollnivå.'),

  // ---- walls ----
  'wall.thickness.exterior': d(0.35, 'm', 'Ytterväggens tjocklek gick inte att läsa av. Vi har räknat med 0,35 m.'),
  'wall.thickness.interior': d(0.1, 'm', 'Innerväggens tjocklek gick inte att läsa av. Vi har räknat med 0,10 m.'),
  'wall.thickness.knee': d(0.1, 'm', 'Stödbensväggens tjocklek gick inte att läsa av. Vi har räknat med 0,10 m.'),
  'wall.thickness.party': d(0.25, 'm', 'Väggen mot grannen syns inte i sin helhet. Vi har räknat med 0,25 m.'),

  // ---- openings ----
  'door.width': d(0.9, 'm', 'Dörrens bredd gick inte att läsa av. Vi har räknat med 0,9 m.'),
  'door.head': d(2.1, 'm', 'Dörrens höjd står inte på planritningen. Vi har räknat med 2,1 m.'),
  'door.sill': d(0, 'm', 'Dörrar börjar vid golvet.'),
  'doubleDoor.width': d(1.8, 'm', 'Pardörrens bredd gick inte att läsa av. Vi har räknat med 1,8 m.'),
  'slidingDoor.width': d(1.8, 'm', 'Skjutdörrens bredd gick inte att läsa av. Vi har räknat med 1,8 m.'),
  'window.width': d(1.0, 'm', 'Fönstrets bredd gick inte att läsa av. Vi har räknat med 1,0 m.'),
  'window.sill': d(0.9, 'm', 'Fönstrets höjd över golvet står inte på planritningen. Vi har räknat med 0,9 m till underkant.'),
  'window.head': d(2.1, 'm', 'Fönstrets överkant står inte på planritningen. Vi har räknat med 2,1 m över golvet.'),
  'glazedWall.sill': d(0, 'm', 'Glaspartier räknar vi från golvet.'),
  'glazedWall.head': d(2.1, 'm', 'Glaspartiets höjd står inte på planritningen. Vi har räknat med 2,1 m.'),
  'opening.width': d(0.9, 'm', 'Öppningens bredd gick inte att läsa av. Vi har räknat med 0,9 m.'),
  'opening.head': d(2.1, 'm', 'Öppningens höjd står inte på planritningen. Vi har räknat med 2,1 m.'),

  // ---- roof ----
  'roof.shape': d('gable' as const, 'enum', 'Vi har inga fasadritningar, så vi har gissat på sadeltak. Det är den vanligaste takformen på svenska villor.'),
  'roof.pitchDeg': d(27, 'deg', 'Taklutningen står inte i underlaget. Vi har räknat med 27 grader.'),
  'roof.overhang.eave': d(0.4, 'm', 'Takutsprånget står inte i underlaget. Vi har räknat med 0,4 m vid takfoten.'),
  'roof.overhang.gable': d(0.3, 'm', 'Takutsprånget står inte i underlaget. Vi har räknat med 0,3 m vid gavlarna.'),
  'roof.thickness': d(0.4, 'm', 'Takets tjocklek står inte i underlaget. Vi har räknat med 0,4 m.'),

  // ---- stairs and railings ----
  'stair.riserHeight': d(0.18, 'm', 'Trappstegens höjd står inte på ritningen. Vi har räknat med cirka 18 cm per steg.'),
  'stair.width': d(0.9, 'm', 'Trappans bredd gick inte att läsa av. Vi har räknat med 0,9 m.'),
  'railing.height': d(1.1, 'm', 'Räckets höjd står inte på ritningen. Vi har räknat med 1,1 m.'),
  'platform.slabThickness': d(0.2, 'm', 'Balkongplattans tjocklek står inte på ritningen. Vi har räknat med 0,2 m.'),

  // ---- fittings ----
  'fixture.benchHeight': d(0.9, 'm', 'Bänkhöjden står inte på planritningen. Vi har räknat med 0,9 m.'),
  'fixture.tallCabinetHeight': d(2.1, 'm', 'Högskåpens höjd står inte på planritningen. Vi har räknat med 2,1 m.'),
  'fixture.wallCabinetElevation': d(1.4, 'm', 'Väggskåpens höjd över golvet står inte på planritningen. Vi har räknat med 1,4 m.'),
  'fixture.wallCabinetHeight': d(0.7, 'm', 'Väggskåpens höjd står inte på planritningen. Vi har räknat med 0,7 m.'),

  // ---- colours when nothing is known: neutral, never a particular house ----
  'material.facade': d('#d8d4cb', 'color', 'Vi vet inte vilken färg fasaden har. Du kan byta färg själv.'),
  'material.roof': d('#4b4d50', 'color', 'Vi vet inte vilket tak huset har. Du kan byta själv.'),
  'material.plinth': d('#8d8f8c', 'color', 'Vi vet inte hur sockeln ser ut. Du kan byta själv.'),
  'material.frames': d('#ffffff', 'color', 'Vi vet inte vilken färg fönster och dörrar har. Du kan byta själv.'),

  // ---- site ----
  'site.northDeg': d(0, 'deg', 'Vi vet inte åt vilket håll norr ligger. Vi har räknat med att norr är uppåt på ritningen.'),
  'site.geo.lat': d(59.33, 'deg', 'Vi har ingen adress. Solen visas som i Stockholm tills du anger en.'),
  'site.geo.lon': d(18.07, 'deg', 'Vi har ingen adress. Solen visas som i Stockholm tills du anger en.'),
  'site.building.height': d(5.5, 'm', 'Kartan säger inte hur höga grannhusen är. Vi har räknat med 5,5 m.'),
  'site.outbuilding.height': d(3.0, 'm', 'Kartan säger inte hur höga förråd och garage är. Vi har räknat med 3 m.'),
  'site.tree.height': d(8, 'm', 'Kartan säger inte hur höga träden är. Vi har räknat med 8 m.'),
  'site.tree.crownDiameter': d(5, 'm', 'Kartan säger inte hur breda träden är. Vi har räknat med 5 m.'),
  'site.bush.height': d(1.5, 'm', 'Kartan säger inte hur höga buskarna är. Vi har räknat med 1,5 m.'),
  'site.hedge.height': d(1.5, 'm', 'Kartan säger inte hur höga häckarna är. Vi har räknat med 1,5 m.'),
  'site.hedge.width': d(0.6, 'm', 'Kartan säger inte hur breda häckarna är. Vi har räknat med 0,6 m.'),
  'site.fence.height': d(1.2, 'm', 'Kartan säger inte hur höga staketen är. Vi har räknat med 1,2 m.'),
  'site.wall.height': d(0.5, 'm', 'Kartan säger inte hur höga murarna är. Vi har räknat med 0,5 m.'),
  'site.terrain.height': d(0, 'm', 'Ingen karta anger markens höjd här. Höjden är uppskattad från foton och ritningar.'),
} as const

/** Facade surfaces the 3D view can draw (FacadeFinish.surface, exterior.materials.facade.surface). */
export const FACADE_SURFACES = ['facade-panel', 'render', 'render-scored', 'brick'] as const
export type FacadeSurface = (typeof FACADE_SURFACES)[number]
/** Roof surfaces the 3D view can draw (exterior.materials.roof.surface). */
export const ROOF_SURFACES = ['roof-felt', 'roof-tiles'] as const
export type RoofSurface = (typeof ROOF_SURFACES)[number]

export type DefaultKey = keyof typeof DEFAULTS
type DefaultValue<K extends DefaultKey> = (typeof DEFAULTS)[K]['value']

/** The assumed value. */
export const defaultValue = <K extends DefaultKey>(key: K): DefaultValue<K> => DEFAULTS[key].value

/** The Swedish sentence that tells the customer what was assumed and why. */
export const explainDefault = (key: DefaultKey): string => DEFAULTS[key].sv

/** A default is a guess: never more than this. */
export const DEFAULT_CONFIDENCE = 0.5

/** Provenance for one field that was filled from a default. Goes into prov.fields[fieldName]. */
export function defaultFieldProv(key: DefaultKey): FieldProvenance {
  return { source: { kind: 'default', rule: key }, status: 'assumed', confidence: DEFAULT_CONFIDENCE }
}

/** Provenance for a whole element that exists only because of a default. */
export function defaultProv(key: DefaultKey): Provenance {
  return defaultFieldProv(key)
}

/** The Swedish explanation for a provenance that came from a default, or null when it did not. */
export function explainProvenance(p: FieldProvenance): string | null {
  if (p.source.kind !== 'default') return null
  const key = p.source.rule as DefaultKey
  return key in DEFAULTS ? DEFAULTS[key].sv : null
}

// ---------- defaults by kind ----------

const WALL_THICKNESS_KEY: Record<WallKind, DefaultKey> = {
  exterior: 'wall.thickness.exterior',
  interior: 'wall.thickness.interior',
  knee: 'wall.thickness.knee',
  party: 'wall.thickness.party',
}

export const wallThicknessKey = (kind: WallKind): DefaultKey => WALL_THICKNESS_KEY[kind]
export const defaultWallThickness = (kind: WallKind): number => DEFAULTS[WALL_THICKNESS_KEY[kind]].value as number

interface OpeningDefaultKeys { width: DefaultKey; sill: DefaultKey; head: DefaultKey }

const OPENING_KEYS: Record<OpeningKind, OpeningDefaultKeys> = {
  door: { width: 'door.width', sill: 'door.sill', head: 'door.head' },
  double_door: { width: 'doubleDoor.width', sill: 'door.sill', head: 'door.head' },
  sliding_door: { width: 'slidingDoor.width', sill: 'door.sill', head: 'door.head' },
  window: { width: 'window.width', sill: 'window.sill', head: 'window.head' },
  glazed_wall: { width: 'slidingDoor.width', sill: 'glazedWall.sill', head: 'glazedWall.head' },
  opening: { width: 'opening.width', sill: 'door.sill', head: 'opening.head' },
}

export const openingDefaultKeys = (kind: OpeningKind): OpeningDefaultKeys => OPENING_KEYS[kind]

/** Width, sill and head to use for an opening of this kind when the documents say nothing. */
export function openingDefaults(kind: OpeningKind): { width: number; sill: number; head: number } {
  const k = OPENING_KEYS[kind]
  return { width: DEFAULTS[k.width].value as number, sill: DEFAULTS[k.sill].value as number, head: DEFAULTS[k.head].value as number }
}

/** Finished floor to finished floor when nothing else is known. */
export const defaultStoreyHeight = (): number => DEFAULTS['level.ceilingHeight'].value + DEFAULTS['level.slabThickness'].value
