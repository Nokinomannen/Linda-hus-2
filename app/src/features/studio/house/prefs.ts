// What the house build remembers on this device, beside her ideas: that she has seen the welcome,
// which tips she has had, the last place she was in and the "Större text" switch. Every read and
// write is wrapped: in a private window, or with site data blocked, localStorage can be missing or
// throw, and the page then works as on a first visit without remembering anything.

const PREFIX = 'planvy:hus:'

export function readPref<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw == null ? null : (JSON.parse(raw) as T)
  } catch {
    return null
  }
}

export function writePref(key: string, value: unknown): boolean {
  try {
    if (value == null) window.localStorage.removeItem(PREFIX + key)
    else window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/** Whether this browser lets the page keep anything at all. */
export function storageWorks(): boolean {
  try {
    const k = `${PREFIX}probe`
    window.localStorage.setItem(k, '1')
    window.localStorage.removeItem(k)
    return true
  } catch {
    return false
  }
}

/** The last place she was in, for the next visit. */
export interface LastPlace { place: 'hus' | 'rum'; floor: number; room?: string; heading?: number }

export type TipId = 'hus' | 'rum' | 'val' | 'ga'

/** How wide she sees while walking: the camera's vertical angle in degrees. 65 shows most of a room from its door. */
export const WALK_FOV = 65, WALK_FOV_MIN = 45, WALK_FOV_MAX = 90
export const clampFov = (v: number) => (Number.isFinite(v) ? Math.min(WALK_FOV_MAX, Math.max(WALK_FOV_MIN, Math.round(v))) : WALK_FOV)
