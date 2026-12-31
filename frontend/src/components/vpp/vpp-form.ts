/**
 * Screen-only helpers for the unified VPP interface modal: which tabs a
 * sub-type shows, which tab holds the field a save problem names, and the
 * first free name for a new interface. Every emit and save check lives in
 * `@/lib/api/vpp-save-ops`.
 */

import type { VppSubType } from "@/lib/api/vpp";
import {
  ALL_VPP_SUB_TYPES,
  VPP_NAME_EXAMPLES,
  vppHas,
  type VppProblemKey,
  type VppRows,
} from "@/lib/api/vpp-save-ops";
import { firstFreeName } from "@/lib/free-name";

export type VppTab = "basic" | "addresses" | "members" | "vif";

/** Which tabs a sub-type renders, from the leaves it has. */
export const vppTabs = (subType: VppSubType) => ({
  addresses: vppHas(subType, "addresses"),
  members: vppHas(subType, "members") || vppHas(subType, "bridge_members"),
  vif: vppHas(subType, "vifs"),
});

/** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
export const VPP_PROBLEM_TAB: Record<Exclude<VppProblemKey, "capabilitiesMissing">, VppTab> = {
  nameRequired: "basic",
  namePattern: "basic",
  nameExists: "basic",
  descriptionQuote: "basic",
  descriptionTooLong: "basic",
  descriptionMultiline: "basic",
  mtuRange: "basic",
  macInvalid: "basic",
  macMulticast: "basic",
  remoteRequired: "basic",
  remoteInvalid: "basic",
  sourceRequired: "basic",
  sourceInvalid: "basic",
  remoteEqualsSource: "basic",
  tunnelTypeRequired: "basic",
  keyRange: "basic",
  vniRequired: "basic",
  vniRange: "basic",
  addressInvalid: "addresses",
  memberInvalid: "members",
  memberInUse: "members",
  memberInFeature: "members",
  greInBridgeNotTeb: "basic",
  xconnectMemberCount: "members",
  bviNotLoopback: "members",
  bviMultiple: "members",
  greMemberNotTeb: "members",
  vifIdRequired: "vif",
  vifIdRange: "vif",
  vifIdDuplicate: "vif",
  vifMtuRange: "vif",
  vifAddressInvalid: "vif",
  vifInFeature: "vif",
  vifInPppoe: "vif",
};

/** The first `<prefix>N` no configured VPP interface uses, counting from the sub-type's example. */
export function nextVppName(subType: VppSubType, rows: VppRows): string {
  const used = new Set(ALL_VPP_SUB_TYPES.flatMap((t) => rows[t].map((r) => r.name)));
  const [, prefix, start] = /^(\D+)(\d+)$/.exec(VPP_NAME_EXAMPLES[subType]) ?? ["", subType, "0"];
  return firstFreeName(prefix, used, Number(start));
}
