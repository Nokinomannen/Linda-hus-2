import { defineConfig } from '@playwright/test'

// One worker, one browser, software rendering: the goldens are valid only for Linux + SwiftShader +
// this Chromium build (@playwright/test 1.63.0). Never regenerate them on a machine with a real GPU.
// `npm run test:e2e` first builds dist-e2e with VITE_HOUSE=none: the plain sample studio the
// goldens were made with, without the gift chrome. The tests run against `vite preview` of that
// folder (the built files), never the dev server.
const port = Number(process.env.E2E_PORT ?? 4181)

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 150_000,
  reporter: [['list']],
  expect: { timeout: 30_000, toHaveScreenshot: { maxDiffPixelRatio: 0.02, animations: 'disabled' } },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: `npx vite preview --outDir dist-e2e --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
