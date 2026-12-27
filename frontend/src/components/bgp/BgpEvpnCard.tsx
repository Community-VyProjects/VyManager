"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { SectionCard } from "@/components/ui/section-editor";
import { Plus, Trash2 } from "lucide-react";
import { bgpRange } from "@/lib/api/bgp-ranges";
import {
  bgpEvpnForm,
  bgpEvpnProblem,
  BLANK_EVPN_VNI,
  evpnListId,
  type BgpEvpnForm,
  type BgpEvpnVniRow,
} from "@/lib/api/bgp-save-ops";
import { loadedFamily, type AfCardProps } from "./BgpAfCards";
import { LeafValue, ListLeaf, TextLeaf } from "./BgpLeaves";
import { useBgpSection } from "./useBgpSection";

const RT_LISTS = [
  ["route_target_both", "content.af.vpn.routeTargetBoth"],
  ["route_target_import", "content.af.vpn.routeTargetImport"],
  ["route_target_export", "content.af.vpn.routeTargetExport"],
] as const;

const ADVERTISE = [
  ["advertise_ipv4_unicast", "advertise_ipv4_unicast_route_map", "content.af.evpn.advertiseIpv4"],
  ["advertise_ipv6_unicast", "advertise_ipv6_unicast_route_map", "content.af.evpn.advertiseIpv6"],
] as const;

const SWITCHES = [
  ["default_originate_ipv4", "content.af.evpn.defaultOriginateIpv4"],
  ["default_originate_ipv6", "content.af.evpn.defaultOriginateIpv6"],
  ["flooding_disable", "content.af.evpn.floodingDisable"],
  ["flooding_head_end_replication", "content.af.evpn.floodingHeadEnd"],
] as const;

const VNI_FLAGS = {
  "advertise-default-gw": "advertise_default_gw",
  "advertise-svi-ip": "advertise_svi_ip",
} as const;

/** Catalog label of each flag the lab has; a value without one shows its CLI token. */
const FLAG_LABELS = {
  "advertise-all-vni": "content.af.evpn.flags.advertise-all-vni",
  "advertise-default-gw": "content.af.evpn.flags.advertise-default-gw",
  "advertise-svi-ip": "content.af.evpn.flags.advertise-svi-ip",
  "disable-ead-evi-rx": "content.af.evpn.flags.disable-ead-evi-rx",
  "disable-ead-evi-tx": "content.af.evpn.flags.disable-ead-evi-tx",
  "rt-auto-derive": "content.af.evpn.flags.rt-auto-derive",
} as const;

interface EvpnCardProps extends Omit<AfCardProps, "afi"> {
  routeMapNames: string[];
}

const EVPN = "l2vpn-evpn";

