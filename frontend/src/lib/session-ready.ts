import { isPublicRoute } from "./public-routes";

type SessionAnswer = { data?: { user?: unknown } | null; error?: { status?: number } | null };

/** Whether a failed session request still says nothing about the login: only a 401 is an answer. */
function unanswered(error: { status?: number } | null | undefined): boolean {
  return error != null && error.status !== 401;
}

/** Asks the server whether this browser is logged in. A request that failed is not a sign-out. */
export async function askLogin(getSession: () => Promise<SessionAnswer>): Promise<"in" | "out" | "unknown"> {
  try {
    const result = await getSession();
    if (result?.data?.user) return "in";
    return unanswered(result?.error) ? "unknown" : "out";
  } catch {
    return "unknown";
  }
}

/** useSession can be empty for a tick after sign-in. Confirm before treating the user as signed out. */
export async function confirmLoggedIn(
  session: { user?: unknown } | null | undefined,
  getSession: () => Promise<SessionAnswer>,
): Promise<boolean> {
  if (session?.user) return true;
  return (await askLogin(getSession)) === "in";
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
 * The hook keeps its session through a failed request, so an unreachable server is not a sign-out.
 */
export function watchSession(
  seen: LoginSeen,
  answer: { data: { user?: unknown } | null | undefined; error?: { status?: number } | null; isPending: boolean },
  pathname: string,
): { seen: LoginSeen; then: "stay" | "leave" | "ask" } {
  if (answer.data?.user) return { seen: "seen", then: "stay" };
  if (isPublicRoute(pathname)) return { seen: "never", then: "stay" };
  if (answer.isPending || unanswered(answer.error)) return { seen, then: "stay" };
  if (seen === "seen") return { seen: "left", then: "leave" };
  return { seen, then: seen === "never" ? "ask" : "stay" };
}
