import type { EthernetConfigResponse } from "@/lib/api/types/ethernet";

/** `eth0.10` is VLAN 10 on `eth0`; `vlanId` is null for a name without one. */
export function parseInterfaceName(name: string): { parentName: string; vlanId: string | null } {
  const [parentName, vlanId] = name.split(".");
  return { parentName, vlanId: vlanId && !isNaN(parseInt(vlanId)) ? vlanId : null };
}

/** The description the ethernet config gives an interface, a VLAN or a QinQ VLAN (`eth0.100.20`), if any. */
export function interfaceDescription(name: string, config: EthernetConfigResponse | null): string | undefined {
  const named = (wanted: string) => config?.interfaces?.find((iface) => iface.name === wanted);
  const [parentName, outer, inner] = name.split(".");
  if (outer === undefined) return named(name)?.description || undefined;
  const parent = named(parentName);
  const service = parent?.vif_s?.find((vlan) => vlan.vlan_id === outer);
  const vlan = inner === undefined
    ? parent?.vif?.find((candidate) => candidate.vlan_id === outer) ?? service
    : service?.vif_c?.find((candidate) => candidate.vlan_id === inner);
  return vlan?.description || undefined;
}
