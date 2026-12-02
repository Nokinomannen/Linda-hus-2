// Small helpers for the documents list: kinds with their Swedish names, and the scale of a view.
import type { DocumentFile, DocumentKind, HouseProject, ISOTime, Id, ScaleCalibration, SheetView } from './types'

export const DOCUMENT_KINDS: readonly DocumentKind[] = ['floor_plan', 'facade', 'section', 'site_plan', 'photo', 'other']

/** Swedish name of a document kind, as the upload step shows it. */
export const DOCUMENT_KIND_SV: Record<DocumentKind, string> = {
  floor_plan: 'Planritning',
  facade: 'Fasadritning',
  section: 'Sektionsritning',
  site_plan: 'Situationsplan',
  photo: 'Foto',
  other: 'Annat',
}

/** What a document is: the customer's own choice when they made one, else what was detected. */
export function documentKindOf(doc: Pick<DocumentFile, 'declaredKind' | 'detected'>): DocumentKind {
  return doc.declaredKind ?? doc.detected?.kind ?? 'other'
}

/** Documents that have not been replaced by a newer upload. */
export const currentDocuments = (project: Pick<HouseProject, 'documents'>): DocumentFile[] => project.documents.filter(d => !d.supersededBy)

/** Every drawing on every page, with the document and page it is on. */
export function allViews(project: Pick<HouseProject, 'documents'>): { document: DocumentFile; pageIndex: number; view: SheetView }[] {
  return project.documents.flatMap(document => document.pages.flatMap(p => p.views.map(view => ({ document, pageIndex: p.index, view }))))
}

/** The plan views that show a level. */
export const viewsOfLevel = (project: Pick<HouseProject, 'documents'>, levelId: Id) =>
  allViews(project).filter(v => v.view.kind === 'plan' && v.view.levelId === levelId)

/**
 * A scale from two points the customer clicked and the real distance between them.
 * distanceInPageUnits is measured in the page's own units (pt or px).
 */
export function scaleFromTwoPoints(distanceInPageUnits: number, realMetres: number, confirmedAt: ISOTime, userId?: Id): ScaleCalibration {
  if (!(distanceInPageUnits > 0) || !(realMetres > 0)) throw new Error('Both distances must be positive')
  return {
    unitsPerMetre: distanceInPageUnits / realMetres,
    method: 'user_two_points',
    confidence: 1,
    confirmed: { by: 'user', ...(userId ? { userId } : {}), at: confirmedAt },
    checks: [{ method: 'user_two_points', expectedM: realMetres, measuredM: realMetres }],
  }
}

/** Mark a view's scale as confirmed by the customer. MUTATES the view. */
export function confirmScale(view: SheetView, at: ISOTime, userId?: Id): void {
  if (!view.scale) throw new Error('The view has no scale to confirm')
  view.scale.confirmed = { by: 'user', ...(userId ? { userId } : {}), at }
  view.scale.confidence = 1
}

/** True when every plan view of the current floor plans has a confirmed scale. */
export function allPlanScalesConfirmed(project: Pick<HouseProject, 'documents'>): boolean {
  const plans = allViews({ documents: currentDocuments(project) }).filter(v => v.view.kind === 'plan')
  return plans.length > 0 && plans.every(v => !!v.view.scale?.confirmed)
}
