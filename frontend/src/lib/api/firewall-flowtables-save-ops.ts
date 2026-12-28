import type { Flowtable, FlowtableBatchOperation } from "./firewall-flowtables";
import { saveIssue, type SaveIssue } from "../save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { isRulesetName } from "../validators/tag-name";
import { leaf, multi } from "../save-ops";


/** Lab `description` syntax `.{0,255}`, in UTF-8 bytes. */
const DESCRIPTION_MAX = 255;

export interface FlowtableDraft {
  name: string;
  description: string;
  interfaces: string[];
  /** "" leaves the leaf unset (the device default). */
  offload: string;
}

export type FlowtableProblemKey =
  | "nameRequired"
  | "nameInvalid"
  | "interfaceRequired"
  | "alreadyConfigured"
  | DescriptionProblemKey;

export function flowtableDraft(flowtable: Flowtable | null | undefined): FlowtableDraft {
  return {
    name: flowtable?.name ?? "",
    description: flowtable?.description ?? "",
    interfaces: [...(flowtable?.interfaces ?? [])],
    offload: flowtable?.offload ?? "",
  };
}

interface Normalized {
  name: string;
  description: string;
  interfaces: string[];
  offload: string;
}

/** One normalizer for the check and the emit. */
function normalize(draft: FlowtableDraft): Normalized {
  const interfaces: string[] = [];
  for (const raw of draft.interfaces) {
    const iface = raw.trim();
    if (iface && !interfaces.includes(iface)) interfaces.push(iface);
  }
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    interfaces,
    offload: draft.offload.trim(),
  };
}

/** The first reason the lab would reject this save, or null. */
export function flowtableProblem(
  original: Flowtable | null,
  draft: FlowtableDraft,
  existingNames: string[]
): SaveIssue<FlowtableProblemKey> | null {
  const next = normalize(draft);
  if (!original) {
    if (!next.name) return saveIssue("nameRequired");
    if (!isRulesetName(next.name)) return saveIssue("nameInvalid");
    if (existingNames.includes(next.name)) return saveIssue("alreadyConfigured", { name: next.name });
  }
  // A stored description never blocks another change.
  const stored = original?.description?.trim() ?? "";
  const description = next.description === stored ? null : descriptionIssue(next.description, DESCRIPTION_MAX);
  if (description) return description;
  if (next.interfaces.length === 0) return saveIssue("interfaceRequired");
  return null;
}

/** Batch ops that turn `original` (null for a new flowtable) into `draft`. */
export function flowtableSaveOps(
  original: Flowtable | null,
  draft: FlowtableDraft
): FlowtableBatchOperation[] {
  const before = original ? normalize(flowtableDraft(original)) : null;
  const after = normalize(draft);
  const ops: FlowtableBatchOperation[] = [];

  if (!before) ops.push({ op: "set_flowtable" });

  leaf(ops, "set_flowtable_description", "delete_flowtable_description", before?.description, after.description);
  multi(ops, "set_flowtable_interface", "delete_flowtable_interface", before?.interfaces, after.interfaces);
  leaf(ops, "set_flowtable_offload", "delete_flowtable_offload", before?.offload, after.offload);

  return ops;
}
