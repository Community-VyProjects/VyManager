import type { ContainerRunningImage, ContainerSSHResponse } from "@/lib/api/container";
import { answeredMessage, isDisconnectError, stackRestartOrder, waitForBackend, waitForUi, waitUntil } from "@/lib/api-error";
import type { ApiError } from "@/lib/types/api";

/** The container that serves the requests this file sends, and the one that serves the page. */
const BACKEND = "vymanager-backend";
export const FRONTEND = "vymanager-frontend";

/** What is being done, each a key under `containers.tab`; `replaces` when it is the outcome of the step before. */
export type StackStep = "pulling" | "pulled" | "restarting" | "waitingApi" | "waitingUi" | "checking" | "restarted";

/** Why it stopped, each a key under `containers.tab`; `error` is the text the device or the backend gave. */
export type StackFailure = "pullFailed" | "restartFailed" | "apiNotAnswering" | "uiNotAnswering" | "notUpdated";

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

/** The status of a backend from before `runningImage` had a route. */
const NO_ROUTE = 404;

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
  const { apiAnswers = waitForBackend, uiAnswers = waitForUi, becomes = waitUntil } = actions;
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
    try {
      before = (await actions.runningImage(name)).container_id ?? null;
    } catch (err: unknown) {
      if ((err as ApiError).status !== NO_ROUTE) return stopped("restartFailed", name, answeredMessage(err, ""));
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
    const renewed = await becomes(async () => {
      try {
        const now = await actions.runningImage(name);
        return now.running && now.up_to_date && now.container_id !== before;
      } catch (err: unknown) {
        // An older backend cannot tell about the others. After its own restart it is the old one still running.
        return (err as ApiError).status === NO_ROUTE && name !== BACKEND;
      }
    });
    if (!renewed) return stopped("notUpdated", name);
    onStep("restarted", name, true);
  }
  return { ok: true };
}
