import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './ErrorBoundary'

/**
 * The frame around the studio: the page gets the full height, with no header and no footer, so
 * the picture has the whole screen.
 */
export function Shell() {
  const { pathname } = useLocation()
  return (
    <div className="shell studio">
      <main>
        {/* the route sits in its own boundary; moving to another page clears a failure */}
        <ErrorBoundary resetKey={pathname}>
          <Suspense fallback={<p className="muted page-loading">Hämtar sidan…</p>}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}
