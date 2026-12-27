import type { EthernetConfigResponse } from "@/lib/api/types/ethernet";

/** `eth0.10` is VLAN 10 on `eth0`; `vlanId` is null for a name without one. */
export function parseInterfaceName(name: string): { parentName: string; vlanId: string | null } {
  const [parentName, vlanId] = name.split(".");
  return { parentName, vlanId: vlanId && !isNaN(parseInt(vlanId)) ? vlanId : null };
}

/** The description the ethernet config gives an interface or VLAN, if any. */
export function interfaceDescription(name: string, config: EthernetConfigResponse | null): string | undefined {
  const named = (wanted: string) => config?.interfaces?.find((iface) => iface.name === wanted);
  const direct = named(name)?.description;
  if (direct) return direct;
  const { parentName, vlanId } = parseInterfaceName(name);
  if (vlanId === null) return undefined;
  return named(parentName)?.vif?.find((vif) => vif.vlan_id === vlanId)?.description || undefined;
}
