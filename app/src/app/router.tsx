import type { ReactNode } from 'react'
import { BrowserRouter, HashRouter, MemoryRouter } from 'react-router-dom'
import { env } from './env'

/** Where the app starts: the house (env.house) in the studio. */
export const housePath = (house: string) => `/exempel?hus=${encodeURIComponent(house)}`

/**
 * One switch for where the route lives (env.router):
 *   browser  real URLs; the host must answer every path with index.html
 *   hash     everything after #, for a static folder with no rewrite rule
 *   memory   no URL at all, for the published artifact
 */
export function AppRouter({ children }: { children: ReactNode }) {
  if (env.router === 'memory') return <MemoryRouter initialEntries={[housePath(env.house)]}>{children}</MemoryRouter>
  if (env.router === 'hash') return <HashRouter>{children}</HashRouter>
  // './' (a build that can sit in any folder) has no fixed base path to give the router
  const basename = env.base.startsWith('/') && env.base !== '/' ? env.base.replace(/\/$/, '') : undefined
  return <BrowserRouter basename={basename}>{children}</BrowserRouter>
}
