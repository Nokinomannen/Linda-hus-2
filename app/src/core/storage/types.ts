// ProjectStore: the one way the app reads and writes a customer's projects.
//
// Every feature codes against this interface and never against IndexedDB, Supabase or
// localStorage. Three drivers satisfy it: local (IndexedDB, the default), memory (tests and the
// artifact preview) and hosted (Supabase, written by the backend lane, see hostedDriver.ts).
//
// What is stored, per project:
//
//   the project document   HouseProject without its ideas: meta, documents, analysis, model.
//                          One revision counter (`rev`), checked on every save.
//   designs                one record per Idea, each with its own `rev`. An idea carries
//                          `modelRev`, the model revision it was made against.
//   files                  bytes under a key: uploaded documents, underlay images, thumbnails.
//   shares                 records that make a share link work.
//
// Callers always see whole HouseProjects: getProject puts the ideas back into `design.ideas`.
// The split exists so the studio (which only writes designs) and the 2D check (which only writes
// the model) can never overwrite each other, and so an autosave sends one idea, not the project.
//
// Optimistic concurrency: a write names the revision it was based on. If the stored revision is
// another one, the write is refused with ConflictError and nothing is changed. The caller then
// loads the latest version and decides (merge, ask the customer, or overwrite on purpose).
//
// Two projects never see each other's data: every design, file and share is addressed by project
// id, and nothing is ever looked up by its own id alone (except a share, whose id is the secret).
import type { Audience, ConfirmedModel, Design, FeatureFlags, GeoPosition, HouseProject, ISOTime, Id, Idea, ProjectMeta } from '../model'

export type StoreKind = 'local' | 'memory' | 'hosted'

/** What a driver can do, so the UI can explain itself ("sparas bara i den här webbläsaren"). */
export interface StoreCapabilities {
  /** survives a reload of the page */
  durable: boolean
  /** the same projects on another device after signing in */
  sync: boolean
  /** none: no share links. this_device: links open only in this browser. link: anyone with the link. */
  sharing: 'none' | 'this_device' | 'link'
  /** has users (store.auth is present) */
  accounts: boolean
  /** watchProject also reports changes made in other tabs or on other devices */
  live: boolean
}

// ---------------------------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------------------------

/** One row of the project list. Never contains documents or the model itself. */
export interface ProjectSummary {
  id: Id
  name: string
  audience: Audience
  dwelling?: ProjectMeta['dwelling']
  ownerId: Id | null
  createdAt: ISOTime
  /** the latest save of the project document or of any of its designs */
  updatedAt: ISOTime
  /** revision of the project document */
  rev: number
  /** `model.rev`, or null while there is no confirmed model */
  modelRev: number | null
  documentCount: number
  designCount: number
  /** key of a file of kind 'thumbnail', when one has been stored */
  thumbnailKey?: string
}

export interface StoredProject {
  /** whole, migrated to the current schema version, ideas included */
  project: HouseProject
  /** revision of the project document; pass it to saveProject as baseRev */
  rev: number
  /** revision per idea id; pass an idea's to putDesign as baseRev */
  designRevs: Record<Id, number>
}

export interface SaveResult {
  /** the new revision */
  rev: number
  /** what the store wrote into meta.updatedAt */
  updatedAt: ISOTime
}

// ---------------------------------------------------------------------------------------------
// Designs (one stored record per Idea)
// ---------------------------------------------------------------------------------------------

export interface DesignSummary {
  id: Id
  projectId: Id
  name: string
  createdAt: ISOTime
  updatedAt: ISOTime
  createdBy: Idea['createdBy']
  /** the store's revision of this idea */
  rev: number
  /** the model revision the idea was made against (Idea.modelRev) */
  modelRev: number
  /** true when the project's model has another revision now; see PutDesignResult.stale */
  stale: boolean
}

export interface StoredDesign {
  projectId: Id
  idea: Idea
  rev: number
}

