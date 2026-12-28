/** What one reading of the login says. `unknown`: no answer yet, or a request that failed. */
export type Login = "in" | "out" | "unknown";

type SessionAnswer = { data?: unknown; error?: { status?: number } | null };

/**
 * Asks the server whether this browser is logged in. Only an empty answer or a 401 says the
 * login is gone: a failed request (unreachable server, 5xx, 429) and a body that is no
 * session (a proxy's error page) say nothing.
 */
export async function askLogin(getSession: () => Promise<SessionAnswer>): Promise<Login> {
  try {
    const { data, error } = (await getSession()) ?? {};
    if (data != null) return (data as { user?: unknown }).user ? "in" : "unknown";
    return error == null || error.status === 401 ? "out" : "unknown";
  } catch {
    return "unknown";
  }
}

/** Where a page goes once its login is gone; the login page then says why it is shown. */
export const SIGNED_OUT_LOGIN = "/login?signedOut=1";

/** Whether the login page was opened by SIGNED_OUT_LOGIN. */
export function saysSignedOut(search: string): boolean {
  return new URLSearchParams(search).get("signedOut") === "1";
}

/** Milliseconds between two checks of an open page's login. */
export const SESSION_CHECK_MS = 60_000;
