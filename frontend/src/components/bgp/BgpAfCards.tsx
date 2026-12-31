"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { SectionCard, type ScreenBusy } from "@/components/ui/section-editor";
import type { BgpAddressFamily, BgpCapabilities, BgpWriteService } from "@/lib/api/bgp";
import {
  bgpAfDistanceForm,
  bgpAfDistanceProblem,
  bgpAfVpnForm,
  bgpAfVpnProblem,
  type BgpAfDistanceForm,
  type BgpAfVpnForm,
} from "@/lib/api/bgp-save-ops";
import { afiFamily, bgpRange } from "@/lib/api/bgp-ranges";
import type { VrfInstance } from "@/lib/api/vrf";
import { BgpDistancePrefixRows, LeafValue, ListLeaf, TextLeaf } from "./BgpLeaves";
import { useBgpSection } from "./useBgpSection";

/** The VRF that `import vrf` names for the default routing table. */
const DEFAULT_VRF = "default";

export interface AfCardProps {
  afi: string;
  /** Every loaded address family: an edit that empties one deletes it. */
  families: BgpAddressFamily[];
  /** Sends the save: the global service, or one VRF's. */
  service: BgpWriteService;
  capabilities: BgpCapabilities | null;
  canEdit: boolean;
  /** The page's one busy state. */
  screen: ScreenBusy;
  /** Re-reads the config after a committed save. */
  onSaved: () => Promise<void>;
}

/** The loaded family a card edits; undefined when it is not configured. */
export const loadedFamily = (families: BgpAddressFamily[], afi: string): BgpAddressFamily | undefined =>
  families.find((family) => family.afi === afi);

// ============================================================================
// Administrative distance
// ============================================================================

const DISTANCE_LEAVES = ["external", "internal", "local"] as const;

export function BgpAfDistanceCard({ afi, families, service, capabilities, canEdit, screen, onSaved }: AfCardProps) {
  const t = useTranslations("bgp");
  const section = useBgpSection<BgpAfDistanceForm>(t("content.saveFailed"), screen);
  const af = loadedFamily(families, afi);
  const shown = section.form ?? bgpAfDistanceForm(af);
  const ranges = capabilities?.ranges;
  const distanceRange = bgpRange(ranges, "distance");

  return (
    <SectionCard
      title={t("content.params.distanceTitle")}
      canEdit={canEdit}
      editing={section.editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(bgpAfDistanceForm(af))}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(bgpAfDistanceProblem(afi, form, ranges), async () => {
          await service.saveAfDistance(families, afi, form);
          await onSaved();
        });
      }}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("content.af.distanceHelp")}</p>
        <div className="grid grid-cols-3 gap-4">
          {DISTANCE_LEAVES.map((leaf) => (
            <TextLeaf
              key={leaf}
              id={`bgp-af-distance-${leaf}`}
              label={t(`content.params.distance.${leaf}`)}
              value={shown[leaf]}
              editing={section.editing}
              disabled={section.saving}
              range={distanceRange}
              onChange={(value) => section.update({ [leaf]: value })}
            />
          ))}
        </div>
        <BgpDistancePrefixRows
          idPrefix="bgp-af-distance-prefix"
          rows={shown.prefixes}
          editing={section.editing}
          disabled={section.saving}
          range={distanceRange}
          example={afiFamily(afi) === "ipv6" ? "2001:db8::/32" : "10.0.0.0/8"}
          onChange={(prefixes) => section.update({ prefixes })}
        />
      </div>
    </SectionCard>
  );
}

// ============================================================================
// VPN export / import
// ============================================================================

interface VpnCardProps extends AfCardProps {
  /** Leaves of this AFI (capabilities.address_family_leaves.global[afi]). */
  leaves: string[];
  routeMapNames: string[];
  /** Configured VRFs, for `import vrf`. */
  vrfs: VrfInstance[];
}

const ROUTE_MAP_LEAVES = [
  ["route_map_vpn_import", "content.af.vpn.routeMapVpnImport"],
  ["route_map_vpn_export", "content.af.vpn.routeMapVpnExport"],
  ["route_map_vrf_import", "content.af.vpn.routeMapVrfImport"],
] as const;

const ROUTE_TARGET_LEAVES = [
  ["route_target_vpn_both", "content.af.vpn.routeTargetBoth"],
  ["route_target_vpn_import", "content.af.vpn.routeTargetImport"],
  ["route_target_vpn_export", "content.af.vpn.routeTargetExport"],
] as const;

