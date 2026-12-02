/// <reference types="vite/client" />

// The build settings the app knows. Read them through app/env.ts, never directly.
interface ImportMetaEnv {
  readonly VITE_ARTIFACT?: string
  readonly VITE_HOUSE?: string
  readonly VITE_ROUTER?: string
  readonly VITE_API_BASE?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_ANALYSIS?: string
  readonly VITE_MAPS_PROVIDER?: string
  readonly VITE_GOOGLE_MAPS_KEY?: string
}
