import { beginSave } from "@/lib/pending-signal";

/**
 * Saves a generated key into the device's config and says where that left it.
 *
 * A browser save is staged, not committed: the key is then a pending change and is not on the
 * device until someone commits it, so it must not be marked as configured ("pending"). Only a
 * save that went to the device at once is marked ("configured").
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