export function BgpAfVpnCard({ afi, families, leaves, routeMapNames, vrfs, service, capabilities, canEdit, screen, onSaved }: VpnCardProps) {
  const t = useTranslations("bgp");
  const section = useBgpSection<BgpAfVpnForm>(t("content.saveFailed"), screen);
  const af = loadedFamily(families, afi);
  const shown = section.form ?? bgpAfVpnForm(af?.vpn);
  const editing = section.editing;
  const has = (leaf: string) => leaves.includes(leaf);
  const ranges = capabilities?.ranges;
  const labelKeywords = capabilities?.features.label_vpn_export?.values || [];
  const sidKeywords = capabilities?.features.sid_export?.values || [];
  const keywordPlaceholder = (keywords: string[], key: "label" | "sid_index") =>
    t("content.af.vpn.keywordPlaceholder", { keywords: keywords.join(t("listSeparator")), ...bgpRange(ranges, key) });

  const flag = (id: string, key: "export_vpn" | "import_vpn" | "label_vpn_per_nexthop", label: string) => (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={shown[key]}
        disabled={!editing || section.saving}
        onCheckedChange={(c) => section.update({ [key]: c === true })}
      />
      <Label htmlFor={id} className="text-sm cursor-pointer">{label}</Label>
    </div>
  );

  return (
    <SectionCard
      title={t("content.af.vpn.title")}
      canEdit={canEdit}
      editing={editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(bgpAfVpnForm(af?.vpn))}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(bgpAfVpnProblem(form, { ranges, labelKeywords, sidKeywords }), async () => {
          await service.saveAfVpn(families, afi, form);
          await onSaved();
        });
      }}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("content.af.vpn.help")}</p>
        {(has("export") || has("import")) && (
          <div className="flex flex-wrap gap-6">
            {has("export") && flag("bgp-af-vpn-export", "export_vpn", t("content.af.vpn.exportVpn"))}
            {has("import") && flag("bgp-af-vpn-import", "import_vpn", t("content.af.vpn.importVpn"))}
          </div>
        )}
        {has("import") && (
          editing ? (
            <div className="space-y-1">
              <Label htmlFor="bgp-af-vpn-import-vrf" className="text-xs">{t("content.af.vpn.importVrf")}</Label>
              <VrfMultiSelect
                id="bgp-af-vpn-import-vrf"
                values={shown.import_vrfs}
                onChange={(values) => section.update({ import_vrfs: values })}
                vrfs={vrfs}
                extraOptions={[{ label: DEFAULT_VRF, value: DEFAULT_VRF }]}
                disabled={section.saving}
              />
            </div>
          ) : (
            <LeafValue label={t("content.af.vpn.importVrf")} value={shown.import_vrfs.join(t("listSeparator"))} />
          )
        )}
        <div className="grid grid-cols-2 gap-4">
          {has("label") && (
            <TextLeaf
              id="bgp-af-vpn-label"
              label={t("content.af.vpn.labelVpnExport")}
              value={shown.label_vpn_export}
              editing={editing}
              disabled={section.saving}
              placeholder={keywordPlaceholder(labelKeywords, "label")}
              onChange={(value) => section.update({ label_vpn_export: value })}
            />
          )}
          {has("sid") && (
            <TextLeaf
              id="bgp-af-vpn-sid"
              label={t("content.af.vpn.sidVpnExport")}
              value={shown.sid_vpn_export}
              editing={editing}
              disabled={section.saving}
              placeholder={keywordPlaceholder(sidKeywords, "sid_index")}
              onChange={(value) => section.update({ sid_vpn_export: value })}
            />
          )}
          {has("nexthop") && (
            <TextLeaf
              id="bgp-af-vpn-nexthop"
              label={t("content.af.vpn.nexthopVpnExport")}
              value={shown.nexthop_vpn_export}
              editing={editing}
              disabled={section.saving}
              placeholder={t("eg", { value: "192.0.2.1" })}
              onChange={(value) => section.update({ nexthop_vpn_export: value })}
            />
          )}
          {has("rd") && (
            <TextLeaf
              id="bgp-af-vpn-rd"
              label={t("content.af.vpn.rdVpnExport")}
              value={shown.rd_vpn_export}
              editing={editing}
              disabled={section.saving}
              placeholder={t("eg", { value: "65001:100" })}
              onChange={(value) => section.update({ rd_vpn_export: value })}
            />
          )}
        </div>
        {has("label") && flag("bgp-af-vpn-label-per-nexthop", "label_vpn_per_nexthop", t("content.af.vpn.labelPerNexthop"))}
        {has("route-target") && (
          <div className="grid grid-cols-3 gap-4">
            {ROUTE_TARGET_LEAVES.map(([key, label]) => (
              <ListLeaf
                key={key}
                id={`bgp-af-vpn-${key}`}
                label={t(label)}
                values={shown[key]}
                editing={editing}
                disabled={section.saving}
                draft={shown.drafts[key] ?? ""}
                onDraftChange={(draft) => section.update({ drafts: { ...shown.drafts, [key]: draft } })}
                onChange={(values) => section.update({ [key]: values })}
              />
            ))}
          </div>
        )}
        {(has("route-map") || has("route-map vrf")) && (
          <div className="grid grid-cols-3 gap-4">
            {ROUTE_MAP_LEAVES.filter(([key]) => has(key === "route_map_vrf_import" ? "route-map vrf" : "route-map")).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`bgp-af-vpn-${key}`} className="text-xs">{t(label)}</Label>
                <NamedListSelect
                  id={`bgp-af-vpn-${key}`}
                  value={shown[key]}
                  names={routeMapNames}
                  disabled={!editing || section.saving}
                  onValueChange={(value) => section.update({ [key]: value })}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
