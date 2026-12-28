import { isPublicRoute } from "./public-routes";

/** What one reading of the login says. `unknown`: no answer yet, or a request that failed. */
export type Login = "in" | "out" | "unknown";

type SessionAnswer = { data?: unknown; error?: { status?: number } | null };

/**
 * Reads a session answer. Only an empty answer or a 401 says the login is gone: a failed
 * request (unreachable server, 5xx, 429) and a body that is no session (a proxy's error
 * page) say nothing.
 */
function readLogin(answer: SessionAnswer | null | undefined): Login {
  const data = answer?.data;
  if (data != null) return (data as { user?: unknown }).user ? "in" : "unknown";
  const error = answer?.error;
  return error == null || error.status === 401 ? "out" : "unknown";
}

/** Asks the server whether this browser is logged in. */
export async function askLogin(getSession: () => Promise<SessionAnswer>): Promise<Login> {
  try {
    return readLogin(await getSession());
  } catch {
    return "unknown";
  }
}

/** What useSession says of the login. While it is still asking for a session it has none of, nothing. */
export function hookLogin(hook: SessionAnswer & { isPending: boolean }): Login {
  const login = readLogin(hook);
  return login === "out" && hook.isPending ? "unknown" : login;
}

/** Where a page goes once its login is gone; the login page then says why it is shown. */
export const SIGNED_OUT_LOGIN = "/login?signedOut=1";

/** Whether the login page was opened by SIGNED_OUT_LOGIN. */
export function saysSignedOut(search: string): boolean {
  return new URLSearchParams(search).get("signedOut") === "1";
}

/** Milliseconds between two checks of an open page's login. */
export const SESSION_CHECK_MS = 60_000;

/** What an open page knows of its login: none seen yet, one seen, or seen and already left for. */
export type LoginSeen = "never" | "seen" | "left";

/**
 * One answer of useSession on an open page: what to do now that it has come.
 * `leave` goes to the login page. `ask` is for a page that never saw a login: the hook can
 * be empty for a tick after sign-in, so the server is asked (askLogin) before leaving.
 */
export function watchSession(
  seen: LoginSeen,
  login: Login,
  pathname: string,
): { seen: LoginSeen; then: "stay" | "leave" | "ask" } {
  if (login === "in") return { seen: "seen", then: "stay" };
  if (isPublicRoute(pathname)) return { seen: "never", then: "stay" };
  if (login === "unknown") return { seen, then: "stay" };
  if (seen === "seen") return { seen: "left", then: "leave" };
  return { seen, then: seen === "never" ? "ask" : "stay" };
}
