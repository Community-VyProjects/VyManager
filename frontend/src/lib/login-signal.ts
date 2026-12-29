// "This browser's login may be gone": raised by the API client when a request's answer says
// so, and by a sign-out. SessionWatch then asks at once instead of at its next check.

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

let holds = 0;

/**
 * Keeps the page although its login is gone, while it shows something that is shown only
 * once (the result of a restore that replaced every login). The function it gives ends the
 * hold, once; SessionWatch then asks about the login again.
 */
export function holdPage(): () => void {
  holds += 1;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holds -= 1;
    notifyLoginQuestioned();
  };
}

export function pageHeld(): boolean {
  return holds > 0;
}
