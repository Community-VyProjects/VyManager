"use client";

import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Plus, Trash2 } from "lucide-react";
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
import { SectionHeader, TextLeaf, useBgpSection } from "./BgpSection";
import { bgpProblemText } from "./bgp-problem-text";

/** The VRF that `import vrf` names for the default routing table. */
const DEFAULT_VRF = "default";

export interface AfCardProps {
  afi: string;
  /** The loaded address family; undefined when it is not configured. */
  af: BgpAddressFamily | undefined;
  /** Sends the save: the global service, or one VRF's. */
  service: BgpWriteService;
  capabilities: BgpCapabilities | null;
  canEdit: boolean;
  /** Re-reads the config after a committed save. */
  onSaved: () => Promise<void>;
}

// ============================================================================
// Administrative distance
// ============================================================================

const DISTANCE_LEAVES = ["external", "internal", "local"] as const;

export function BgpAfDistanceCard({ afi, af, service, capabilities, canEdit, onSaved }: AfCardProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const section = useBgpSection<BgpAfDistanceForm>(t("content.saveFailed"));
  const shown = section.form ?? bgpAfDistanceForm(af);
  const ranges = capabilities?.ranges;
  const distanceRange = bgpRange(ranges, "distance");

  const setRow = (index: number, patch: Partial<BgpAfDistanceForm["prefixes"][number]>) =>
    section.update({ prefixes: shown.prefixes.map((row, i) => (i === index ? { ...row, ...patch } : row)) });

  return (
    <Card>
      <CardContent className="p-6">
        <SectionHeader
          title={t("content.af.distanceTitle")}
          help={t("content.af.distanceHelp")}
          canEdit={canEdit}
          editing={section.editing}
          saving={section.saving}
          onEdit={() => section.start(bgpAfDistanceForm(af))}
          onCancel={section.cancel}
          onSave={() => {
            const form = section.form;
            if (!form) return;
            const problem = bgpAfDistanceProblem(afi, form, ranges);
            void section.save(
              problem ? bgpProblemText(t, problem) : null,
              () => service.saveAfDistance(afi, af, form),
              onSaved,
            );
          }}
        />
        <div className="space-y-4">
          <FormErrorLine message={section.error} />
          <div className="grid grid-cols-3 gap-4">
            {DISTANCE_LEAVES.map((leaf) => (
              <TextLeaf
                key={leaf}
                id={`bgp-af-distance-${leaf}`}
                label={t(`content.params.distance.${leaf}`)}
                value={shown[leaf]}
                editing={section.editing}
                range={distanceRange}
                onChange={(value) => section.update({ [leaf]: value })}
              />
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{t("content.af.distancePrefixes")}</p>
            {shown.prefixes.length === 0 && !section.editing && (
              <p className="text-sm text-muted-foreground">{tc("notSet")}</p>
            )}
            {shown.prefixes.map((row, index) => (
              // Index keys: the prefix is editable, a name key would remount the row while typing.
              <div key={index} className="flex items-end gap-3">
                <div className="flex-1">
                  <TextLeaf
                    id={`bgp-af-distance-prefix-${index}`}
                    label={t("content.prefix")}
                    value={row.prefix}
                    editing={section.editing}
                    placeholder={t("eg", { value: afiFamily(afi) === "ipv6" ? "2001:db8::/32" : "10.0.0.0/8" })}
                    onChange={(value) => setRow(index, { prefix: value })}
                  />
                </div>
                <div className="w-[140px]">
                  <TextLeaf
                    id={`bgp-af-distance-prefix-${index}-value`}
                    label={t("content.af.distanceValue")}
                    value={row.distance}
                    editing={section.editing}
                    range={distanceRange}
                    onChange={(value) => setRow(index, { distance: value })}
                  />
                </div>
                {section.editing && (
                  <Button
                    aria-label={tc("removeValue", { value: row.prefix })}
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-destructive hover:text-destructive"
                    disabled={section.saving}
                    onClick={() => section.update({ prefixes: shown.prefixes.filter((_, i) => i !== index) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {section.editing && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => section.update({ prefixes: [...shown.prefixes, { prefix: "", distance: "" }] })}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t("content.af.addDistancePrefix")}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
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

export function BgpAfVpnCard({ afi, af, leaves, routeMapNames, vrfs, service, capabilities, canEdit, onSaved }: VpnCardProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const section = useBgpSection<BgpAfVpnForm>(t("content.saveFailed"));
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
    <Card>
      <CardContent className="p-6">
        <SectionHeader
          title={t("content.af.vpn.title")}
          help={t("content.af.vpn.help")}
          canEdit={canEdit}
          editing={editing}
          saving={section.saving}
          onEdit={() => section.start(bgpAfVpnForm(af?.vpn))}
          onCancel={section.cancel}
          onSave={() => {
            const form = section.form;
            if (!form) return;
            const problem = bgpAfVpnProblem(form, { ranges, labelKeywords, sidKeywords });
            void section.save(
              problem ? bgpProblemText(t, problem) : null,
              () => service.saveAfVpn(afi, af?.vpn, form),
              onSaved,
            );
          }}
        />
        <div className="space-y-4">
          <FormErrorLine message={section.error} />
          {(has("export") || has("import")) && (
            <div className="flex flex-wrap gap-6">
              {has("export") && flag("bgp-af-vpn-export", "export_vpn", t("content.af.vpn.exportVpn"))}
              {has("import") && flag("bgp-af-vpn-import", "import_vpn", t("content.af.vpn.importVpn"))}
            </div>
          )}
          {has("import") && (
            <div className="space-y-1">
              <Label htmlFor="bgp-af-vpn-import-vrf" className="text-xs">{t("content.af.vpn.importVrf")}</Label>
              {editing ? (
                <VrfMultiSelect
                  id="bgp-af-vpn-import-vrf"
                  values={shown.import_vrfs}
                  onChange={(values) => section.update({ import_vrfs: values })}
                  vrfs={vrfs}
                  extraOptions={[{ label: DEFAULT_VRF, value: DEFAULT_VRF }]}
                />
              ) : (
                <p className="text-sm font-mono p-2 bg-muted rounded-md">
                  {shown.import_vrfs.length > 0
                    ? shown.import_vrfs.join(", ")
                    : <span className="text-muted-foreground">{tc("notSet")}</span>}
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            {has("label") && (
              <TextLeaf
                id="bgp-af-vpn-label"
                label={t("content.af.vpn.labelVpnExport")}
                value={shown.label_vpn_export}
                editing={editing}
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
                placeholder={t("eg", { value: "65001:100" })}
                onChange={(value) => section.update({ rd_vpn_export: value })}
              />
            )}
          </div>
          {has("label") && flag("bgp-af-vpn-label-per-nexthop", "label_vpn_per_nexthop", t("content.af.vpn.labelPerNexthop"))}
          {has("route-target") && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-4">
                {ROUTE_TARGET_LEAVES.map(([key, label]) => (
                  <TextLeaf
                    key={key}
                    id={`bgp-af-vpn-${key}`}
                    label={t(label)}
                    value={shown[key]}
                    editing={editing}
                    placeholder={t("eg", { value: "65001:100" })}
                    onChange={(value) => section.update({ [key]: value })}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("content.af.vpn.routeTargetHelp")}</p>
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
      </CardContent>
    </Card>
  );
}
