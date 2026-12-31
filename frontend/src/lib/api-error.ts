import type { ApiError } from "./types/api";

/**
 * The message the backend itself gave for a failed request, else the fallback (pass a translated one).
 *
 * That is the text under `detail` in the answer's JSON body, where the backend puts its messages,
 * or the `message` of a `detail` that is an object (a request without an active instance).
 * Everything else is English made up on the way and not shown: the client's own texts ("HTTP error!
 * status: 500", "Network error occurred", the start of an HTML page, its shortened "Failed to
 * connect"), and the frontend proxy's answers when the backend is down or unreadable, which come
 * under `error`. A `detail` that is no text (a 422's list) gives the fallback as well.
 */
export function answeredMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== "object") {
    return fallback;
  }
  const { status, details } = err as { status?: unknown; details?: unknown };
  if (typeof status !== "number" || !details || typeof details !== "object") {
    return fallback;
  }
  const { detail } = details as { detail?: unknown };
  const said = detail && typeof detail === "object" ? (detail as { message?: unknown }).message : detail;
  return typeof said === "string" && said.trim() ? said : fallback;
}

/**
 * For a catch whose `try` throws its own `Error`s as well as API failures: a form check's translated
 * text, or what `answeredRun` rethrew. Their message is shown; any other failure, a refusal thrown
 * by `throwIfFailed` included, gives `answeredMessage`.
 */
export function caughtMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return answeredMessage(err, fallback);
}

/**
 * A confirm's `run` for a plain API call: a failure is thrown as an `Error` carrying the backend's
 * own text, else `failed` (pass a translated one), never the API client's English.
 */
export function answeredRun(call: () => Promise<unknown>, failed: string): () => Promise<void> {
  return async () => {
    try {
      await call();
    } catch (err) {
      throw new Error(answeredMessage(err, failed));
    }
  };
}

/**
 * The error a rejected commit (HTTP 200, `success: false`) throws: an ApiError whose
 * `details.detail` is the device's text, the field `caughtMessage` shows (an empty one falls
 * back to the caller's translated text).
 */
export function rejectedCommit(result: { error?: string | null }): ApiError {
  const text = result.error || "";
  return { message: text, status: 200, details: { detail: text } };
}

/** The answer of a change that went through; a refused one (`success: false`) throws `rejectedCommit`. */
export function throwIfFailed<T extends { success: boolean; error?: string | null }>(result: T): T {
  if (!result.success) throw rejectedCommit(result);
  return result;
}

/**
 * Whether the answer to a request was lost, so what it asked may have been done: the connection
 * dropped (the API client then gives no status), or a server in between answered for the backend
 * (a proxy's 5xx). A failure the backend gave a text for is an answer.
 */
export function isDisconnectError(err: unknown): boolean {
  if (!err || typeof err !== "object" || answeredMessage(err, "")) return false;
  const { status } = err as { status?: unknown };
  return status === undefined || (typeof status === "number" && status >= 500);
}

/**
 * Postgres, then the frontend, which migrates the database when it starts, then the backend: a new
 * backend on the old tables may not reach the router any more, and so could not restart the frontend.
 */
export function stackRestartOrder(name: string): number {
  if (name === "vymanager-postgres") return 0;
  if (name === "vymanager-frontend") return 1;
  if (name === "vymanager-backend") return 2;
  return 3;
}

type FetchLike = (
  input: string,
  init?: { credentials?: RequestCredentials; method?: string; redirect?: RequestRedirect },
) => Promise<{ status: number }>;

type WaitOpts = {
  timeoutMs?: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export async function waitUntil(
  probe: () => Promise<boolean>,
  opts: WaitOpts = {},
): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const intervalMs = opts.intervalMs ?? 1_000;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (await probe()) return true;
    await sleep(intervalMs);
  }
  return probe();
}

async function answers(fetcher: FetchLike, url: string): Promise<boolean> {
  try {
    const res = await fetcher(url, { method: "GET", credentials: "include" });
    return res.status > 0 && res.status < 500;
  } catch {
    return false;
  }
}

/** The backend answers and reaches its database: the answer is read from it, and is a 500 without it. */
export async function backendIsReachable(fetcher: FetchLike = fetch): Promise<boolean> {
  return answers(fetcher, "/api/session/onboarding-status");
}

export async function uiIsReachable(fetcher: FetchLike = fetch): Promise<boolean> {
  return answers(fetcher, "/");
}

export async function waitForBackend(
  opts: WaitOpts & { fetcher?: FetchLike } = {},
): Promise<boolean> {
  const { fetcher = fetch, ...wait } = opts;
  return waitUntil(() => backendIsReachable(fetcher), wait);
}

export async function waitForUi(opts: WaitOpts & { fetcher?: FetchLike } = {}): Promise<boolean> {
  const { fetcher = fetch, ...wait } = opts;
  return waitUntil(() => uiIsReachable(fetcher), wait);
}