/** Every leaf of `address-family l2vpn-evpn`: one form, saved as one commit. */
export function BgpEvpnCard({ families, service, capabilities, routeMapNames, canEdit, screen, onSaved }: EvpnCardProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const section = useBgpSection<BgpEvpnForm>(t("content.saveFailed"), screen);
  const af = loadedFamily(families, EVPN);
  const shown = section.form ?? bgpEvpnForm(af);
  const flagLabel = (flag: string) => (flag in FLAG_LABELS ? t(FLAG_LABELS[flag as keyof typeof FLAG_LABELS]) : flag);
  const vniLabel = (row: BgpEvpnVniRow, index: number) =>
    row.vni.trim() ? t("content.af.evpn.vniRow", { vni: row.vni.trim() }) : t("content.af.evpn.vniPosition", { position: index + 1 });
  const editing = section.editing;
  const locked = !editing || section.saving;
  const features = capabilities?.features;
  const ranges = capabilities?.ranges;
  // advertise-all-vni has its own flag: it is refused below a VRF.
  const allVni = Boolean(features?.l2vpn_evpn_advertise_all_vni?.supported);
  const flags = (features?.l2vpn_evpn_control_flags?.flags || []).filter((flag) => flag !== "advertise-all-vni" || allVni);
  const vniFlags = (features?.l2vpn_evpn_vni_flags?.flags || []).filter(
    (flag): flag is keyof typeof VNI_FLAGS => flag in VNI_FLAGS,
  );

  const setPending = (id: string, value: string) => section.update({ pending: { ...shown.pending, [id]: value } });
  const setVni = (index: number, patch: Partial<BgpEvpnVniRow>) =>
    section.update({ vnis: shown.vnis.map((row, i) => (i === index ? { ...row, ...patch } : row)) });
  const removeVni = (index: number) => {
    // The typed-but-not-added chips are kept by row index: a removed row drops them all.
    const pending = Object.fromEntries(Object.entries(shown.pending).filter(([id]) => !id.startsWith("vni.")));
    section.update({ vnis: shown.vnis.filter((_, i) => i !== index), pending });
  };

  const check = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <div key={id} className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} disabled={locked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="text-sm cursor-pointer">{label}</Label>
    </div>
  );

  return (
    <SectionCard
      title={t("content.af.evpnTitle")}
      canEdit={canEdit}
      editing={editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(bgpEvpnForm(af))}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(bgpEvpnProblem(af, form, ranges), async () => {
          await service.saveEvpn(families, form);
          await onSaved();
        });
      }}
    >
        <div className="space-y-4">
          {features?.l2vpn_evpn_control_flags?.supported && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {flags.map((flag) =>
                check(`evpn-flag-${flag}`, flagLabel(flag), shown.flags.includes(flag), (on) =>
                  section.update({ flags: on ? [...shown.flags, flag] : shown.flags.filter((name) => name !== flag) }),
                ),
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {SWITCHES.map(([key, label]) => check(`evpn-${key}`, t(label), shown[key], (on) => section.update({ [key]: on })))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {ADVERTISE.map(([flag, routeMap, label]) => (
              <div key={flag} className="space-y-2">
                {check(`evpn-${flag}`, t(label), shown[flag], (on) => section.update({ [flag]: on }))}
                <div className="space-y-1">
                  <Label htmlFor={`evpn-${routeMap}`} className="text-xs">{t("content.routeMap")}</Label>
                  <NamedListSelect
                    id={`evpn-${routeMap}`}
                    value={shown[flag] ? shown[routeMap] : ""}
                    names={routeMapNames}
                    // The route-map sits under its unicast node.
                    disabled={locked || !shown[flag]}
                    onValueChange={(value) => section.update({ [routeMap]: value })}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {features?.l2vpn_evpn_advertise_pip?.supported && (
              <TextLeaf
                id="evpn-advertise-pip"
                label={t("content.af.evpn.advertisePip")}
                value={shown.advertise_pip}
                editing={editing}
                disabled={section.saving}
                placeholder={t("eg", { value: "192.0.2.1" })}
                onChange={(value) => section.update({ advertise_pip: value })}
              />
            )}
            <TextLeaf
              id="evpn-rd"
              label={t("content.af.evpn.rd")}
              value={shown.rd}
              editing={editing}
              disabled={section.saving}
              placeholder={t("eg", { value: "65001:100" })}
              onChange={(value) => section.update({ rd: value })}
            />
            <TextLeaf
              id="evpn-soo"
              label={t("content.af.evpn.soo")}
              value={shown.mac_vrf_soo}
              editing={editing}
              disabled={section.saving}
              placeholder={t("eg", { value: "65001:100" })}
              onChange={(value) => section.update({ mac_vrf_soo: value })}
            />
            <TextLeaf
              id="evpn-evi-limit"
              label={t("content.af.evpn.eviLimit")}
              value={shown.ead_es_frag_evi_limit}
              editing={editing}
              disabled={section.saving}
              range={bgpRange(ranges, "evi_limit")}
              onChange={(value) => section.update({ ead_es_frag_evi_limit: value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            {RT_LISTS.map(([key, label]) => (
              <ListLeaf
                key={key}
                id={`evpn-${key}`}
                label={t(label)}
                values={shown[key]}
                editing={editing}
                disabled={section.saving}
                draft={shown.pending[evpnListId(key)] ?? ""}
                onDraftChange={(value) => setPending(evpnListId(key), value)}
                onChange={(values) => section.update({ [key]: values })}
              />
            ))}
            <ListLeaf
              id="evpn-ead-es-route-target"
              label={t("content.af.evpn.eadEsRouteTarget")}
              values={shown.ead_es_route_target_export}
              editing={editing}
              disabled={section.saving}
              draft={shown.pending[evpnListId("ead_es_route_target_export")] ?? ""}
              onDraftChange={(value) => setPending(evpnListId("ead_es_route_target_export"), value)}
              onChange={(values) => section.update({ ead_es_route_target_export: values })}
            />
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground">{t("content.af.evpn.vnis")}</p>
            {shown.vnis.length === 0 && !editing && <p className="text-sm text-muted-foreground">{tc("notSet")}</p>}
            {shown.vnis.map((row, index) => (
              // Index keys: the VNI number is editable, a name key would remount the row while typing.
              <div
                key={index}
                role="group"
                aria-label={vniLabel(row, index)}
                className="space-y-3 rounded-lg border p-3"
              >
                <div className="flex items-end gap-3">
                  <div className="w-[160px]">
                    <TextLeaf
                      id={`evpn-vni-${index}`}
                      label={t("content.af.evpn.vni")}
                      value={row.vni}
                      editing={editing}
                      disabled={section.saving}
                      range={bgpRange(ranges, "vni")}
                      onChange={(value) => setVni(index, { vni: value })}
                    />
                  </div>
                  <div className="flex flex-1 flex-wrap gap-4 pb-2">
                    {vniFlags.map((flag) =>
                      check(`evpn-vni-${index}-${flag}`, flagLabel(flag), row[VNI_FLAGS[flag]], (on) =>
                        setVni(index, { [VNI_FLAGS[flag]]: on }),
                      ),
                    )}
                  </div>
                  {editing && (
                    <Button
                      type="button"
                      aria-label={tc("removeValue", { value: vniLabel(row, index) })}
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-destructive hover:text-destructive"
                      disabled={section.saving}
                      onClick={() => removeVni(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                {/* Lab: a VNI's rd and route targets need advertise-all-vni, which this device may not take here. */}
                {allVni && (
                  <div className="grid grid-cols-2 gap-4">
                    <TextLeaf
                      id={`evpn-vni-${index}-rd`}
                      label={t("content.af.evpn.rd")}
                      value={row.rd}
                      editing={editing}
                      disabled={section.saving}
                      placeholder={t("eg", { value: "65001:100" })}
                      onChange={(value) => setVni(index, { rd: value })}
                    />
                    {RT_LISTS.map(([key, label]) => (
                      <ListLeaf
                        key={key}
                        id={`evpn-vni-${index}-${key}`}
                        label={t(label)}
                        values={row[key]}
                        editing={editing}
                        disabled={section.saving}
                        draft={shown.pending[evpnListId(key, index)] ?? ""}
                        onDraftChange={(value) => setPending(evpnListId(key, index), value)}
                        onChange={(values) => setVni(index, { [key]: values })}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
            {editing && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={section.saving}
                onClick={() => section.update({ vnis: [...shown.vnis, { ...BLANK_EVPN_VNI }] })}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t("content.af.evpn.addVni")}
              </Button>
            )}
          </div>
        </div>
    </SectionCard>
  );
}

/** `local-install interface` of a flowspec address family. */
export function BgpLocalInstallCard({ afi, families, service, canEdit, screen, onSaved }: AfCardProps) {
  const t = useTranslations("bgp");
  const section = useBgpSection<{ interfaces: string[] }>(t("content.saveFailed"), screen);
  const af = loadedFamily(families, afi);
  const loaded = af?.local_install_interfaces || [];
  const shown = section.form?.interfaces ?? loaded;

  return (
    <SectionCard
      title={t("content.af.localInstall")}
      canEdit={canEdit}
      editing={section.editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start({ interfaces: [...loaded] })}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(null, async () => {
          await service.saveLocalInstall(families, afi, form.interfaces);
          await onSaved();
        });
      }}
    >
      {section.editing ? (
        <div className="space-y-1">
          <Label htmlFor="bgp-af-local-install" className="text-xs">{t("content.af.localInstallInterfaces")}</Label>
          <InterfaceMultiSelect
            id="bgp-af-local-install"
            values={shown}
            disabled={section.saving}
            onChange={(interfaces) => section.update({ interfaces })}
          />
        </div>
      ) : (
        <LeafValue label={t("content.af.localInstallInterfaces")} value={shown.join(t("listSeparator"))} />
      )}
    </SectionCard>
  );
}
