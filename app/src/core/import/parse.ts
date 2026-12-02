// A piece of furniture read from a shop's page: the question put to Claude, and the check of what
// comes back.
//
// Everything in an answer is data. It is never trusted: the kind must be one the app can draw, each
// measure must lie between 10 and 600 cm, the colour must be a hex colour. Whatever fails is
// replaced by a sensible value for that kind and flagged, so the review card can say "Kontrollera
// det här måttet". `parseReading` always gives a piece back, whatever it is handed.
//
// Pure TypeScript: no React, no three.js, no catalogue. The step from a kind to the catalogue row
// that draws it is features/studio/own/kinds.ts.

/** What the app can draw a custom piece as. 'annat' is a plain box-like piece in the right proportions. */
export const PIECE_KINDS = ['soffa', 'fatolj', 'bord', 'sang', 'hylla', 'skap', 'annat'] as const
export type PieceKind = (typeof PIECE_KINDS)[number]

export const MIN_CM = 10
export const MAX_CM = 600
/** One press of plus or minus. */
export const STEP_CM = 5

export type Dim = 'width' | 'depth' | 'height'
export const DIMS: readonly Dim[] = ['width', 'depth', 'height']

/** Typical measures (cm) and a calm colour per kind: what a failed value falls back to, and where "Egna mått" starts. */
export const KIND_DEFAULTS: Record<PieceKind, { label: string; width: number; depth: number; height: number; colour: string }> = {
  soffa: { label: 'Soffa', width: 220, depth: 90, height: 80, colour: '#b3ab9e' },
  fatolj: { label: 'Fåtölj', width: 80, depth: 85, height: 80, colour: '#7f8b84' },
  bord: { label: 'Bord', width: 140, depth: 80, height: 74, colour: '#b08a5e' },
  sang: { label: 'Säng', width: 160, depth: 200, height: 55, colour: '#d6cbb8' },
  hylla: { label: 'Hylla', width: 80, depth: 30, height: 180, colour: '#ece8df' },
  skap: { label: 'Skåp', width: 100, depth: 45, height: 90, colour: '#ece8df' },
  annat: { label: 'Möbel', width: 80, depth: 50, height: 60, colour: '#b3ab9e' },
}

/** How sure the reading is of one measure: read off the picture, or remembered or guessed. */
export type Confidence = 'saker' | 'osaker'

export interface ProductReading {
  kind: PieceKind
  /** plain text, at most 60 characters */
  name: string
  /** centimetres, whole, within MIN_CM..MAX_CM */
  width: number
  depth: number
  height: number
  /** '#rrggbb', lower case */
  colour: string
  /** the colour in a word, as the answer had it ('' when it had none) */
  colourName: string
  /** one or two words ('' when the answer had none) */
  material: string
  /** the measures she should check: unsure, missing, or outside the limits and replaced */
  check: Record<Dim, boolean>
  /** the kind was not one the app knows, and the piece is drawn as a plain one */
  kindReplaced: boolean
  /** the colour was missing or not a colour, and the kind's own is used */
  colourReplaced: boolean
}

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim())

/** A whole number of centimetres within the limits. */
export const clampCm = (cm: number) => Math.min(MAX_CM, Math.max(MIN_CM, Math.round(cm)))

