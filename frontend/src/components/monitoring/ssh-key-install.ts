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
 * What the "awaiting setup" step shows. `pendingFor` is the user the key of this dialog was
 * staged for, or null. While that key waits for a commit the step says so and does not offer
 * the commands to run on the device: a key set by hand as well would collide with the pending
 * change. For any other user (the name was edited since) nothing is pending, and the commands
 * are shown for that user.
 *
 * Only a key this dialog staged itself counts. The pending-changes list shows a key's value
 * masked, so a key found there cannot be told from an older one of the same name; after the
 * dialog is opened anew the plain step is shown.
 */
export function awaitingSetup(pendingFor: string | null, username: string): { note: boolean; commands: boolean } {
  const pending = pendingFor !== null && pendingFor === username;
  return { note: pending, commands: !pending };
}

/** What happens to the key of this dialog: a generate starts, it ends with an outcome for a user, or the key is marked configured. */
export type KeyEvent =
  | { kind: "generating" }
  | { kind: "generated"; outcome: Generated; username: string }
  | { kind: "marked" };

/**
 * The user a staged key waits for a commit for (`pendingFor`), after an event. A new generate
 * replaces the key, so the one before it is no longer the one to install, whether or not the
 * new one gets saved; a key marked configured waits for nothing.
 */
export function pendingForAfter(event: KeyEvent): string | null {
  return event.kind === "generated" && event.outcome.pending ? event.username : null;
}
