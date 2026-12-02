// The studio's contract: what the 3D page takes in and what it tells its host. Types only.
//
// The studio is one React component that shows a home in 3D and lets the customer walk through
// it and furnish it. It is hosted by three routes, and it cannot tell them apart:
//
//   /p/:id/studio   the customer's own project, after the 2D check     readOnly false
//   /exempel        the sample house                                    readOnly false, nothing is saved
//   /s/:shareId     a visitor of a share link                           readOnly true
//
// The rules:
//   - The studio is controlled. It never loads or saves anything itself: the host gives it the
//     home, the site and the design, and the studio reports every change through
//     onDesignChange. The host decides where the change goes (ProjectStore, nowhere).
//   - The studio reads the house and the site and never writes them. It writes the design only.
//     To correct a wall the customer goes back to the 2D check (StudioRequest 'edit_plan').
//   - A visitor of a share link gets no documents, no analysis and no address: StudioProject
//     has no field for them, on purpose.
import type { ReactElement } from 'react'
import type { ConfirmedModel, Design, Id, ProjectMeta, SiteModel as ProjectSite } from '../../core/model'

// ---------------------------------------------------------------------------------------------
// In
// ---------------------------------------------------------------------------------------------

/**
 * What the studio knows about the home. Deliberately less than a HouseProject.
 *
 *   own project   { meta: project.meta, model: project.model }            (model must not be null)
 *   share link    { meta: { id: view.share.projectId, name: view.name, locale: view.locale,
 *                           dwelling: view.dwelling, geo: view.geo }, model: view.model }
 */
export interface StudioProject {
  meta: Pick<ProjectMeta, 'id' | 'name' | 'locale'> & Partial<Pick<ProjectMeta, 'dwelling' | 'geo' | 'audience'>>
  /**
   * The confirmed model. The studio draws `model.house`. `model.rev` is written into
   * `Idea.modelRev` on every change. `model.site` is NOT read: see StudioProps.site.
   */
  model: ConfirmedModel
}

/** Which parts of the studio are on. An absent flag means on, unless readOnly turns the part off. */
export interface StudioFeatures {
  /** the catalogue: add, move, turn, resize and remove furniture. Off when readOnly. */
  furnish?: boolean
  /** "Möblera åt mig", per room and for the whole home. Off when readOnly. */
  autoFurnish?: boolean
  /** style packs, wall paint and floors. Off when readOnly. */
  colours?: boolean
  /** garden items and the site in view. Off when there is no site. */
  garden?: boolean
  /** add a product from a web link (needs `ai`). Off when readOnly or when `ai` is not available. */
  linkImport?: boolean
  /** several named ideas, and before and after. With false the studio shows the active idea only. */
  ideas?: boolean
  /** walking through the home */
  walk?: boolean
  /** saving a picture of the view */
  snapshot?: boolean
  /** the sun slider and the time of day */
  sun?: boolean
  /** the "Dela" button (the host opens the dialog: StudioRequest 'share'). Off when readOnly. */
  share?: boolean
  /** the "Omgivning" button: address, map and placing the house (StudioRequest 'place_on_map'). Off when readOnly. */
  site?: boolean
  /** the "Rätta ritningen" button (StudioRequest 'edit_plan'). Off when readOnly. */
  editPlan?: boolean
  /** measurements and room sizes on hover */
  measurements?: boolean
  /**
   * The gift build of one house: plainer words, measurements off by default, the walk starts in
   * the entrance hall, furniture sizes in cm and "Som det ser ut i dag" as a locked base. Absent
   * means off (unlike the flags above). Set by the sample host from `env.gift`.
   */
  house?: boolean
}

/** Where the studio starts. Everything is optional; the default is the overview of the entry level. */
export interface StudioView {
  /** the idea shown first; default `design.activeIdeaId` */
  ideaId?: Id | null
  levelId?: Id
  /** a room to face or to stand in */
  roomId?: Id
  /** overview: from above at an angle. plan: straight from above. walk: at eye height. outside: the whole house. */
  camera?: 'overview' | 'plan' | 'walk' | 'outside'
}

/** How the last change fared, so the studio can say "Sparat". The host knows; the studio only shows it. */
export type StudioSaveState =
  /** nothing to save, or everything is saved */
  | 'saved'
  | 'saving'
  /** changes are waiting (offline, a retry is coming) */
  | 'unsaved'
  /** saved in this browser only (the local driver): the UI says so */
  | 'local_only'
  /** not saved and not going to be (the sample house, a failed store) */
  | 'not_kept'
  /** the last save failed; `notices` says why */
  | 'failed'

/** A line the host wants shown in the studio: Swedish, plain, ready to display. */
export interface StudioNotice {
  /** stable, so a dismissed notice stays dismissed */
  id: string
  tone: 'info' | 'warning' | 'error'
  message: string
  /** a button next to the message; pressing it sends this request to the host */
  action?: { label: string; request: StudioRequest }
}

/** Files the studio needs to keep or show (a product picture from a link, a snapshot). A narrow door to the ProjectStore. */
export interface StudioFiles {
  /** stores bytes and returns the key to keep in the design (FurnitureItem.params) */
  put(data: Blob, file: { kind: 'photo' | 'snapshot' | 'thumbnail'; name: string; mime: string }): Promise<string>
  /** a URL an <img> can load, or null when the file is gone */
  url(key: string): Promise<string | null>
}

