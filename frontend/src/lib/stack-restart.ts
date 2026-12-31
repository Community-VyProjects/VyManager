import type { ContainerRunningImage, ContainerSSHResponse } from "@/lib/api/container";
import { answeredMessage, isDisconnectError, stackRestartOrder, waitForBackend, waitForUi, waitUntil } from "@/lib/api-error";
import type { ApiError } from "@/lib/types/api";

/** The container that serves the requests this file sends, and the one that serves the page. */
const BACKEND = "vymanager-backend";
export const FRONTEND = "vymanager-frontend";

/** How long a container may take to serve again: the frontend migrates the database first, the backend waits for that. */
const START_MS = 300_000;
/** So many answers in a row (about a second each) that show the old container: the restart did not happen. */
const STALE_ANSWERS = 30;

/** What is being done, each a key under `containers.tab`; `replaces` when it is the outcome of the step before. */
export type StackStep =
  | "pulling" | "pulled" | "restarting" | "waitingApi" | "waitingUi" | "checking" | "restarted" | "notChecked";

/** Why it stopped, each a key under `containers.tab`; `error` is the text the device or the backend gave. */
export type StackFailure =
  | "pullFailed" | "restartFailed" | "apiNotAnswering" | "uiNotAnswering" | "notUpdated" | "checkFailed";

export type StackResult = { ok: true } | { ok: false; failed: StackFailure; name: string; error: string };

export interface StackActions {
  pull: (name: string) => Promise<ContainerSSHResponse>;
  restart: (name: string) => Promise<ContainerSSHResponse>;
  runningImage: (name: string) => Promise<ContainerRunningImage>;
  apiAnswers?: () => Promise<boolean>;
  uiAnswers?: () => Promise<boolean>;
  /** Whether the check holds before its time is up. */
  becomes?: (check: () => Promise<boolean>) => Promise<boolean>;
}

/** The answer of a backend from before `runningImage` had a route, not a 404 of the route itself. */
function hasNoRoute(status: number | undefined, text: string): boolean {
  return status === 404 && text === "Not Found";
}

/**
 * Restarts containers of the VyManager stack, one after the other, with `pull` after pulling all
 * their images. The next one is restarted only once the last one is a new container on the image
 * its tag points at: a restart whose answer is lost (the backend cannot answer for its own) may
 * not have happened, and what still runs answers as before.
 */
export async function restartStack(
  names: readonly string[],
  pull: boolean,
  actions: StackActions,
  onStep: (step: StackStep, name: string, replaces: boolean) => void,
): Promise<StackResult> {
  const {
    apiAnswers = () => waitForBackend({ timeoutMs: START_MS }),
    uiAnswers = () => waitForUi({ timeoutMs: START_MS }),
    becomes = (check) => waitUntil(check, { timeoutMs: START_MS }),
  } = actions;
  const stopped = (failed: StackFailure, name: string, error = ""): StackResult => ({ ok: false, failed, name, error });

  for (const name of pull ? names : []) {
    onStep("pulling", name, false);
    try {
      const pulled = await actions.pull(name);
      if (!pulled.success) return stopped("pullFailed", name, pulled.error ?? "");
    } catch (err: unknown) {
      return stopped("pullFailed", name, answeredMessage(err, ""));
    }
    onStep("pulled", name, true);
  }

  for (const name of [...names].sort((a, b) => stackRestartOrder(a) - stackRestartOrder(b))) {
    onStep("restarting", name, false);
    let before: string | null = null;
    // An older backend cannot tell what runs. An update replaces it, so its own restart is checked all the same.
    let mayNotTell = false;
    try {
      before = (await actions.runningImage(name)).container_id ?? null;
    } catch (err: unknown) {
      const text = answeredMessage(err, "");
      if (!hasNoRoute((err as ApiError).status, text)) return stopped("restartFailed", name, text);
      mayNotTell = !(pull && name === BACKEND);
    }
    try {
      const restarted = await actions.restart(name);
      if (!restarted.success) return stopped("restartFailed", name, restarted.error ?? "");
    } catch (err: unknown) {
      if (!isDisconnectError(err)) return stopped("restartFailed", name, answeredMessage(err, ""));
    }

    const ui = name === FRONTEND;
    onStep(ui ? "waitingUi" : "waitingApi", name, false);
    if (!(await (ui ? uiAnswers() : apiAnswers()))) return stopped(ui ? "uiNotAnswering" : "apiNotAnswering", name);
    onStep("checking", name, true);
    let outcome = null as "restarted" | "notChecked" | null;
    let stale = 0;
    let unread = "";
    await becomes(async () => {
      try {
        const now = await actions.runningImage(name);
        if (now.running && now.up_to_date && now.container_id !== before) outcome = "restarted";
        else stale += 1;
      } catch (err: unknown) {
        unread = answeredMessage(err, "");
        const noRoute = hasNoRoute((err as ApiError).status, unread);
        if (noRoute && mayNotTell) outcome = "notChecked";
        // Without the route it is the old backend that still answers; any other failure tells nothing.
        stale = noRoute ? stale + 1 : 0;
      }
      return outcome !== null || stale >= STALE_ANSWERS;
    });
    if (!outcome) return stale > 0 ? stopped("notUpdated", name) : stopped("checkFailed", name, unread);
    onStep(outcome, name, true);
  }
  return { ok: true };
}
