import type {
  IgmpProxyBatchGroup,
  IgmpProxyBatchOperation,
  IgmpProxyInterface,
} from "./igmp-proxy";

type Op = IgmpProxyBatchOperation;

// ============================================================================
// Values. The modals' checks and the emit read values through these.
// ============================================================================

/** The lab `threshold` range (`numeric --range 1-255`). */
export const IGMP_THRESHOLD = { min: 1, max: 255 } as const;

/** A TTL threshold the lab accepts, or null when the text is not one. */
export function igmpThreshold(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n >= IGMP_THRESHOLD.min && n <= IGMP_THRESHOLD.max ? n : null;
}

/** A list with the entry still typed in its add box appended (trimmed), unless blank or already listed. */
export function withPendingEntry(list: string[], typed: string): string[] {
  const value = typed.trim();
  return value === "" || list.includes(value) ? list : [...list, value];
}

/** Trimmed, de-duplicated, non-blank entries of a multi-value leaf. */
function listValues(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
}

function roleValue(role: string | null): string | null {
  const text = (role ?? "").trim();
  return text === "" ? null : text;
}

// ============================================================================
// Interface emits
// ============================================================================

/**
 * Set added entries and delete removed ones. A list emptied by the edit
 * emits the bulk delete of the leaf instead of one delete per entry.
 */
function listOps(ops: Op[], setOp: string, deleteOp: string, deleteAllOp: string,
  before: string[], after: string[]): void {
  const b = listValues(before);
  const a = listValues(after);
  if (a.length === 0) {
    if (b.length > 0) ops.push({ op: deleteAllOp });
    return;
  }
  for (const value of b.filter((v) => !a.includes(v))) ops.push({ op: deleteOp, value });
  for (const value of a.filter((v) => !b.includes(v))) ops.push({ op: setOp, value });
}

/**
 * Ops for one interface; ``original`` is null on create. An edit sets only
 * the changed leaves and never deletes and re-creates the interface.
 */
export function igmpInterfaceOps(original: IgmpProxyInterface | null, updated: IgmpProxyInterface): Op[] {
  const ops: Op[] = [];
  if (original === null) ops.push({ op: "set_interface" });

  const roleBefore = original ? roleValue(original.role) : null;
  const roleAfter = roleValue(updated.role);
  if (roleAfter !== roleBefore) {
    ops.push(roleAfter === null ? { op: "delete_interface_role" } : { op: "set_interface_role", value: roleAfter });
  }

  const thresholdBefore = original?.threshold ?? null;
  const thresholdAfter = updated.threshold ?? null;
  if (thresholdAfter !== thresholdBefore) {
    ops.push(
      thresholdAfter === null
        ? { op: "delete_interface_threshold" }
        : { op: "set_interface_threshold", value: String(thresholdAfter) }
    );
  }

  listOps(ops, "set_interface_alt_subnet", "delete_interface_alt_subnet", "delete_interface_all_alt_subnets",
    original?.alt_subnets ?? [], updated.alt_subnets);
  listOps(ops, "set_interface_whitelist", "delete_interface_whitelist", "delete_interface_all_whitelists",
    original?.whitelists ?? [], updated.whitelists);
  return ops;
}

/** One group per interface; an unchanged edit yields no group. */
export function igmpInterfaceGroups(original: IgmpProxyInterface | null, updated: IgmpProxyInterface): IgmpProxyBatchGroup[] {
  const name = (original ?? updated).name.trim();
  const operations = igmpInterfaceOps(original, updated);
  return operations.length === 0 ? [] : [{ interface: name, operations }];
}

/** Setup creates every interface in one commit (the lab needs one upstream and a downstream together). */
export function igmpSetupGroups(interfaces: IgmpProxyInterface[]): IgmpProxyBatchGroup[] {
  return interfaces.flatMap((iface) => igmpInterfaceGroups(null, iface));
}

export function igmpDeleteInterfaceGroups(name: string): IgmpProxyBatchGroup[] {
  return [{ interface: name.trim(), operations: [{ op: "delete_interface" }] }];
}

// ============================================================================
// Global emits
// ============================================================================

export type IgmpToggle = "disable" | "quickleave";

const TOGGLE_OPS: Record<IgmpToggle, { set: string; delete: string }> = {
  disable: { set: "set_disable", delete: "delete_disable" },
  quickleave: { set: "set_disable_quickleave", delete: "delete_disable_quickleave" },
};

/** `value` is the state of the `disable` / `disable-quickleave` flag after the save. */
export function igmpToggleGroups(kind: IgmpToggle, value: boolean): IgmpProxyBatchGroup[] {
  const ops = TOGGLE_OPS[kind];
  return [{ operations: [{ op: value ? ops.set : ops.delete }] }];
}

/** Deletes all of `protocols igmp-proxy`, including a bare node left after the last interface. */
export function igmpDeleteAllGroups(): IgmpProxyBatchGroup[] {
  return [{ operations: [{ op: "delete_igmp_proxy" }] }];
}
