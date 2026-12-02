// Where the sun is computed for: the project's own place instead of a fixed town.
//
// The sun maths (core/geometry/sun.ts) takes a place. This file decides which place a project
// has, best first, and says when it is a guess:
//
//   project.meta.geo          set by the site step from the geocoded address, or by hand
//   model.site.frame.geo      the anchor of the map the house was placed on
//   the default               Stockholm (DEFAULTS 'site.geo.*'), marked assumed
//
// The clock: Swedish time (Europe/Stockholm) for every place in Sweden. A place outside Sweden
// gets the zone its longitude suggests, marked as a guess, until a project stores its own zone.
import { defaultValue, type GeoPosition, type SiteModel as ProjectSite } from '../model'

export interface SunPlace {
  lat: number
  lon: number
  /** IANA zone name for the clock the customer reads: 'Europe/Stockholm' */
  timeZone: string
  /** true when the place is the default, not the home's own */
  assumed: boolean
  /** where the place came from */
  from: 'meta' | 'site' | 'default'
}

/** Sweden's mainland and islands, a generous box. */
export const inSweden = (p: { lat: number; lon: number }) => p.lat >= 55 && p.lat <= 69.2 && p.lon >= 10.5 && p.lon <= 24.3

/** A rough zone for a place: Swedish time in Sweden, else a whole-hour Etc zone by longitude. */
export function timeZoneOf(p: { lat: number; lon: number }): string {
  if (inSweden(p)) return 'Europe/Stockholm'
  const h = Math.round(p.lon / 15)
  // Etc/GMT has the sign the other way round
  return h === 0 ? 'Etc/GMT' : `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}`
}

export function sunPlaceOf(meta: { geo?: GeoPosition }, site?: Pick<ProjectSite, 'frame'> | null): SunPlace {
  const valid = (g: GeoPosition | undefined): g is GeoPosition => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180
  if (valid(meta.geo)) return { lat: meta.geo.lat, lon: meta.geo.lon, timeZone: timeZoneOf(meta.geo), assumed: false, from: 'meta' }
  const g = site?.frame.geo
  if (valid(g)) return { lat: g.lat, lon: g.lon, timeZone: timeZoneOf(g), assumed: false, from: 'site' }
  const d = { lat: defaultValue('site.geo.lat'), lon: defaultValue('site.geo.lon') }
  return { ...d, timeZone: 'Europe/Stockholm', assumed: true, from: 'default' }
}
