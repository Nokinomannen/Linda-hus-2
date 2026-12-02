// The route table, and nothing else. This app is one house in the 3D studio: the studio is the
// only route and every other path leads back to it.
import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { env } from './env'
import { housePath } from './router'
import { Shell } from './Shell'

const Studio = lazy(() => import('../features/studio'))

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/exempel" element={<Studio />} />
        <Route path="*" element={<Navigate to={housePath(env.house)} replace />} />
      </Route>
    </Routes>
  )
}
