// Where the sun is at a given local date and time over a place on Earth, as a direction in the
// plan frame. The clock is the place's own (default Swedish time, Europe/Stockholm).
export interface Place {
  lat: number
  lon: number
  /** IANA zone of the clock the times are read in; default 'Europe/Stockholm' (core/site/sun.ts: sunPlaceOf) */
  timeZone?: string
}
/** Used when a project has no position: Stockholm (the same as DEFAULTS 'site.geo.*' in core/model). */
export const DEFAULT_PLACE: Place = { lat: 59.33, lon: 18.07 }
const rad = (d: number) => (d * Math.PI) / 180

/** Hours east of UTC in a time zone on that date (Europe/Stockholm: 1 in winter, 2 in summer). */
function zoneOffset(d: Date, timeZone = 'Europe/Stockholm') {
  const fallback = timeZone === 'Europe/Stockholm' ? 1 : 0
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(d).find(p => p.type === 'timeZoneName')?.value ?? 'GMT'
    const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name)
    if (!m) return name === 'GMT' ? 0 : fallback
    const h = Number(m[1]), min = Number(m[2] ?? 0)
    return h + Math.sign(h || 1) * min / 60
  } catch {
    return fallback
  }
}

/**
 * Sun elevation and azimuth (degrees, azimuth clockwise from north) for a local date
 * (YYYY-MM-DD) and clock time in hours, read in the place's time zone.
 */
export function sunPosition(date: string, hours: number, where: Place = DEFAULT_PLACE) {
  const [y, m, d] = date.split('-').map(Number)
  const noonLocal = new Date(Date.UTC(y, m - 1, d, 12))
  const utc = hours - zoneOffset(noonLocal, where.timeZone)
  const doy = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000)
  const g = (2 * Math.PI / 365) * (doy - 1 + (utc - 12) / 24)
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const solarMin = utc * 60 + eqTime + 4 * where.lon
  const ha = rad(solarMin / 4 - 180)
  const lat = rad(where.lat)
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha)
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)))
  const elevation = 90 - (zen * 180) / Math.PI
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat))
  const azimuth = ((az * 180) / Math.PI + 180 + 360) % 360
  return { elevation, azimuth }
}

/** Unit vector towards the sun in the plan frame: [x, y, up]. North is northDeg clockwise from +y. */
export function sunVector(elevation: number, azimuth: number, northDeg: number): [number, number, number] {
  const a = rad(azimuth + northDeg)
  const e = rad(elevation)
  return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]
}

export type DayPart = 'morgon' | 'dag' | 'kvall' | 'natt'

/**
 * Clock times for the simple light choices on a date, from the sun itself: Morgon an hour after
 * sunrise, Dag at the highest sun, Kväll half an hour before sunset (low, warm light) and Natt two
 * and a half hours after sunset, all within the time slider's 04:00 to 23:00.
 */
export function dayParts(date: string, where: Place = DEFAULT_PLACE): Record<DayPart, number> {
  let rise = 7, set = 17, noon = 12.5, top = -90
  let prev = sunPosition(date, 3, where).elevation
  for (let h = 3.05; h <= 23.5; h += 0.05) {
    const e = sunPosition(date, h, where).elevation
    if (prev <= 0 && e > 0) rise = h
    if (prev > 0 && e <= 0) set = h
    if (e > top) { top = e; noon = h }
    prev = e
  }
  const clamp = (h: number) => Math.min(23, Math.max(4, Math.round(h * 4) / 4))
  return { morgon: clamp(Math.max(rise + 1, 6.5)), dag: clamp(noon), kvall: clamp(set - 0.5), natt: clamp(Math.max(set + 2.5, 21.5)) }
}

/** When the sun sets on `date` at `where`, in decimal hours (17 when it does not set between 3 and 23.5). */
export function sunsetHour(date: string, where: Place = DEFAULT_PLACE): number {
  let set = 17
  let prev = sunPosition(date, 3, where).elevation
  for (let h = 3.05; h <= 23.5; h += 0.05) {
    const e = sunPosition(date, h, where).elevation
    if (prev > 0 && e <= 0) set = h
    prev = e
  }
  return set
}
