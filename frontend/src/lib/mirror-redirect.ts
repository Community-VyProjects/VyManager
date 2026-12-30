import { saveIssue, type SaveIssue } from "./save-issue";
import { leaf, op, type SaveOp } from "./save-ops";

/**
 * The `mirror ingress`, `mirror egress` and `redirect` leaves of an interface, normalized: "" when
 * unset. Both labs run one verify on them for every interface type and VLAN that has them, except
 * bridge VLANs and virtual-ethernet, which run none. An L2TPv3 interface has no `redirect`.
 */
export interface MirrorLeaves {
  mirror_ingress: string;
  mirror_egress: string;
  redirect?: string;
}

function mirrors(leaves: MirrorLeaves): boolean {
  return Boolean(leaves.mirror_ingress || leaves.mirror_egress);
}

/**
 * Whether a save deletes the whole `mirror` node. Deleting both leaves leaves a bare `mirror {}` that
 * still blocks a redirect, so a mirror that ends empty goes as one node, and so does a bare node when
 * the save sets a redirect. `mirrorNode`: the device holds a `mirror` node, even a bare one.
 */
export function removesMirrorNode(before: MirrorLeaves, after: MirrorLeaves, mirrorNode: boolean): boolean {
  return !mirrors(after) && (mirrors(before) || (mirrorNode && Boolean(after.redirect)));
}

/** The ops of the mirror leaves, to push before the redirect's. `prefix` is what the feature's op names carry after the verb. */
export function mirrorOps(ops: SaveOp[], before: MirrorLeaves, after: MirrorLeaves, mirrorNode: boolean, prefix = ""): void {
  if (removesMirrorNode(before, after, mirrorNode)) {
    ops.push(op(`delete_${prefix}mirror`));
    return;
  }
  for (const side of ["mirror_ingress", "mirror_egress"] as const) {
    leaf(ops, `set_${prefix}${side}`, `delete_${prefix}${side}`, before[side], after[side]);
  }
}

/** Each is also the `common.json` key of its text. */
export type MirrorProblemKey = "mirrorSelf" | "mirrorWithRedirect";

const PROBLEM_KEYS: readonly string[] = ["mirrorSelf", "mirrorWithRedirect"] satisfies MirrorProblemKey[];

/** Whether a save check's problem came from `mirrorIssue`. */
export function isMirrorProblem(problem: string): problem is MirrorProblemKey {
  return PROBLEM_KEYS.includes(problem);
}

/**
 * Why both labs refuse these leaves, or null: an interface cannot mirror to itself (`{name}`), nor
 * mirror and redirect at once. A redirect to itself is not refused here: both labs commit it on most
 * types. `ownName` is the interface's own name, the typed one while it is being created: a mirror
 * target picked before the name was typed can still end up as the interface itself.
 */
export function mirrorIssue(leaves: MirrorLeaves, ownName: string): SaveIssue<MirrorProblemKey> | null {
  if (ownName && [leaves.mirror_ingress, leaves.mirror_egress].includes(ownName)) {
    return saveIssue("mirrorSelf", { name: ownName });
  }
  return mirrors(leaves) && leaves.redirect ? saveIssue("mirrorWithRedirect") : null;
}
