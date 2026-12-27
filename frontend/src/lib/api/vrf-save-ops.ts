import type { VrfBatchOperation, VrfCapabilities, VrfInstance } from "./vrf";
import { rangeIssue, saveIssue, type SaveIssue } from "../save-issue";
import { descriptionIssue, type DescriptionProblemKey } from "../validators/description";
import { wholeText } from "../validators/number-range";

// ============================================================================
// Instance form (create and settings). The save check and the emit read every
// value through `normalize`, so a padded value is checked and sent the same way.
// ============================================================================

export interface VrfInstanceForm {
  name: string;
  table: string;
  vni: string;
  description: string;
  disabled: boolean;
  ipDisableForwarding: boolean;
  ipNhtNoResolve: boolean;
  ipv6DisableForwarding: boolean;
  ipv6NhtNoResolve: boolean;
}

export function vrfInstanceForm(vrf: VrfInstance | null): VrfInstanceForm {
  return {
    name: vrf?.name ?? "",
    table: wholeText(vrf?.table),
    vni: wholeText(vrf?.vni),
    description: vrf?.description ?? "",
    disabled: vrf?.disabled ?? false,
    ipDisableForwarding: vrf?.ip.disable_forwarding ?? false,
    ipNhtNoResolve: vrf?.ip.nht_no_resolve_via_default ?? false,
    ipv6DisableForwarding: vrf?.ipv6.disable_forwarding ?? false,
    ipv6NhtNoResolve: vrf?.ipv6.nht_no_resolve_via_default ?? false,
  };
}

function normalize(form: VrfInstanceForm): VrfInstanceForm {
  return {
    ...form,
    name: form.name.trim(),
    table: wholeText(form.table),
    vni: wholeText(form.vni),
    description: form.description.trim(),
  };
}

/** The device refuses to change the table of an instance that has one. */
export function vrfTableLocked(original: VrfInstance | null): boolean {
  return original !== null && original.table !== null;
}

// ============================================================================
// Save check: what the lab commit refuses (proven on 1.4 and 1.5)
// ============================================================================

export type VrfInstanceProblem =
  | "nameRequired"
  | "nameTooLong"
  | "nameDigit"
  | "namePrefix"
  | "nameCharacters"
  | "nameReserved"
  | "nameExists"
  | "tableRequired"
  | "tableRange"
  | "tableReserved"
  | "tableTaken"
  | "vniRange"
  | "vniTaken"
  | DescriptionProblemKey;

type Caps = Pick<VrfCapabilities, "instance" | "ranges">;

/** What the device refuses in a new instance's name, whatever other instances there are. */
function nameIssue(name: string, rules: Caps["instance"]): SaveIssue<VrfInstanceProblem> | null {
  if (!name) return saveIssue("nameRequired");
  // An anchored match of the served pattern; it takes no space, comma or quote on either version.
  if (!new RegExp(`^(?:${rules.name_pattern})$`).test(name)) return saveIssue("nameCharacters");
  if (name.length > rules.name_max_length) return saveIssue("nameTooLong", { max: rules.name_max_length });
  if (/^\d/.test(name)) return saveIssue("nameDigit");
  if (rules.reserved_names.includes(name)) return saveIssue("nameReserved", { name });
  const prefix = rules.reserved_prefixes.find((type) => name.startsWith(type));
  return prefix ? saveIssue("namePrefix", { prefix }) : null;
}

/**
 * First reason the device would refuse this save, or null. `original` is the
 * loaded instance, null on create; `instances` is every configured one.
 */
export function vrfInstanceProblem(
  original: VrfInstance | null,
  form: VrfInstanceForm,
  instances: VrfInstance[],
  caps: Caps,
): SaveIssue<VrfInstanceProblem> | null {
  const next = normalize(form);
  const others = instances.filter((vrf) => vrf.name !== original?.name);
  if (!original) {
    const name = nameIssue(next.name, caps.instance);
    if (name) return name;
    if (others.some((vrf) => vrf.name === next.name)) return saveIssue("nameExists", { name: next.name });
  }
  if (!vrfTableLocked(original)) {
    if (!next.table) return saveIssue("tableRequired");
    const range = rangeIssue("tableRange", next.table, caps.ranges.table);
    if (range) return range;
    if (caps.instance.reserved_tables.map(String).includes(next.table)) {
      return saveIssue("tableReserved", { table: next.table });
    }
    const owner = others.find((vrf) => wholeText(vrf.table) === next.table);
    if (owner) return saveIssue("tableTaken", { table: next.table, name: owner.name });
  }
  const range = rangeIssue("vniRange", next.vni, caps.ranges.vni);
  if (range) return range;
  const owner = next.vni ? others.find((vrf) => wholeText(vrf.vni) === next.vni) : undefined;
  if (owner) return saveIssue("vniTaken", { vni: next.vni, name: owner.name });
  return descriptionIssue(next.description, caps.instance.description_max_length);
}

// ============================================================================
// Emit
// ============================================================================

/** Ops that turn the loaded instance (null on create) into the form, in one batch. */
export function vrfInstanceOps(original: VrfInstance | null, form: VrfInstanceForm): VrfBatchOperation[] {
  const before = normalize(vrfInstanceForm(original));
  const after = normalize(form);
  const name = original ? original.name : after.name;
  const ops: VrfBatchOperation[] = [];

  /** Optional value leaf: a set replaces it, a cleared field deletes it. */
  const leaf = (op: string, was: string, now: string) => {
    if (now === was) return;
    ops.push(now ? { op: `set_${op}`, value: `${name},${now}` } : { op: `delete_${op}`, value: name });
  };
  const flag = (op: string, was: boolean, now: boolean) => {
    if (now !== was) ops.push({ op: `${now ? "set" : "delete"}_${op}`, value: name });
  };

  if (!original) ops.push({ op: "set_vrf", value: name });
  // Required on the instance and fixed once set: it goes with the instance.
  if (!vrfTableLocked(original) && after.table) ops.push({ op: "set_vrf_table", value: `${name},${after.table}` });
  leaf("vrf_description", before.description, after.description);
  leaf("vrf_vni", before.vni, after.vni);
  flag("vrf_disable", before.disabled, after.disabled);
  flag("vrf_ip_disable_forwarding", before.ipDisableForwarding, after.ipDisableForwarding);
  flag("vrf_ip_nht_no_resolve_via_default", before.ipNhtNoResolve, after.ipNhtNoResolve);
  flag("vrf_ipv6_disable_forwarding", before.ipv6DisableForwarding, after.ipv6DisableForwarding);
  flag("vrf_ipv6_nht_no_resolve_via_default", before.ipv6NhtNoResolve, after.ipv6NhtNoResolve);
  return ops;
}
