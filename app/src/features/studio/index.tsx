// Route component for "/exempel": the host of the 3D studio.
//
// It shows the house of this app (env.house), or another sample with "?hus=<id>"
// (samples/index.ts). The ideas are saved silently in the artifact's database or this browser
// (design/houseSave.ts): her own private part of the database and this browser, both on every change. In a build with VITE_HOUSE=none (env.gift off)
// nothing is kept: that is the plain sample studio the golden screenshots are made with.
//
// The studio itself (Studio.tsx) is controlled: it gets the home and the design and reports every
// change. See contract.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { env } from '../../app/env'
import type { Design, HouseProject } from '../../core/model'
import { SAMPLES, sampleById } from '../../samples'
import { PageHead } from '../../ui/layout'
import type { DesignChange, StudioFeatures, StudioNotice, StudioSaveState } from './contract'
import { frameOf, variantFromIdea } from './design/bridge'
import { loadHouseDesign, startNoticeText, type HousePersistence, type StartNotice } from './design/houseSave'
import { createDesignSaveQueue, type DesignSaveQueue, type QueueState } from './design/saveQueue'
import Studio from './Studio'

const noop = () => {}

const SAMPLE_FEATURES: StudioFeatures = { share: false, editPlan: false, site: false }

/** What the gift house's header says: whether her ideas are kept, and where. */
export function houseSaveState(persistence: HousePersistence, q: QueueState): StudioSaveState {
  if (persistence === null) return 'not_kept'
  if (q === 'saving') return 'saving'
  if (q === 'failed') return 'failed'
  return persistence === 'account' ? 'saved' : 'local_only'
}

/** The changes of the design that are saved. */
function enqueue(q: DesignSaveQueue | null, next: Design, change: DesignChange) {
  if (!q) return
  if (change.kind === 'idea_changed' || change.kind === 'idea_added') {
    if (change.kind === 'idea_changed' && change.transient) return
    const idea = next.ideas.find(i => i.id === change.ideaId)
    if (idea) q.put(idea)
  } else if (change.kind === 'idea_removed') q.remove(change.ideaId)
  else q.setActive(change.ideaId)
}

function Sample({ sample }: { sample: string }) {
  const [project, setProject] = useState<HouseProject | null>(null)
  const [design, setDesign] = useState<Design | null>(null)
  const [failed, setFailed] = useState(false)
  // the gift keeps the ideas; the plain sample studio keeps nothing
  const keep = env.gift
  const [persistence, setPersistence] = useState<HousePersistence>(null)
  const [queueState, setQueueState] = useState<QueueState>('saved')
  // why she starts from the pictures' furnishing, when she does (said once by the studio)
  const [startNotice, setStartNotice] = useState<StartNotice | null>(null)
  const queue = useRef<DesignSaveQueue | null>(null)
  useEffect(() => {
    let live = true
    const s = sampleById(sample) ?? SAMPLES[0]
    s.load().then(async p => {
      let d = p.design
      if (keep && p.model) {
        // the saved ideas are read before the studio opens, so nothing it does is replaced by them
        const frame = frameOf(p)
        const saved = await loadHouseDesign(s.id, p.design, {
          model: p.model,
          check: idea => { variantFromIdea(p, frame, idea) },
          onFallback: to => { if (live) setPersistence(to) },
        })
        if (!live) return
        d = saved.design
        setPersistence(saved.persistence)
        setStartNotice(saved.notice)
        if (saved.store) {
          queue.current = createDesignSaveQueue({ store: saved.store, projectId: p.meta.id, onState: q => { if (live) setQueueState(q) } })
        }
      }
      if (live) { setProject(p); setDesign(d) }
    }, () => { if (live) setFailed(true) })
    return () => { live = false; queue.current?.dispose(); queue.current = null }
  }, [sample, keep])
  // leaving while a write waits: the browser asks first
  useEffect(() => {
    if (!keep) return
    const ask = (e: BeforeUnloadEvent) => {
      if (!queue.current || queue.current.state() === 'saved') return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [keep])
  const onDesignChange = useCallback((next: Design, change: DesignChange) => {
    setDesign(next)
    enqueue(queue.current, next, change)
  }, [])
  const studioProject = useMemo(() => (project?.model ? { meta: project.meta, model: project.model } : null), [project])
  const notices = useMemo<StudioNotice[]>(() => (startNotice && startNotice !== 'nothing_saved' ? [{ id: 'start', tone: 'info', message: startNoticeText(startNotice) }] : []), [startNotice])
  if (failed) return <div className="page"><PageHead title="Huset gick inte att hämta" lead="Ladda om sidan och försök igen." /></div>
  if (!project || !design || !studioProject) return <div className="page"><p className="more">Hämtar huset…</p></div>
  return (
    <Studio
      key={project.meta.id} project={studioProject} site={project.model!.site} design={design} readOnly={false}
      onDesignChange={onDesignChange} features={{ ...SAMPLE_FEATURES, garden: !!project.model!.site, house: env.gift }}
      saveState={keep ? houseSaveState(persistence, queueState) : 'not_kept'} persistence={keep ? persistence : null}
      notices={notices} onEvent={noop}
    />
  )
}

export default function StudioRoute() {
  const [query] = useSearchParams()
  const sample = query.get('hus') ?? env.house
  return <Sample key={sample} sample={sample} />
}
