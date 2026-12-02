// A finger on an iPad: a double tap flies in towards what was tapped, a single tap only selects,
// and a drag or a pinch never flies. Real touch input through CDP (Input.dispatchTouchEvent), with
// the timestamps of a person's taps: the gesture code times taps by the events' own time.
// No screenshot is compared: the camera's position says what happened.
import { devices, expect, test, type CDPSession, type Page } from '@playwright/test'
import { settle, studioUrl } from './studio'

const IPAD = { ...devices['iPad Pro 11 landscape'], deviceScaleFactor: 1 }
test.use({ viewport: IPAD.viewport, userAgent: IPAD.userAgent, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })

type Pt = { x: number; y: number }
const camera = (page: Page) => page.evaluate(() => window.__studio!.camera().position)
const moved = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

function finger(cdp: CDPSession) {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[], t: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id, radiusX: 8, radiusY: 8, force: 1 })), timestamp: t })
  return {
    /** a tap of 60 ms starting at `t` (seconds) */
    async tap(p: Pt, t: number) { await send('touchStart', [p], t); await send('touchEnd', [], t + 0.06) },
    async drag(from: Pt, dx: number, t: number) {
      await send('touchStart', [from], t)
      for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: from.x + (dx * i) / 8, y: from.y }], t + i * 0.016)
      await send('touchEnd', [], t + 0.15)
    },
    /** two fingers 80 px apart, spread by `spread` px each over 80 ms */
    async pinch(c: Pt, t: number, spread = 20) {
      await send('touchStart', [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }], t)
      for (let i = 1; i <= 5; i++) await send('touchMove', [{ x: c.x - 40 - (i * spread) / 5, y: c.y }, { x: c.x + 40 + (i * spread) / 5, y: c.y }], t + i * 0.016)
      await send('touchEnd', [], t + 0.1)
    },
  }
}

test('touch: a double tap flies in, a single tap selects, a drag and two fingers do not fly', async ({ page, context }) => {
  await page.goto(studioUrl())
  await page.waitForFunction(() => window.__studio?.ready === true, null, { timeout: 90_000 })
  const offer = page.locator('#offer-no')
  if (await offer.count()) await offer.click()
  await settle(page)
  const box = (await page.locator('.viewer .canvas canvas').boundingBox())!
  const spot = { x: Math.round(box.x + box.width * 0.5), y: Math.round(box.y + box.height * 0.55) }
  const f = finger(await context.newCDPSession(page))
  const now = () => Date.now() / 1000
  const back = async () => { await page.click('#reset-view'); await settle(page) }

  // a single tap: something may be selected, the camera stays
  let c0 = await camera(page)
  await f.tap(spot, now())
  await settle(page)
  expect(moved(c0, await camera(page))).toBeLessThan(2)
  // two taps too far apart in time are two single taps
  await back()
  c0 = await camera(page)
  { const t = now(); await f.tap(spot, t); await f.tap(spot, t + 0.6) }
  await settle(page)
  expect(moved(c0, await camera(page))).toBeLessThan(2)

  // a double tap: two taps 150 ms apart at the same point
  await back()
  c0 = await camera(page)
  { const t = now(); await f.tap(spot, t); await f.tap(spot, t + 0.15) }
  await settle(page)
  const flown = moved(c0, await camera(page))
  expect(flown).toBeGreaterThan(4)

  // a drag with a tap right after where it ended turns the view as far as the drag alone
  await back()
  c0 = await camera(page)
  { const t = now(); await f.drag(spot, 96, t); await f.tap({ x: spot.x + 96, y: spot.y }, t + 0.25) }
  await settle(page)
  const dragTap = moved(c0, await camera(page))
  await back()
  c0 = await camera(page)
  await f.drag(spot, 96, now())
  await settle(page)
  expect(Math.abs(dragTap - moved(c0, await camera(page)))).toBeLessThan(2)

  // two fingers down and up twice in quick succession (a pinch that hardly moved) are no double tap
  await back()
  c0 = await camera(page)
  { const t = now(); await f.pinch(spot, t, 0); await f.pinch(spot, t + 0.15, 0) }
  await settle(page)
  expect(moved(c0, await camera(page))).toBeLessThan(2)
})
