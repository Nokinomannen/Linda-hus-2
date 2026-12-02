// The row above the studio: where you are, the way back, whether your work is saved, and sharing.
// On a phone the app's own header is hidden on the 3D pages, so this row is the way out.
import { useState, type CSSProperties } from 'react'
import type { StudioFeatures, StudioNotice, StudioRequest, StudioSaveState } from './contract'

/** The label a share link always shows (docs/produkt/underlag/research-marknad.md). */
export const SHARE_LABEL = 'Digital 3D-modell skapad från planritning. Möbler, färger och material är exempel. Mått är ungefärliga.'

/**
 * What the header says about saving, always as visible words (a tooltip never shows on a
 * tablet). `more` is the short explanation a tap on the words opens.
 */
export const SAVE_TEXT: Record<StudioSaveState, { text: string; more: string; tone: 'ok' | 'busy' | 'warn' }> = {
  saved: { text: 'Sparat', more: 'Allt du gör sparas av sig självt. Du behöver inte trycka på något.', tone: 'ok' },
  saving: { text: 'Sparar…', more: 'Det du just gjorde sparas nu, av sig självt.', tone: 'busy' },
  unsaved: { text: 'Väntar på att spara', more: 'Ändringarna sparas så snart det går.', tone: 'busy' },
  local_only: { text: 'Sparat på den här enheten', more: 'Det du gör sparas bara på den här enheten, i den här webbläsaren. Öppnar du sidan någon annanstans syns det inte där.', tone: 'ok' },
  not_kept: { text: 'Sparas inte. Stänger du sidan försvinner ändringarna.', more: 'Den här webbläsaren låter oss inte spara något. Det du gör finns kvar tills du stänger eller laddar om sidan.', tone: 'warn' },
  failed: { text: 'Inte sparat', more: 'Det gick inte att spara just nu. Vi försöker igen av oss själva.', tone: 'warn' },
}

/** What a product sample says about saving: it keeps nothing by design. */
const SAMPLE_MORE = 'Exemplet sparas inte. Det du gör finns kvar tills du stänger eller laddar om sidan.'

/** Said after the explanation when everyone who opens the page sees the same ideas. */
const SHARED_MORE = 'Alla som öppnar samma sida ser dina idéer.'

/** The button looks like the words it shows: no frame, the size of the text, easy to tap. */
const SAVE_BUTTON: CSSProperties = { border: 0, background: 'none', padding: '6px 2px', minHeight: 32, font: 'inherit', fontSize: 13, cursor: 'pointer', textAlign: 'left', whiteSpace: 'normal' }

export function StudioHead({ name, readOnly, saveState, persistence, features, notices, onRequest, ideaId }: {
  name: string
  readOnly: boolean
  saveState?: StudioSaveState
  /** where the design is kept (StudioProps.persistence); 'shared' adds that everyone sees the ideas */
  persistence?: 'shared' | 'device' | null
  features: StudioFeatures
  notices?: StudioNotice[]
  onRequest?: (r: StudioRequest) => void
  ideaId: string | null
}) {
  const save = saveState ? SAVE_TEXT[saveState] : null
  const [explain, setExplain] = useState(false)
  // a product sample keeps nothing on purpose (it passes persistence null), whatever the browser allows
  const sample = saveState === 'not_kept' && persistence === null && !features.house
  const more = !save ? '' : sample ? SAMPLE_MORE : persistence === 'shared' && saveState !== 'not_kept' ? `${save.more} ${SHARED_MORE}` : save.more
  return (
    <div className="studiohead">
      <div className="studiohead-row">
        {onRequest && !readOnly && <button id="back-projects" className="linkish back" onClick={() => onRequest({ kind: 'exit' })}>‹ Mina projekt</button>}
        <strong className="studiohead-name" title={name}>{name}</strong>
        {save && !readOnly && (
          <span role="status" className="savestate-wrap">
            <button
              type="button" id="save-state" className={`savestate ${save.tone}`} style={SAVE_BUTTON} data-state={saveState}
              aria-expanded={explain} aria-controls="save-more" onClick={() => setExplain(x => !x)}
            >
              {save.tone === 'ok' && <span aria-hidden="true">✓ </span>}{save.text}
            </button>
          </span>
        )}
        <span className="studiohead-actions">
          {onRequest && !readOnly && features.editPlan !== false && <button id="edit-plan" onClick={() => onRequest({ kind: 'edit_plan' })} title="Tillbaka till planlösningen i 2D för att rätta väggar, dörrar och rum">Ändra planlösningen</button>}
          {onRequest && !readOnly && features.site !== false && <button id="place-on-map" onClick={() => onRequest({ kind: 'place_on_map' })} title="Adress, gatan och grannhusen runt huset">Omgivning</button>}
          {onRequest && !readOnly && features.share !== false && <button id="share" className="primary" onClick={() => onRequest({ kind: 'share', ideaId })}>Dela</button>}
          {onRequest && (readOnly || features.share === false) && <button id="start-own" className="primary" onClick={() => onRequest({ kind: 'start_own' })}>{readOnly ? 'Skapa en egen' : 'Gör en egen'}</button>}
        </span>
      </div>
      {save && !readOnly && explain && <p id="save-more" className="studionotice info">{more}</p>}
      {readOnly && <p id="share-label" className="sharelabel-top">{SHARE_LABEL}</p>}
      {notices?.map(n => (
        <p key={n.id} className={`studionotice ${n.tone}`} role={n.tone === 'error' ? 'alert' : 'status'}>
          {n.message}
          {n.action && onRequest && <button onClick={() => onRequest(n.action!.request)}>{n.action.label}</button>}
        </p>
      ))}
    </div>
  )
}
