// Asking Claude to read a piece of furniture off a screenshot or a link.
//
// Inside the published artifact the page asks through the `sample` capability: one call, the
// question from core/import and at most one picture. Claude there cannot browse: it sees only the
// question and the picture. Anywhere else (local preview, a saved copy of the page) there is no
// reader, and "Från nätet" is not offered.
//
// The answer is data: it goes through parseReading and comes back as a checked piece. A failed
// call rejects with the capability's `{ code }`, which core/import/errors.ts turns into words. The
// page never asks twice by itself.
//
// Test mode (`?e2e=1`, engine/testMode) with `&las=...` puts a stand-in reader in place of Claude,
// so the whole flow can be tested in a browser without it: see fakeReader below.
import { parseReading, readingPrompt, type ProductReading } from '../../../core/import'
import { testMode } from '../../../engine/testMode'
import { capability } from '../../../shared'

export interface PieceReader {
  /** the pictures this view can send, or null when it can send none (then only the link is offered) */
  images: { mediaTypes: string[]; maxBytes: number } | null
  /** rejects with `{ code }` (the capability's codes; 'image_rejected' for a picture this view cannot send) */
  read(input: { image?: Blob; link?: string }, signal: AbortSignal): Promise<ProductReading>
}

/** The part of the `sample` capability used here. */
interface SampleCap {
  json(input: string, opts?: { images?: Blob[]; signal?: AbortSignal; modelTier?: 'quick' | 'default' | 'complex' }): Promise<unknown>
  limits(): Promise<{ images?: { maxCount: number; maxInputBytes?: number; maxBytes?: number; mediaTypes: string[] } }>
}

/** Set when a call was turned down for good (she said no, Claude is not offered here): "Från nätet" goes for the rest of the visit. */
let turnedDown = false
export const readerTurnedDown = () => turnedDown
export function markTurnedDown() { turnedDown = true }

function query(): URLSearchParams {
  try {
    const hash = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?')) : ''
    return new URLSearchParams(window.location.search || hash)
  } catch { return new URLSearchParams() }
}

/** What the stand-in reader answers with `las=ok`: a sofa whose height it was unsure of. */
export const FAKE_ANSWER = { sort: 'soffa', namn: 'Soffa Provsits', bredd: 228, djup: 95, hojd: 83, farg_hex: '#8a8f86', farg_namn: 'grågrön', material: 'tyg', saker: { bredd: 'saker', djup: 'saker', hojd: 'osaker' } }

/**
 * The stand-in for tests. `las=ok` answers FAKE_ANSWER after a moment; `las=<code>` rejects with
 * that code (not_granted, rate_limited, refused, invalid_json, image_rejected ...); `las=vanta`
 * never answers, so Avbryt can be tried. `&lasms=` sets the wait.
 */
function fakeReader(mode: string, ms: number): PieceReader {
  return {
    images: { mediaTypes: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 20 * 1024 * 1024 },
    read: (input, signal) => new Promise<ProductReading>((resolve, reject) => {
      const stop = () => { clearTimeout(t); reject({ code: 'cancelled', message: 'aborted' }) }
      if (signal.aborted) { reject({ code: 'cancelled', message: 'aborted' }); return }
      const t = setTimeout(() => {
        signal.removeEventListener('abort', stop)
        if (mode === 'vanta') return
        if (mode === 'ok') resolve(parseReading(FAKE_ANSWER, { weak: !input.image }))
        else reject({ code: mode, message: 'test' })
      }, ms)
      signal.addEventListener('abort', stop, { once: true })
    }),
  }
}

async function claudeReader(): Promise<PieceReader | null> {
  const sample = await capability<SampleCap>('sample')
  if (!sample || typeof sample.json !== 'function') return null
  let images: PieceReader['images'] = null
  try {
    const l = await sample.limits()
    if (l?.images && Array.isArray(l.images.mediaTypes) && l.images.mediaTypes.length) images = { mediaTypes: l.images.mediaTypes, maxBytes: l.images.maxInputBytes ?? l.images.maxBytes ?? 20 * 1024 * 1024 }
  } catch { images = null }
  return {
    images,
    async read(input, signal) {
      const image = input.image
      if (image && (!images || !images.mediaTypes.includes(image.type) || image.size > images.maxBytes)) throw { code: 'image_rejected', message: 'this view cannot send the picture' }
      const prompt = readingPrompt({ link: input.link, image: !!image })
      const answer = await sample.json(prompt, { ...(image ? { images: [image] } : {}), signal, modelTier: 'default' })
      // a link alone is never more than a memory of the product: every measure is to be checked
      return parseReading(answer, { weak: !image })
    },
  }
}

let cached: Promise<PieceReader | null> | null = null
/** The reader of this view, or null when there is none. Never rejects. */
export function pieceReader(): Promise<PieceReader | null> {
  if (!cached) {
    const q = testMode ? query() : null
    const mode = q?.get('las')
    cached = mode ? Promise.resolve(fakeReader(mode, Number(q?.get('lasms')) || 400)) : claudeReader().catch(() => null)
  }
  return cached
}
