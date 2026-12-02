// Units. The schema stores metres, square metres and degrees, nothing else.
// These helpers sit at the edges: reading documents, and showing numbers to a Swedish customer.
import type { DocPage, ScaleCalibration } from './types'

/** One PDF point (1/72 inch) in metres on paper. */
export const PT_IN_M = 0.0254 / 72

export const mmToM = (mm: number) => mm / 1000
export const cmToM = (cm: number) => cm / 100
export const mToMm = (m: number) => m * 1000

/** Round to a number of decimals without float noise: roundTo(6.606000000000001, 6) = 6.606. */
export function roundTo(v: number, decimals = 6): number {
  const k = 10 ** decimals
  const r = Math.round(v * k) / k
  return r === 0 ? 0 : r
}

/**
 * Page units per metre for a vector PDF drawn at a paper scale: 1:100 gives 28.3465 pt per metre.
 * For an image, the scale has to come from a dimension or the user instead.
 */
export function unitsPerMetreFromPaperScale(paperRatio: number): number {
  return 1 / (PT_IN_M * paperRatio)
}

/** A length in page units as metres under a calibration. */
export const pageToMetres = (lengthInPageUnits: number, scale: Pick<ScaleCalibration, 'unitsPerMetre'>) =>
  lengthInPageUnits / scale.unitsPerMetre

/** The paper scale a calibration means on a PDF page (100 for 1:100), or null for an image. */
export function paperRatioOf(page: Pick<DocPage, 'unit'>, scale: Pick<ScaleCalibration, 'unitsPerMetre'>): number | null {
  return page.unit === 'pt' ? 1 / (PT_IN_M * scale.unitsPerMetre) : null
}

// ---------- Swedish display ----------

const nf = (decimals: number) => new Intl.NumberFormat('sv-SE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

/** '2,50 m' */
export const formatMetres = (m: number, decimals = 2) => `${nf(decimals).format(m)} m`
/** '12,5 m²' */
export const formatArea = (m2: number, decimals = 1) => `${nf(decimals).format(m2)} m²`
/** '900 mm' */
export const formatMm = (m: number) => `${nf(0).format(Math.round(m * 1000))} mm`
/** '45°' */
export const formatDegrees = (deg: number, decimals = 0) => `${nf(decimals).format(deg)}°`

/**
 * A number as Swedes write it on drawings: '3,2', '3.2', '3 200', '3200 mm', '320 cm', '3,2 m'.
 * Returns metres, or null when it cannot be read. Bare numbers of 100 or more are read as mm,
 * which is how Swedish drawings are dimensioned.
 */
export function parseLength(text: string): number | null {
  const m = text.trim().toLowerCase().match(/^(?:ca\s*)?(\d[\d\s ]*(?:[.,]\d+)?)\s*(mm|cm|m)?$/)
  if (!m) return null
  const v = Number(m[1].replace(/[\s ]/g, '').replace(',', '.'))
  if (!Number.isFinite(v)) return null
  if (m[2] === 'mm') return v / 1000
  if (m[2] === 'cm') return v / 100
  if (m[2] === 'm') return v
  return v >= 100 ? v / 1000 : v
}

/** An area as printed: '12,5 m²', '12.5 kvm', '12,5'. Returns square metres or null. */
export function parseArea(text: string): number | null {
  const m = text.trim().toLowerCase().match(/^(?:ca\s*)?(\d+(?:[.,]\d+)?)\s*(m²|m2|kvm)?$/)
  if (!m) return null
  const v = Number(m[1].replace(',', '.'))
  return Number.isFinite(v) ? v : null
}
