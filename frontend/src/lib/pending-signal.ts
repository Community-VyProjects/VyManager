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

/** A request of this browser that may have staged a change: any write under `/vyos/`. */
export function mayStage(endpoint: string, method: string): boolean {
  const path = endpoint.split(/[?#]/, 1)[0];
  return method.toUpperCase() !== "GET" && path.startsWith("/vyos/");
}