export interface PutDesignResult {
  /** the idea's new revision */
  rev: number
  /** the project's current model revision; null when it has no model */
  modelRev: number | null
  /**
   * The idea was saved, but it was made against another model revision than the current one
   * (the plan was corrected in the meantime). The idea is never refused for this reason, because
   * that would throw away the customer's work. The studio must reconcile: drop what points at
   * elements that no longer exist (reconcile.ts), tell the customer, and save again with the
   * current modelRev.
   */
  stale: boolean
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

/**
 * document   an upload from the customer (DocumentFile.storageKey is the key)
 * page       a rendered page of a document
 * underlay   the image the 2D check draws under the draft: key 'underlay/<viewId>.png'
 * thumbnail  small picture for the project list
 * snapshot   a picture taken in the studio
 * photo      a picture the customer added (a product, a room)
 * site       cached map data for the surroundings: key 'site/<provider>.json'
 */
export type FileKind = 'document' | 'page' | 'underlay' | 'thumbnail' | 'snapshot' | 'photo' | 'site' | 'other'

export type FileData = Blob | ArrayBuffer | Uint8Array

export interface NewFile {
  kind: FileKind
  /** the file name the customer sees */
  name: string
  mime: string
  /**
   * Where to keep it. Give a key to make the write repeatable ('underlay/<viewId>.png' replaces
   * the earlier image). Leave it out for an upload and the store makes one ('document/<uuid>.pdf').
   * Letters, digits, '.', '_', '-' and '/' only, no '..', at most 200 characters.
   */
  key?: string
}

export interface FileRef {
  projectId: Id
  /** unique within the project; meaningless outside it */
  key: string
  kind: FileKind
  name: string
  mime: string
  bytes: number
  /** hex, of the stored bytes */
  sha256: string
  createdAt: ISOTime
}

// ---------------------------------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------------------------------

export interface NewShare {
  /** the idea a visitor sees; null: whichever idea is active when they open the link */
  ideaId?: Id | null
  /** v1 only has 'view' */
  mode?: 'view' | 'edit'
  expiresAt?: ISOTime | null
}

export interface ShareRecord {
  /** the id in the share URL. Unguessable: it is the only thing that protects the link. */
  shareId: Id
  projectId: Id
  ideaId: Id | null
  mode: 'view' | 'edit'
  createdAt: ISOTime
  expiresAt: ISOTime | null
  revokedAt: ISOTime | null
}

/**
 * Everything a visitor of a share link gets. Never the documents, the analysis, the address
 * text, the owner or any other idea than the shared one.
 */
export interface SharedView {
  share: ShareRecord
  /** the project's display name */
  name: string
  locale: string
  dwelling?: ProjectMeta['dwelling']
  features: FeatureFlags
  /** for the sun; rounded to about 100 m so it does not point at a door */
  geo?: GeoPosition
  model: ConfirmedModel
  /** exactly one idea (the shared one) and it is the active one; no ideas when the project has none */
  design: Design
}

// ---------------------------------------------------------------------------------------------
// Changes and users (optional parts)
// ---------------------------------------------------------------------------------------------

export interface StoreChange {
  projectId: Id
  what: 'project' | 'design' | 'design_deleted' | 'active_design' | 'file' | 'file_deleted' | 'project_deleted'
  /** design changes: the idea; file changes: the key */
  id?: string
  /** the new revision, for project and design */
  rev?: number
  /** here: written through this store object. elsewhere: another tab or device. */
  origin: 'here' | 'elsewhere'
}

export interface StoreUser {
  id: Id
  /** signed in without an account ("prova utan konto") */
  anonymous: boolean
  email?: string
}

/** Present on drivers with accounts. The hosted driver may offer more than this. */
export interface StoreAuth {
  currentUser(): Promise<StoreUser | null>
  signInAnonymously(): Promise<StoreUser>
  /** sends a sign-in link; an anonymous user keeps their projects */
  signInWithEmail(email: string): Promise<void>
  signOut(): Promise<void>
  onChange(listener: (user: StoreUser | null) => void): () => void
}

// ---------------------------------------------------------------------------------------------
// The interface
// ---------------------------------------------------------------------------------------------

export interface ProjectStore {
  readonly kind: StoreKind
  readonly capabilities: StoreCapabilities

  // ---- projects ----

  /** Newest first. Only the caller's own projects. */
  listProjects(): Promise<ProjectSummary[]>
  /**
   * Stores a new project under `project.meta.id` at revision 1. Ideas in `design.ideas` become
   * designs at revision 1. Throws AlreadyExistsError when the id is taken.
   */
  createProject(project: HouseProject): Promise<StoredProject>
  /** null when there is no such project (or it is not the caller's). Runs migrateProject; does not validate. */
  getProject(id: Id): Promise<StoredProject | null>
  /**
   * Saves meta, documents, analysis, model and modules. Does NOT save `design.ideas` (use
   * putDesign) and keeps the stored `design.activeIdeaId` (use setActiveDesign).
   * Throws ConflictError when the stored revision is not baseRev, NotFoundError when the project
   * is gone. The object passed in is not changed.
   */
  saveProject(project: HouseProject, baseRev: number): Promise<SaveResult>
  /** Removes the project with its designs, files and shares. No error when it does not exist. */
  deleteProject(id: Id): Promise<void>

