// Ids: opaque, stable, generated once and stored. Never derived from array order or names.
import type { Id } from './types'

/** Prefixes are only a reading aid in JSON and logs. Code must never parse an id. */
export type IdPrefix =
  | 'prj' | 'doc' | 'view' | 'run' | 'lvl' | 'wall' | 'open' | 'room' | 'div' | 'col' | 'fix' | 'stair'
  | 'roof' | 'sky' | 'plat' | 'steps' | 'chim' | 'gut' | 'lamp' | 'out' | 'plot' | 'site' | 'idea' | 'furn' | 'gard' | 'share'

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** 12 characters of base 36 from a random UUID: about 62 bits, plenty within one project. */
function shortRandom(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (!c?.randomUUID) throw new Error('crypto.randomUUID is not available in this runtime')
  const hex = c.randomUUID().replace(/-/g, '')
  let n = BigInt('0x' + hex)
  let out = ''
  for (let i = 0; i < 12; i++) {
    out += ALPHABET[Number(n % 36n)]
    n /= 36n
  }
  return out
}

/** A new id: 'wall_k3j9x0q2m1ab'. */
export function newId(prefix: IdPrefix): Id {
  return `${prefix}_${shortRandom()}`
}

/** A full UUID, for things that become database keys or parts of URLs (project, share). */
export function newUuid(): Id {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (!c?.randomUUID) throw new Error('crypto.randomUUID is not available in this runtime')
  return c.randomUUID()
}

export type IdFactory = (prefix: IdPrefix) => Id

/**
 * Deterministic ids for samples, fixtures and tests: 'wall_demo0001', 'wall_demo0002', ...
 * Real projects use newId.
 */
export function sequentialIds(tag: string): IdFactory {
  const counters = new Map<string, number>()
  return prefix => {
    const n = (counters.get(prefix) ?? 0) + 1
    counters.set(prefix, n)
    return `${prefix}_${tag}${String(n).padStart(4, '0')}`
  }
}

/** Every id found on an object with an `id` string, anywhere inside value. */
export function collectIds(value: unknown, out: Id[] = []): Id[] {
  if (Array.isArray(value)) {
    for (const v of value) collectIds(v, out)
  } else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>
    if (typeof o.id === 'string') out.push(o.id)
    for (const k in o) collectIds(o[k], out)
  }
  return out
}
