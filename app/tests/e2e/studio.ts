// Helpers for tests that drive the 3D studio.
import { expect, type Page } from '@playwright/test'

/** Where the example house opens in the studio; `hus=<sample id>` in the params opens another sample. */
export const STUDIO_PATH = process.env.E2E_STUDIO_PATH ?? '/exempel'

/** The studio URL in test mode: pinned date, hour and quality (see src/engine/testMode.tsx). */
export function studioUrl(params: Record<string, string | number> = {}) {
  // E2E_PARAMS adds to every URL, e.g. "lat=59.3&lon=18.1" to try the pictures under another sun
  const extra = Object.fromEntries(new URLSearchParams(process.env.E2E_PARAMS ?? ''))
  const q = new URLSearchParams({ e2e: '1', ...extra, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })
  const [path, hash = ''] = STUDIO_PATH.split('#')
  return `${path}?${q}${hash ? `#${hash}` : ''}`
}

/**
 * Opens the studio with the picture at exactly 800 x 500 and everything drawn over the picture
 * (labels, hints, compass) hidden, so a screenshot of the canvas holds the 3D scene only.
 *
 * The picture is pinned to the bottom right corner of the window. In the page flow it sits below
 * the header and the toolbars, whose heights are fractions of a pixel, and a screenshot of an
 * element at y = 229.6 comes out 501 rows tall, with one row of page background on top. Pinned to
 * whole pixels the golden does not change when something above the picture does.
 * The rounded corners are squared off for the same reason: they blend with whatever is behind.
 */
export async function openStudio(page: Page, params: Record<string, string | number> = {}) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto(studioUrl(params))
  await page.addStyleTag({
    content: `
      .viewer .canvas { box-sizing: content-box !important; width: 800px !important; height: 500px !important; min-height: 0 !important; flex: none !important;
        position: fixed !important; right: 0 !important; bottom: 0 !important; z-index: 1000 !important; border-radius: 0 !important; }
      .viewer .canvas > *:not(:has(canvas)) { visibility: hidden !important; }
    `,
  })
  await page.waitForFunction(() => window.__studio?.ready === true, null, { timeout: 90_000 })
  await settle(page)
  return { errors }
}

/** Waits until the camera has stood still for a good second and frames keep coming. */
export async function settle(page: Page) {
  await page.evaluate(() => { delete (window as unknown as { __settle?: unknown }).__settle })
  await page.waitForFunction(() => {
    const s = window.__studio
    if (!s?.ready) return false
    const w = window as unknown as { __settle?: { key: string; at: number; frames: number } }
    const key = JSON.stringify(s.camera())
    const now = performance.now()
    const st = (w.__settle ??= { key: '', at: now, frames: s.frames })
    if (st.key !== key) { st.key = key; st.at = now; st.frames = s.frames; return false }
    return now - st.at > 1500 && s.frames - st.frames >= 6
  }, null, { timeout: 60_000, polling: 100 })
}

export const canvas = (page: Page) => page.locator('.viewer .canvas canvas')

/** A golden screenshot of the canvas only. */
export async function golden(page: Page, name: string) {
  await settle(page)
  await expect.soft(canvas(page)).toHaveScreenshot(`${name}.png`)
}