  // ---- designs ----

  /** Oldest first, the order of `design.ideas`. */
  listDesigns(projectId: Id): Promise<DesignSummary[]>
  getDesign(projectId: Id, ideaId: Id): Promise<StoredDesign | null>
  /**
   * baseRev null creates the idea (ConflictError when it exists). A number updates it and must
   * equal the stored revision (ConflictError otherwise; latestRev is null when the idea has been
   * deleted). NotFoundError when the project is gone. An idea made against an outdated model
   * revision is stored and reported as `stale`, see PutDesignResult.
   */
  putDesign(projectId: Id, idea: Idea, baseRev: number | null): Promise<PutDesignResult>
  /** No error when it does not exist. Clears the active idea when it was this one. */
  deleteDesign(projectId: Id, ideaId: Id): Promise<void>
  /** Which idea opens first. Last write wins; the project revision is not changed. */
  setActiveDesign(projectId: Id, ideaId: Id | null): Promise<void>

  // ---- files ----

  /** Stores bytes. With a key that exists, the file is replaced. NotFoundError when the project is gone. */
  putFile(projectId: Id, data: FileData, file: NewFile): Promise<FileRef>
  getFile(projectId: Id, key: string): Promise<Blob | null>
  listFiles(projectId: Id, kind?: FileKind): Promise<FileRef[]>
  /**
   * A URL an <img> or pdf.js can load: an object URL locally (call URL.revokeObjectURL when done),
   * a short-lived signed URL when hosted. null when there is no such file.
   */
  fileUrl(projectId: Id, key: string): Promise<string | null>
  deleteFile(projectId: Id, key: string): Promise<void>

  // ---- shares ----

  /** Throws NotSupportedError when capabilities.sharing is 'none'. The caller also sets meta.share and saves. */
  createShare(projectId: Id, share?: NewShare): Promise<ShareRecord>
  listShares(projectId: Id): Promise<ShareRecord[]>
  revokeShare(projectId: Id, shareId: Id): Promise<void>
  /**
   * What a visitor sees: the current model and the shared idea. null when the share does not
   * exist, is revoked or expired, or the project has no model. Needs no sign-in.
   */
  getShared(shareId: Id): Promise<SharedView | null>

  // ---- optional ----

  /** Calls the listener after every change to the project. Returns the function that stops it. */
  watchProject?(projectId: Id, listener: (change: StoreChange) => void): () => void
  auth?: StoreAuth
  /** Releases connections. The store must not be used afterwards. */
  close?(): Promise<void>
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export type StoreErrorCode = 'conflict' | 'not_found' | 'already_exists' | 'not_supported' | 'invalid' | 'quota' | 'unavailable'

/** `message` is English for logs; `userMessage` is Swedish and can be shown as it is. */
export class StoreError extends Error {
  constructor(
    public readonly code: StoreErrorCode,
    message: string,
    public readonly userMessage: string,
  ) {
    super(message)
    this.name = 'StoreError'
  }
}

/** Somebody else saved first. Nothing was written. */
export class ConflictError extends StoreError {
  constructor(
    public readonly what: 'project' | 'design',
    /** the revision that is stored now; null when the thing has been deleted */
    public readonly latestRev: number | null,
    /** the revision the caller based the write on; null for a create */
    public readonly baseRev: number | null,
  ) {
    super(
      'conflict',
      `${what} was changed elsewhere (stored revision ${latestRev}, write based on ${baseRev})`,
      'Det här har ändrats på ett annat ställe sedan du öppnade det. Ladda om för att se den senaste versionen.',
    )
    this.name = 'ConflictError'
  }
}

export class NotFoundError extends StoreError {
  constructor(what: string) {
    super('not_found', `${what} does not exist`, 'Det du letar efter finns inte kvar.')
    this.name = 'NotFoundError'
  }
}

export class AlreadyExistsError extends StoreError {
  constructor(what: string) {
    super('already_exists', `${what} already exists`, 'Det finns redan ett projekt med samma id.')
    this.name = 'AlreadyExistsError'
  }
}

export class NotSupportedError extends StoreError {
  constructor(what: string) {
    super('not_supported', `${what} is not supported by this store`, 'Det här går inte att göra i det här läget.')
    this.name = 'NotSupportedError'
  }
}

export const isStoreError = (e: unknown, code?: StoreErrorCode): e is StoreError =>
  e instanceof StoreError && (code === undefined || e.code === code)
