// "This browser's login may be gone": raised by the API client when a request's answer says
// so. SessionWatch then asks at once instead of at its next check.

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

/**
 * Whether an answer puts the login in question: the proxy redirects every request without a
 * login to the login page, and the backend answers 401 when it does not know the login.
 */
export function questionsLogin(response: { status?: number; redirected?: boolean; url?: string }): boolean {
  if (response.status === 401) return true;
  if (!response.redirected || !response.url) return false;
  try {
    return new URL(response.url).pathname === "/login";
  } catch {
    return false;
  }
}
