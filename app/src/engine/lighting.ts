// Lighting state shared between the renderer (Render.tsx) and the house (House.tsx), kept apart
// from both so neither has to import the other.
import { useSyncExternalStore } from 'react'

/** A tiny external store for values that live outside React state. */
export function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => { if (v === value) return; value = v; subs.forEach(f => f()) },
    subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  }
}

/** True when the sun is down and the lamps are on. */
export const lightsOn = store(false)
export const useLightsOn = () => useSyncExternalStore(lightsOn.subscribe, lightsOn.get)

/**
 * How much the night lifts the exposure (1 by day), updated by Render.tsx every frame. Unlit
 * overlay lines (the boundaries) divide their colour by it, so they keep their daytime brightness
 * instead of glowing over a dark garden.
 */
export const nightLift = { value: 1 }

/**
 * Bumped by whatever starts moving a shadow caster (a door leaf swinging), so the sun's shadow map
 * follows at once rather than at Render.tsx's next look over the scene.
 */
export const shadowCasters = { version: 0 }

/**
 * The sky as the far view needs it (engine/Distant.tsx), set by Render.tsx's sun every render:
 * linear colours, the direction towards the sun in three.js coordinates, and how strong the sun
 * and the sky's fill light are.
 */
export const skyState = {
  horizon: [0.88, 0.92, 0.96] as [number, number, number],
  zenith: [0.27, 0.46, 0.85] as [number, number, number],
  sun: [7, 6.6, 6.3] as [number, number, number],
  sunDir: [0.3, 0.8, 0.5] as [number, number, number],
  fill: [0.6, 0.62, 0.66] as [number, number, number],
}
