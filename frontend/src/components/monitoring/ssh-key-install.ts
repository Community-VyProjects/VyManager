import { beginSave } from "@/lib/pending-signal";

/** The name the generated key has on the device (`authentication public-keys <name>`). */
export const KEY_NAME = "vymanager";

/**
 * Saves a generated key into the device's config and says where that left it.
 *
 * A browser save is staged, not committed: the key is then a pending change and is not on the
 * device until someone commits it, so it must not be marked as configured ("pending"). Only a
 * save that went to the device at once is marked ("configured").
 *
 * Whether it was staged is asked the way every save asks it (beginSave): anything this
 * browser tab staged while the save ran counts, so a save that committed at once beside
 * another request that staged is taken for pending, and the user marks the key by hand.
 */
export async function installKey(
  save: () => Promise<{ success: boolean; error?: string | null }>,
  markConfigured: () => Promise<unknown>,
  failed: string,
): Promise<"configured" | "pending"> {
  const staged = beginSave();
  const result = await save();
  if (!result.success) {
    throw new Error(result.error || failed);
  }
  if (staged()) {
    return "pending";
  }
  await markConfigured();
  return "configured";
}

/** What generating a key came to: whether it waits for a commit, and whether to say it is configured. */
export interface Generated {
  pending: boolean;
  configured: boolean;
}

/**
 * Installs the key that was generated, when it could be read (`parts`), and says what to do
 * next. A key that could not be read is installed nowhere: it is neither pending nor
 * configured, and the user installs it by hand.
 */
export async function installGenerated<Parts>(
  parts: Parts | null,
  save: (parts: Parts) => Promise<{ success: boolean; error?: string | null }>,
  markConfigured: () => Promise<unknown>,
  failed: string,
): Promise<Generated> {
  if (parts === null) {
    return { pending: false, configured: false };
  }
  const outcome = await installKey(() => save(parts), markConfigured, failed);
  return { pending: outcome === "pending", configured: outcome === "configured" };
}

/**
 * What this browser knows of the keys it staged for one instance.
 *
 * `pendingFor`: the user the key shown in the dialog was staged for, and waits for a commit.
 * `staleFor`: the user an earlier key was staged for that a new generate has replaced since,
 * without the new key being staged in its place. That earlier pending change is still there
 * and would put the old key on the device when the pending changes are committed.
 *
 * Only keys the dialog staged itself are known. The pending-changes list shows a key's value
 * masked, so a key found there cannot be told from another of the same name; after the page
 * is loaded anew nothing is known and the plain step is shown.
 */
export interface KeyState {
  pendingFor: string | null;
  staleFor: string | null;
}

export const NO_KEY: KeyState = { pendingFor: null, staleFor: null };

/** A generate starts, it ends with an outcome for a user, or the key is marked configured. */
export type KeyEvent =
  | { kind: "generating" }
  | { kind: "generated"; outcome: Generated; username: string }
  | { kind: "marked" };

export function keyStateAfter(state: KeyState, event: KeyEvent): KeyState {
  if (event.kind === "generating") {
    // The key shown is replaced now, whether or not the new one gets saved: what was staged
    // for the old one is stale until a newly staged key takes its place.
    return { pendingFor: null, staleFor: state.pendingFor ?? state.staleFor };
  }
  if (event.kind === "generated") {
    // A newly staged key for the same user sets the same nodes later: it overrides the stale one.
    return event.outcome.pending
      ? { pendingFor: event.username, staleFor: state.staleFor === event.username ? null : state.staleFor }
      : state;
  }
  return { pendingFor: null, staleFor: state.staleFor };
}

// Kept for the life of the page, by instance: the dialog's step is unmounted when another
// tab of the dialog is shown, and the dialog can be closed and opened again.
const known = new Map<string, KeyState>();

export function keyStateOf(instanceId: string): KeyState {
  return known.get(instanceId) ?? NO_KEY;
}

export function keepKeyState(instanceId: string, state: KeyState): KeyState {
  known.set(instanceId, state);
  return state;
}

/**
 * What the dialog shows for the current user name. While that user's key waits for a commit,
 * the step says so (`note`) and does not offer the commands to run on the device (`commands`):
 * a key set by hand as well would collide with the pending change. For any other user (the
 * name was edited since) the commands are shown for that user. `stale` names the user whose
 * earlier staged key must be removed from the pending changes.
 */
export function awaitingSetup(state: KeyState, username: string): { note: boolean; commands: boolean; stale: string | null } {
  const pending = state.pendingFor !== null && state.pendingFor === username;
  return { note: pending, commands: !pending, stale: state.staleFor };
}