/** A number from a JSON number or from text like "220", "220 cm" or "87,5". Not from anything else. */
function numberOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(?:cm)?\s*$/i.exec(v)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Text from an answer as plain text: no angle brackets, no control characters, one line, cut to `max`. */
export function plainText(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  return v.replace(/[<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** The kind an answer names, in Swedish or English, or null when it is none the app knows. */
export function kindOf(v: unknown): PieceKind | null {
  if (typeof v !== 'string') return null
  const s = fold(v).trim()
  if (!s) return null
  if ((PIECE_KINDS as readonly string[]).includes(s)) return s as PieceKind
  // a table first: "soffbord" and "sängbord" are tables
  if (/bord|table|desk/.test(s)) return 'bord'
  if (/soff|divan|sofa|couch/.test(s)) return 'soffa'
  if (/fatolj|lanstol|armchair/.test(s)) return 'fatolj'
  if (/sang|badd|\bbed\b/.test(s)) return 'sang'
  if (/hyll|shelf|bookcase/.test(s)) return 'hylla'
  if (/skap|garderob|byra|skank|sideboard|cabinet|wardrobe|dresser|tv-?bank/.test(s)) return 'skap'
  return null
}

/** The first JSON object in a text, even with words around it; undefined when there is none. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{'), end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try { return JSON.parse(text.slice(start, end + 1)) } catch { return undefined }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The first of the keys the object has (the answer's keys are Swedish; English ones are read too). */
const pick = (o: Record<string, unknown>, ...keys: string[]) => { for (const k of keys) if (o[k] != null) return o[k]; return undefined }

/**
 * An answer as a piece. `weak` marks every measure for checking whatever the answer says of
 * itself: a reading from a link alone is never more than a memory.
 */
export function parseReading(raw: unknown, opts: { weak?: boolean } = {}): ProductReading {
  const parsed = typeof raw === 'string' ? extractJson(raw) : raw
  const o = isObj(parsed) ? parsed : {}
  const named = kindOf(pick(o, 'sort', 'typ', 'type', 'kind'))
  const kind: PieceKind = named ?? 'annat'
  const base = KIND_DEFAULTS[kind]
  const sureOf = pick(o, 'saker', 'sakerhet', 'confidence')
  const sure = isObj(sureOf) ? sureOf : {}
  const check: Record<Dim, boolean> = { width: false, depth: false, height: false }
  const dim = (field: Dim, ...keys: string[]): number => {
    const n = numberOf(pick(o, ...keys))
    if (n == null || n < MIN_CM || n > MAX_CM) { check[field] = true; return base[field] }
    const said = pick(sure, ...keys)
    if (opts.weak || typeof said !== 'string' || fold(said).trim() !== 'saker') check[field] = true
    return clampCm(n)
  }
  const width = dim('width', 'bredd', 'width', 'bredd_cm')
  const depth = dim('depth', 'djup', 'depth', 'djup_cm')
  const height = dim('height', 'hojd', 'höjd', 'height', 'hojd_cm')
  const hex = pick(o, 'farg_hex', 'färg_hex', 'colour_hex', 'color_hex', 'farg', 'färg')
  const colourWord = pick(o, 'farg_namn', 'färg_namn', 'colour', 'color')
  const colourOk = isHex(hex)
  return {
    kind,
    name: plainText(pick(o, 'namn', 'name'), 60) || base.label,
    width, depth, height,
    colour: colourOk ? hex.trim().toLowerCase() : base.colour,
    colourName: plainText(colourWord, 30) || (!colourOk ? plainText(hex, 30) : ''),
    material: plainText(pick(o, 'material'), 30),
    check,
    kindReplaced: named == null,
    colourReplaced: !colourOk,
  }
}

/** A piece of a kind at its typical measures, with nothing to check: where "Egna mått" starts. */
export function blankReading(kind: PieceKind): ProductReading {
  const d = KIND_DEFAULTS[kind]
  return {
    kind, name: d.label, width: d.width, depth: d.depth, height: d.height, colour: d.colour, colourName: '', material: '',
    check: { width: false, depth: false, height: false }, kindReplaced: false, colourReplaced: false,
  }
}

/** A link as it may be put into the question: one line, no control characters, at most 400 characters. */
export const linkText = (link: string) => plainText(link, 400)

/**
 * The question to Claude. It cannot open a link and sees only this text and the picture, so the
 * question says so, names the fields and asks for nothing but one JSON object.
 */
export function readingPrompt(input: { link?: string; image?: boolean }): string {
  const link = input.link ? linkText(input.link) : ''
  return [
    'Du hjälper till att läsa av en möbel så att den kan ritas i rätt storlek i en 3D-modell av ett hus.',
    input.image
      ? 'Bilden är en skärmbild eller ett foto av en sida i en butik på nätet. Läs möbelns namn, mått, färg och material ur bilden.'
      : 'Du har ingen bild. Du kan inte öppna länken, men adressen kan avslöja vilken möbel det är. Känner du igen möbeln kan du ange dess mått ur minnet.',
    ...(link ? [`Länk (du kan inte öppna den): ${link}`] : []),
    'Bredd är det längsta måttet framifrån, djup är framifrån och bakåt, höjd är totalhöjden från golvet. Alla mått i hela centimeter.',
    'Svara med ett enda JSON-objekt och ingenting annat, med exakt de här fälten:',
    '{"sort": "soffa" | "fatolj" | "bord" | "sang" | "hylla" | "skap" | "annat", "namn": "kort namn på svenska, högst 40 tecken", "bredd": 0, "djup": 0, "hojd": 0, "farg_hex": "#rrggbb", "farg_namn": "färgen med ett ord", "material": "ett eller två ord", "saker": {"bredd": "saker" | "osaker", "djup": "saker" | "osaker", "hojd": "saker" | "osaker"}}',
    'Skriv "saker" bara för ett mått som du faktiskt kan läsa i bilden. Ett mått som du minns, räknar ut eller gissar är "osaker". Saknas ett mått helt: sätt det till 0.',
    'Exempel: {"sort": "soffa", "namn": "Soffa 3-sits", "bredd": 228, "djup": 95, "hojd": 83, "farg_hex": "#8a8f86", "farg_namn": "grågrön", "material": "tyg", "saker": {"bredd": "saker", "djup": "saker", "hojd": "osaker"}}',
  ].join('\n')
}
