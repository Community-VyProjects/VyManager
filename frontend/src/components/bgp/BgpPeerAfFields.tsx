"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import {
  ALLOWAS_IN_RANGE,
  MAXIMUM_PREFIX_RANGE,
  WEIGHT_RANGE,
} from "@/lib/api/bgp-ranges";
import type { BgpNeighborAddressFamilyConfig } from "@/lib/api/bgp";
import type { NumberRange } from "@/lib/validators/number-range";

/** Names the address-family pickers offer; prefix and access lists by IP family. */
export interface BgpPolicyNames {
  routeMaps: string[];
  prefixLists: { ipv4: string[]; ipv6: string[] };
  accessLists: { ipv4: string[]; ipv6: string[] };
  asPathLists: string[];
}

export const EMPTY_POLICY_NAMES: BgpPolicyNames = {
  routeMaps: [],
  prefixLists: { ipv4: [], ipv6: [] },
  accessLists: { ipv4: [], ipv6: [] },
  asPathLists: [],
};

type AfConfig = BgpNeighborAddressFamilyConfig;
type BgpKey = Parameters<ReturnType<typeof useTranslations<"bgp">>>[0];
type TextField = {
  [K in keyof AfConfig]: AfConfig[K] extends string | null ? K : never;
}[keyof AfConfig];
type FlagField = {
  [K in keyof AfConfig]: AfConfig[K] extends boolean ? K : never;
}[keyof AfConfig];
type NumberField = {
  [K in keyof AfConfig]: AfConfig[K] extends number | null ? K : never;
}[keyof AfConfig];

export interface BgpPeerAfFieldsProps {
  /** Element id prefix, unique per modal and family. */
  idPrefix: string;
  afi: string;
  af: AfConfig;
  /** Leaves of this family on the device (capabilities address_family_leaves). */
  leaves: readonly string[];
  names: BgpPolicyNames;
  onChange: <K extends keyof AfConfig>(field: K, value: AfConfig[K]) => void;
}

/**
 * Address-family leaves of a neighbor or a peer-group: both trees take the
 * same leaves, so both modals render this. Each control shows only when the
 * device has its leaf for the family.
 */
