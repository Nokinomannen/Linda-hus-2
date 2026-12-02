// The single place that reads import.meta.env. Everything else imports `env` from here, so the
// build settings are listed, typed and defaulted in one file.
//
// Every VITE_* value is inlined into the client bundle: never put a secret in one.

export type RouterKind = 'browser' | 'hash' | 'memory'

const raw = import.meta.env
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)
const flag = (v: unknown) => { const s = str(v); return s !== undefined && s !== '0' && s !== 'false' }
function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = str(v)
  return s !== undefined && (allowed as readonly string[]).includes(s) ? (s as T) : fallback
}

/** Built for a published Claude artifact: no reliable URL, capabilities from the host frame. */
const artifact = flag(raw.VITE_ARTIFACT)

/**
 * The app is one house in the studio. This is the sample it opens (samples/index.ts); VITE_HOUSE
 * names another one for a build.
 */
const BRANCH_HOUSE = 'huset'
/** The anonymised sample the golden screenshots were made with (tests/e2e): the house of a VITE_HOUSE=none build. */
const GOLDEN_HOUSE = 'exempelhus'
const houseSetting = str(raw.VITE_HOUSE) ?? BRANCH_HOUSE

export const env = {
  /** `vite dev` */
  dev: raw.DEV,
  /** the base path the app is served from, with a trailing slash ('/' or './') */
  base: raw.BASE_URL,
  artifact,
  /** the sample house the app opens in the studio */
  house: houseSetting === 'none' ? GOLDEN_HOUSE : houseSetting,
  /**
   * The gift chrome, with the ideas saved in the artifact's database or this browser. On unless
   * VITE_HOUSE=none: that build is the plain sample studio the golden screenshots were made with
   * (tests/e2e), where nothing is kept.
   */
  gift: houseSetting !== 'none',
  /**
   * VITE_ROUTER = browser | hash | memory. The artifact keeps the route in memory because its
   * frame has no URL of its own.
   */
  router: oneOf<RouterKind>(raw.VITE_ROUTER, ['browser', 'hash', 'memory'], artifact ? 'memory' : 'browser'),
} as const

export type Env = typeof env
