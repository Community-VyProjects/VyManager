// "The router's pending changes may have changed": raised by the banner
// event stream (someone staged, removed or committed) and by this browser's
// own saves, which reach users whose stream is not open (it needs read on
// the configuration). Listeners fetch the list again.

type Listener = () => void;

const listeners = new Set<Listener>();

export function onPendingChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyPendingChanged(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

let staged = 0;

/** The backend said a request of this browser staged a change. */
export function noteStaged(): void {
  staged += 1;
}

/**
 * Called when a save begins; the function it gives says, when the save is
 * through, whether anything was staged meanwhile. A save that changed
 * nothing, or whose requests were all refused, staged nothing: there is no
 * pending change to tell the user about.
 */
export function beginSave(): () => boolean {
  const before = staged;
  return () => staged > before;
}

/**
 * Whether an event of the banner stream means the pending changes must be
 * fetched again: the signal itself, and the full state sent on every
 * (re)connect, since signals were missed while the stream was down.
 */
export function signalsPending(eventType: string): boolean {
  return eventType === "pending_changes" || eventType === "banner_state";
}

/** A request of this browser that may have staged a change: any write under `/vyos/`. */
export function mayStage(endpoint: string, method: string): boolean {
  const path = endpoint.split(/[?#]/, 1)[0];
  return method.toUpperCase() !== "GET" && path.startsWith("/vyos/");
}
