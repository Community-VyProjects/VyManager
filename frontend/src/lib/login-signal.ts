// "This browser's login may be gone": raised by the API client when the proxy answered a
// request with the login page. SessionWatch then asks at once instead of at its next check.

type Listener = () => void;

const listeners = new Set<Listener>();

export function onLoginQuestioned(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyLoginQuestioned(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

/** Whether a request ended at the login page: the proxy redirects every request without a login there. */
export function sentToLogin(response: { redirected?: boolean; url?: string }): boolean {
  if (!response.redirected || !response.url) return false;
  try {
    return new URL(response.url).pathname === "/login";
  } catch {
    return false;
  }
}
