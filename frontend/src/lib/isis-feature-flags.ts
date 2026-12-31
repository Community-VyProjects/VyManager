/** ISIS UI gates on capability feature flags, never on a version string. */

export interface IsisFeatureLeaf {
  supported: boolean;
}

export interface IsisFeatureFlags {
  interface_fast_reroute: IsisFeatureLeaf;
  srv6: IsisFeatureLeaf;
  te_export: IsisFeatureLeaf;
  ldp_sync: IsisFeatureLeaf;
  attached_bit: IsisFeatureLeaf;
}

/** Interface LFA, remote LFA and TI-LFA (``interface <if> fast-reroute``). */
export function isisInterfaceFastRerouteSupported(features: IsisFeatureFlags | undefined): boolean {
  return features?.interface_fast_reroute?.supported === true;
}

/** SRv6 locator, interface and node MSD. */
export function isisSrv6Supported(features: IsisFeatureFlags | undefined): boolean {
  return features?.srv6?.supported === true;
}

export function isisTeExportSupported(features: IsisFeatureFlags | undefined): boolean {
  return features?.te_export?.supported === true;
}

/** Router-level ``ldp-sync``; FRR refuses it below a VRF. */
export function isisLdpSyncSupported(features: IsisFeatureFlags | undefined): boolean {
  return features?.ldp_sync?.supported === true;
}

/** ``set-attached-bit``; the commit fails on VyOS 1.4 and 1.5. */
export function isisAttachedBitSupported(features: IsisFeatureFlags | undefined): boolean {
  return features?.attached_bit?.supported === true;
}
