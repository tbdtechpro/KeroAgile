// The session's own events: who signed in again after it ended.
const SIGNED_IN = 'keroagile:signed-in'

/** Tells whatever is listening (a form showing "session ended") that the user signed in again. */
export function announceSignedIn(): void {
  window.dispatchEvent(new Event(SIGNED_IN))
}

/** Calls `fn` each time the user signs in; returns the unsubscribe. */
export function onSignedIn(fn: () => void): () => void {
  window.addEventListener(SIGNED_IN, fn)
  return () => window.removeEventListener(SIGNED_IN, fn)
}