export interface StudioProps {
  project: StudioProject
  /**
   * The surroundings to draw, in the site frame of core/model (the house is placed by
   * `site.placement`). null: no surroundings, the home stands on a neutral ground plate.
   * The host normally passes `project.model.site`. It is a prop of its own so that a share
   * link can leave the location out, and so that a freshly fetched map can be previewed before
   * it is saved (`toProjectSite` in core/site/toProject.ts makes one from a site map).
   */
  site: ProjectSite | null
  /**
   * The ideas. The studio never changes this object: it calls onDesignChange with a new one.
   * An idea that did not change is the same object as before, so the host can compare by identity.
   */
  design: Design
  /** true: look and walk only. No tool that changes the design is shown and onDesignChange is never called. */
  readOnly: boolean
  /**
   * Called after every change the customer makes, with the whole new design and what changed.
   * The studio has already set `updatedAt` and `modelRev` on the changed idea. The host passes
   * the new design back as `design` (at once: the studio does not keep its own copy).
   */
  onDesignChange: (next: Design, change: DesignChange) => void
  features: StudioFeatures

  // ---- optional ----

  initialView?: StudioView
  saveState?: StudioSaveState
  /**
   * Where the design is kept, so the texts can tell the truth: 'shared' everyone who opens the
   * page sees it (a shared store), 'account' her own private part of the artifact's database and
   * this browser, 'device' this browser only, null nowhere. Absent: the studio does not say.
   */
  persistence?: 'shared' | 'account' | 'device' | null
  notices?: StudioNotice[]
  files?: StudioFiles
  /** Things the studio asks its host to do: go somewhere, open a dialog. Without it those buttons are hidden. */
  onRequest?: (request: StudioRequest) => void
  /** Things that happened, for the host's own state, for tests and for statistics. */
  onEvent?: (event: StudioEvent) => void
}

// ---------------------------------------------------------------------------------------------
// Out: changes to the design
// ---------------------------------------------------------------------------------------------

/**
 * What changed in the design, so the host can save exactly that:
 *
 *   idea_changed   store.putDesign(projectId, idea, rev)       skip while `transient` is true
 *   idea_added     store.putDesign(projectId, idea, null)
 *   idea_removed   store.deleteDesign(projectId, ideaId)
 *   active_idea    store.setActiveDesign(projectId, ideaId)
 *
 * Changes come faster than saves finish. The host saves them one at a time and in order, because
 * each putDesign names the revision the one before it returned; two writes of one idea in
 * flight at once end in a ConflictError. Coalescing is fine: only the newest state of an idea
 * needs to be written.
 */
export type DesignChange =
  | {
      kind: 'idea_changed'
      ideaId: Id
      /** what was touched, for the undo label and for statistics */
      what: 'furniture' | 'fixtures' | 'surfaces' | 'garden' | 'name' | 'reconciled'
      /** how it came about */
      by: 'user' | 'auto_furnish' | 'style' | 'link_import' | 'undo' | 'redo'
      /** true while a drag is going on: show it, do not save it. The last change of a drag has it false. */
      transient?: boolean
    }
  | { kind: 'idea_added'; ideaId: Id; copiedFrom?: Id }
  | { kind: 'idea_removed'; ideaId: Id }
  | { kind: 'active_idea'; ideaId: Id | null }

// ---------------------------------------------------------------------------------------------
// Out: requests to the host
// ---------------------------------------------------------------------------------------------

/**
 * Something only the host can do. The upload flow answers by navigating; the share view offers
 * only the last two.
 */
export type StudioRequest =
  /** back to the 2D check to correct walls, doors or rooms; the host goes to /p/:id/kontroll */
  | { kind: 'edit_plan'; levelId?: Id; roomId?: Id }
  /** add or replace drawings; the host goes to the upload step */
  | { kind: 'add_documents' }
  /** set the address or move the house on the map; the host opens the site step (features/site) */
  | { kind: 'place_on_map' }
  /** open the share dialog for this idea */
  | { kind: 'share'; ideaId: Id | null }
  /** sign in or create an account, so the project is kept */
  | { kind: 'sign_in' }
  /** leave the studio; the host goes to the project list */
  | { kind: 'exit' }
  /** share view: the visitor wants to reach whoever shared the home */
  | { kind: 'contact'; ideaId: Id | null }
  /** share view and sample house: "Gör en egen"; the host goes to /ny */
  | { kind: 'start_own' }

// ---------------------------------------------------------------------------------------------
// Out: events
// ---------------------------------------------------------------------------------------------

export type StudioEvent =
  /** the first frame of the home is on screen. The upload flow ends its progress screen on this; e2e tests wait for it. */
  | { type: 'ready'; levels: number; rooms: number; ms: number }
  /**
   * The home cannot be drawn. model_invalid: validateProject found errors; the host sends the
   * customer to the 2D check. no_webgl: the device cannot show 3D. crashed: anything else.
   * `message` is Swedish and can be shown.
   */
  | { type: 'failed'; reason: 'model_invalid' | 'no_webgl' | 'crashed'; message: string; elementIds?: Id[] }
  /** the customer looked at another idea, level or room */
  | { type: 'view_changed'; view: StudioView }
  /** a picture of the view. purpose 'thumbnail' is made once after 'ready' for the project list; the host stores it. */
  | { type: 'snapshot'; purpose: 'thumbnail' | 'picture'; image: Blob; width: number; height: number }
  /** an AI action ended; for the host's usage display and for statistics. No prompt or answer text. */
  | { type: 'ai_used'; task: string; ok: boolean; errorCode?: string }
  /** the design points at things the model no longer has; the studio dropped them from the idea (also sent as an idea_changed with what 'reconciled') */
  | { type: 'reconciled'; ideaId: Id; dropped: number }

// ---------------------------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------------------------

/** What the studio lane exports as the default of features/studio/Studio.tsx. */
export type StudioComponent = (props: StudioProps) => ReactElement | null
