/** What the server says of the login. `unknown`: the request failed, or was not answered in time. */
export type Login = "in" | "out" | "unknown";

type SessionAnswer = { data?: unknown; error?: { status?: number } | null };

/** Milliseconds a question may stay open. After that it has no answer, and the next one can be asked. */
export const SESSION_ASK_MS = 20_000;

/**
 * Asks the server whether this browser is logged in. Only an empty answer or a 401 says the
 * login is gone: a failed request (unreachable server, 5xx, 429), a body that is no session
 * (a proxy's error page) and a request left hanging say nothing. A request not answered in
 * time is ended through the signal it was given, so hanging ones do not pile up.
 */
export async function askLogin(
  getSession: (signal: AbortSignal) => Promise<SessionAnswer>,
  withinMs: number = SESSION_ASK_MS,
): Promise<Login> {
  const request = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<Login>((resolve) => {
    timer = setTimeout(() => {
      request.abort();
      resolve("unknown");
    }, withinMs);
  });
  const answered = (async (): Promise<Login> => {
    try {
      const { data, error } = (await getSession(request.signal)) ?? {};
      if (data != null) return (data as { user?: unknown }).user ? "in" : "unknown";
      return error == null || error.status === 401 ? "out" : "unknown";
    } catch {
      return "unknown";
    }
  })();
  try {
    return await Promise.race([answered, tooLate]);
  } finally {
    clearTimeout(timer);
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
