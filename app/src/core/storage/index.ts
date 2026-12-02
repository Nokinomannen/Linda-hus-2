// The storage contract: the types the design save queue speaks, and bringing an idea up to date
// with a changed model. The project store drivers (IndexedDB, memory, hosted) are not part of this
// app: the house's ideas are kept by features/studio/design/houseSave.ts.
// Pure TypeScript: no React, no three.js.
export * from './types'
export { orphansOf, reconcileIdea, type Orphan, type ReconcileResult } from './reconcile'
