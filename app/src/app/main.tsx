import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppRouter } from './router'
import { env } from './env'
import { sampleById } from '../samples'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/shell.css'

// the page carries the house's name
document.title = sampleById(env.house)?.name ?? document.title

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppRouter><App /></AppRouter>
  </StrictMode>,
)
