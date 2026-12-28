import type {
  IgmpProxyBatchGroup,
  IgmpProxyBatchOperation,
  IgmpProxyInterface,
} from "./igmp-proxy";
import { inRange, type NumberRange } from "../validators/number-range";
import { leaf, multi } from "../save-ops";

type Op = IgmpProxyBatchOperation;

// ============================================================================
// Values. The modals' checks and the emit read values through these.
// ============================================================================

/** The lab `threshold` range (`numeric --range 1-255`). */
export const IGMP_THRESHOLD: NumberRange = { min: 1, max: 255 };

/** A TTL threshold the lab accepts, or null when the text is not one. */
export function igmpThreshold(text: string): number | null {
  const value = text.trim();
  // Blank is not a threshold; inRange alone would pass it.
  return value && inRange(value, IGMP_THRESHOLD) ? Number(value) : null;
}

// ============================================================================
// Interface emits
// ============================================================================

/**
 * Ops for one interface; ``original`` is null on create. An edit sets only
 * the changed leaves and never deletes and re-creates the interface.
 */
export function igmpInterfaceOps(original: IgmpProxyInterface | null, updated: IgmpProxyInterface): Op[] {
  const ops: Op[] = [];
  if (original === null) ops.push({ op: "set_interface" });

  leaf(ops, "set_interface_role", "delete_interface_role", original?.role, updated.role);
  leaf(ops, "set_interface_threshold", "delete_interface_threshold", original?.threshold, updated.threshold);
  multi(ops, "set_interface_alt_subnet", "delete_interface_alt_subnet",
    original?.alt_subnets ?? [], updated.alt_subnets, { clearOp: "delete_interface_all_alt_subnets" });
  multi(ops, "set_interface_whitelist", "delete_interface_whitelist",
    original?.whitelists ?? [], updated.whitelists, { clearOp: "delete_interface_all_whitelists" });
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
