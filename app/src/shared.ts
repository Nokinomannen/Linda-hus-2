// The platform adapter: what the page can ask its host for. Inside a published Claude artifact the
// host offers capabilities (a database, Claude itself, file storage, downloads); anywhere else they
// are missing and every caller falls back (local storage, a plain download link, AI features hidden).

export interface Sample {
  (input: string, opts?: { images?: Blob[]; modelTier?: 'quick' | 'default' | 'complex' }): Promise<{ text: string }>
  json(input: string, opts?: { images?: Blob[]; modelTier?: 'quick' | 'default' | 'complex' }): Promise<unknown>
  limits(): Promise<{ images?: { maxCount: number; maxBytes: number; mediaTypes: string[] } }>
}
export interface Assets { upload(blob: Blob): Promise<{ id: string; url: string }>; delete(id: string): Promise<void> }
interface ClaudeRuntime { use(name: string): Promise<unknown> }

const runtime = (): ClaudeRuntime | null => (typeof window !== 'undefined' && (window as unknown as { claude?: ClaudeRuntime }).claude) || null

const cache = new Map<string, Promise<unknown>>()
/** A runtime capability, or null where it does not exist (local dev, not granted, no viewer). */
export function capability<T>(name: 'db' | 'sample' | 'assets' | 'user' | 'downloads'): Promise<T | null> {
  if (!cache.has(name)) {
    const rt = runtime()
    cache.set(name, rt ? rt.use(name).catch(() => null) : Promise.resolve(null))
  }
  return cache.get(name) as Promise<T | null>
}

/** Where an uploaded picture shows from. Inside the artifact the stored id is the durable pointer
 *  ("/_blob/<id>" works for every viewer and visit); the url an upload returned is only right for
 *  the view that uploaded it. */
export function assetUrl(p: { id?: string | null; url?: string | null } | null | undefined) {
  if (!p) return ''
  if (p.id && /^[0-9a-f]{32}$/.test(p.id) && runtime()) return `/_blob/${p.id}`
  return p.url ?? ''
}

/** Gives the viewer a file: inside the artifact through the viewer (a plain link download is blocked
 *  by the frame there), anywhere else as a download link. */
export function saveFile(blob: Blob, filename: string) {
  return capability<{ save(f: { filename: string; data: Blob }): Promise<unknown> }>('downloads').then(d => {
    if (d) { d.save({ filename, data: blob }).catch(() => { /* the viewer declined */ }); return }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  })
}

/** Today's local date as YYYY-MM-DD (toISOString gives yesterday's date just after midnight in Sweden). */
export function localDate(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
