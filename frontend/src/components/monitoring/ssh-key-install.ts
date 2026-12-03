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

/** Whether the pending changes hold the generated key of this user: saved, and waiting for a commit. */
export function keyIsPending(
  changes: ReadonlyArray<{ operations: ReadonlyArray<{ op: string; path: string[] }> | null }>,
  username: string,
): boolean {
  const key = ["system", "login", "user", username, "authentication", "public-keys", KEY_NAME];
  return changes.some((change) =>
    (change.operations ?? []).some(
      (operation) => operation.op === "set" && key.every((part, at) => operation.path[at] === part),
    ),
  );
}

/**
 * What the "awaiting setup" step shows. While the key waits for a commit it says so and does
 * not offer the commands to run on the device: a key set by hand as well would collide with
 * the pending change.
 */
export function awaitingSetup(keyPending: boolean): { note: boolean; commands: boolean } {
  return { note: keyPending, commands: !keyPending };
}
