// What went wrong when a piece was read, in words for the person using the house. One sentence per
// reason, never a code, and each leads to "Egna mått". The page never asks again by itself.
//
// The reasons are the error codes of the artifact's `sample` capability, gathered by what she can
// do about them. Pure TypeScript.

export type ReadFailure =
  /** she stopped it herself: nothing is said */
  | 'cancelled'
  /** she (or her organisation) said no to Claude here, or Claude is not there at all: nothing is said, "Egna mått" opens */
  | 'declined'
  /** too many questions for now, or her own limit is reached */
  | 'busy'
  /** she has to sign in again */
  | 'signed_out'
  /** the picture could not be used */
  | 'picture'
  /** Claude would not read this */
  | 'refused'
  /** the answer held no piece */
  | 'no_answer'
  /** anything else: the connection, the service */
  | 'failed'

const BY_CODE: Record<string, ReadFailure> = {
  cancelled: 'cancelled',
  not_granted: 'declined', sampling_disabled: 'declined', not_declared: 'declined', capability_disabled: 'declined', capability_removed: 'declined',
  rate_limited: 'busy', queue_overflow: 'busy',
  session_expired: 'signed_out',
  image_rejected: 'picture', images_unavailable: 'picture',
  refused: 'refused',
  invalid_json: 'no_answer', empty_completion: 'no_answer',
  prompt_too_large: 'failed', invalid_request: 'failed', transform_error: 'failed', upstream_error: 'failed',
}

/** The reason behind a rejected call. An unknown code is 'failed'. */
export function failureOf(e: unknown): ReadFailure {
  const code = e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined
  if (typeof code === 'string' && BY_CODE[code]) return BY_CODE[code]
  // an AbortError from our own signal
  if (e && typeof e === 'object' && (e as { name?: unknown }).name === 'AbortError') return 'cancelled'
  return 'failed'
}

/** The sentence she reads; null for the two reasons that are not told ('cancelled', 'declined'). */
export function failureText(f: ReadFailure): string | null {
  switch (f) {
    case 'cancelled': return null
    case 'declined': return null
    case 'busy': return 'Det är många frågor till Claude just nu. Sätt måtten själv här, eller försök igen om en stund.'
    case 'signed_out': return 'Du behöver logga in hos Claude igen för att jag ska kunna läsa av möbeln. Så länge kan du sätta måtten själv här.'
    case 'picture': return 'Bilden gick inte att använda. Välj en annan bild, eller sätt måtten själv här.'
    case 'refused': return 'Den här bilden ville Claude inte läsa av. Sätt måtten själv här.'
    case 'no_answer': return 'Jag hittade ingen möbel med mått i det du skickade. Sätt måtten själv här.'
    case 'failed': return 'Det gick inte att läsa av möbeln just nu. Sätt måtten själv här.'
  }
}