export function BgpPeerAfFields({ idPrefix, afi, af, leaves, names, onChange }: BgpPeerAfFieldsProps) {
  const t = useTranslations("bgp");
  const has = (leaf: string) => leaves.includes(leaf);
  const family = afi.startsWith("ipv6") ? "ipv6" : "ipv4";
  const id = (suffix: string) => `${idPrefix}-${afi}-${suffix}`;

  const pick = (field: TextField, labelKey: BgpKey, list: string[]) => (
    <div className="space-y-2">
      <Label htmlFor={id(field)}>{t(labelKey)}</Label>
      <NamedListSelect
        id={id(field)}
        value={af[field] ?? ""}
        names={list}
        onValueChange={(v) => onChange(field, v || null)}
      />
    </div>
  );

  const flag = (field: FlagField, labelKey: BgpKey, indent = false) => (
    <div className={`flex items-center space-x-3${indent ? " pl-6" : ""}`}>
      <Checkbox
        id={id(field)}
        checked={af[field]}
        onCheckedChange={(checked) => onChange(field, checked === true)}
      />
      <Label htmlFor={id(field)} className="cursor-pointer">
        {t(labelKey)}
      </Label>
    </div>
  );

  const count = (field: NumberField, labelKey: BgpKey, range: NumberRange, placeholderKey: BgpKey) => (
    <div className="space-y-2">
      <Label htmlFor={id(field)}>{t(labelKey)}</Label>
      <Input
        id={id(field)}
        type="number"
        value={af[field] != null ? String(af[field]) : ""}
        onChange={(e) => onChange(field, e.target.value ? Number(e.target.value) : null)}
        placeholder={t(placeholderKey)}
        min={range.min}
        max={range.max}
      />
    </div>
  );

  const pair = (left: ReactNode, right: ReactNode) => (
    <div className="grid grid-cols-2 gap-4">
      {left}
      {right}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Policy filters */}
      {has("route-map") && pair(
        pick("route_map_import", "form.routeMapImport", names.routeMaps),
        pick("route_map_export", "form.routeMapExport", names.routeMaps),
      )}
      {has("prefix-list") && pair(
        pick("prefix_list_import", "peerAf.prefixListImport", names.prefixLists[family]),
        pick("prefix_list_export", "peerAf.prefixListExport", names.prefixLists[family]),
      )}
      {has("filter-list") && pair(
        pick("filter_list_import", "peerAf.filterListImport", names.asPathLists),
        pick("filter_list_export", "peerAf.filterListExport", names.asPathLists),
      )}
      {has("distribute-list") && pair(
        pick("distribute_list_import", "peerAf.distributeListImport", names.accessLists[family]),
        pick("distribute_list_export", "peerAf.distributeListExport", names.accessLists[family]),
      )}
      {has("unsuppress-map") && pick("unsuppress_map", "peerAf.unsuppressMap", names.routeMaps)}

      {/* Flags */}
      <div className="space-y-3">
        {has("soft-reconfiguration") && flag("soft_reconfiguration_inbound", "form.softReconfig")}
        {has("nexthop-self") && flag("nexthop_self", "neighborModal.nexthopSelf")}
        {has("nexthop-self") && af.nexthop_self && flag("nexthop_self_force", "neighborModal.force", true)}
        {has("nexthop-local") && flag("nexthop_local_unchanged", "peerAf.nexthopLocalUnchanged")}
        {has("route-reflector-client") && flag("route_reflector_client", "form.routeReflectorClient")}
        {has("route-server-client") && flag("route_server_client", "peerAf.routeServerClient")}
        {has("default-originate") && flag("default_originate", "neighborModal.defaultOriginate")}
        {has("default-originate") && af.default_originate && (
          <div className="pl-6">
            {pick("default_originate_route_map", "neighborModal.defaultOriginateRouteMap", names.routeMaps)}
          </div>
        )}
        {has("as-override") && flag("as_override", "neighborModal.asOverride")}
        {has("remove-private-as") && flag("remove_private_as", "neighborModal.removePrivateAs")}
        {has("remove-private-as") && af.remove_private_as && flag("remove_private_as_all", "neighborModal.all", true)}
        {has("addpath-tx-all") && flag("addpath_tx_all", "peerAf.addpathTxAll")}
        {has("addpath-tx-per-as") && flag("addpath_tx_per_as", "peerAf.addpathTxPerAs")}
      </div>

      {has("attribute-unchanged") && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("peerAf.attributeUnchanged")}</p>
          <div className="flex flex-wrap gap-4">
            {flag("attribute_unchanged_as_path", "peerAf.attributeUnchangedAsPath")}
            {flag("attribute_unchanged_med", "peerAf.attributeUnchangedMed")}
            {flag("attribute_unchanged_next_hop", "peerAf.attributeUnchangedNextHop")}
          </div>
        </div>
      )}

      {has("disable-send-community") && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("peerAf.disableSendCommunity")}</p>
          <div className="flex flex-wrap gap-4">
            {flag("disable_send_community_standard", "peerAf.disableSendCommunityStandard")}
            {flag("disable_send_community_extended", "peerAf.disableSendCommunityExtended")}
          </div>
        </div>
      )}

      {has("capability") && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("peerAf.orf")}</p>
          <div className="flex flex-wrap gap-4">
            {flag("capability_orf_prefix_list_send", "peerAf.orfSend")}
            {flag("capability_orf_prefix_list_receive", "peerAf.orfReceive")}
          </div>
        </div>
      )}

      {has("conditionally-advertise") && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("peerAf.conditionalAdvertise")}</p>
          <p className="text-xs text-muted-foreground">{t("peerAf.conditionalAdvertiseHelp")}</p>
          <div className="grid grid-cols-3 gap-4">
            {pick("conditionally_advertise_advertise_map", "peerAf.advertiseMap", names.routeMaps)}
            {pick("conditionally_advertise_exist_map", "peerAf.existMap", names.routeMaps)}
            {pick("conditionally_advertise_non_exist_map", "peerAf.nonExistMap", names.routeMaps)}
          </div>
        </div>
      )}

      {/* Counts */}
      <div className="grid grid-cols-2 gap-4">
        {has("maximum-prefix") && count("maximum_prefix", "neighborModal.maximumPrefix", MAXIMUM_PREFIX_RANGE, "neighborModal.maxPrefixesPlaceholder")}
        {has("maximum-prefix-out") && count("maximum_prefix_out", "neighborModal.maximumPrefixOut", MAXIMUM_PREFIX_RANGE, "neighborModal.maxPrefixesPlaceholder")}
        {has("allowas-in") && count("allowas_in_number", "neighborModal.allowasIn", ALLOWAS_IN_RANGE, "neighborModal.count")}
        {has("weight") && count("weight", "neighborModal.weight", WEIGHT_RANGE, "neighborModal.weight")}
      </div>
    </div>
  );
}
