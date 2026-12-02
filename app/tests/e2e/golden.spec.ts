// Golden screenshots of the reference house: the regression net for the engine refactor.
// Canvas only, 800 x 500, quality Låg, pinned sun. Update on purpose only:
//   flock /tmp/nyahuset-heavy.lock npm run test:e2e:update
import { expect, test } from '@playwright/test'
import { canvas, golden, openStudio } from './studio'

test('@golden day: overview, street, both plans and a walk indoors', async ({ page }) => {
  const { errors } = await openStudio(page)
  const box = await canvas(page).boundingBox()
  // exactly 800 x 500 on whole pixels (see openStudio)
  expect(box && [box.x, box.y, box.width, box.height]).toEqual([479, 299, 800, 500])

  await golden(page, 'snett')

  // the scene digest: cheap, exact and independent of the GPU (it catches "the refactor dropped the roof")
  const digest = await page.evaluate(() => window.__studio!.stats())
  expect(digest.meshes).toBeGreaterThan(100)
  expect.soft(JSON.stringify(digest, null, 1) + '\n').toMatchSnapshot('scene-digest.json')

  await page.click('#view-gata')
  await golden(page, 'gata')

  await page.click('#view-plan0')
  await golden(page, 'plan0')

  await page.click('#view-plan1')
  await golden(page, 'plan1')

  // walking: in from the overview, then straight to the kitchen
  await page.click('#view-snett')
  await page.click('#walk-go')
  await expect(page.locator('#walk-start')).toBeVisible({ timeout: 30_000 })
  await page.selectOption('#walk-start', '0|Kök')
  await golden(page, 'ga-kok')

  expect(errors).toEqual([])
})

test('@golden night: the garden side with the lamps on', async ({ page }) => {
  const { errors } = await openStudio(page, { date: '2026-12-21', hour: 20 })
  await page.click('#view-tradgard')
  await golden(page, 'natt-tradgard')
  expect(errors).toEqual([])
})
