"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { SectionCard, type ScreenBusy } from "@/components/ui/section-editor";
import { Plus, Trash2 } from "lucide-react";
import type { BgpCapabilities, BgpConfig, BgpWriteService } from "@/lib/api/bgp";
import { bgpRange } from "@/lib/api/bgp-ranges";
import {
  bgpInterfaceRows,
  bgpListenForm,
  bgpListenProblem,
  bgpSrv6Form,
  bgpSrv6Problem,
  type BgpInterfaceRow,
  type BgpListenForm,
  type BgpSrv6Form,
} from "@/lib/api/bgp-save-ops";
import { LeafValue, TextLeaf } from "./BgpLeaves";
import { useBgpSection } from "./useBgpSection";

interface OverviewCardProps {
  config: BgpConfig;
  capabilities: BgpCapabilities | null;
  /** Sends the save: the global service, or one VRF's. */
  service: BgpWriteService;
  canEdit: boolean;
  /** The page's one busy state. */
  screen: ScreenBusy;
  /** Re-reads the config after a committed save. */
  onSaved: () => Promise<void>;
}

/** `listen limit` and `listen range <prefix> peer-group <name>`. */
export function BgpListenCard({ config, capabilities, service, canEdit, screen, onSaved }: OverviewCardProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const section = useBgpSection<BgpListenForm>(t("content.saveFailed"), screen);
  const shown = section.form ?? bgpListenForm(config.listen);
  const editing = section.editing;
  const ranges = capabilities?.ranges;
  const peerGroups = config.peer_groups.map((group) => group.name);
  const setRow = (index: number, patch: Partial<BgpListenForm["ranges"][number]>) =>
    section.update({ ranges: shown.ranges.map((row, i) => (i === index ? { ...row, ...patch } : row)) });

  return (
    <SectionCard
      title={t("content.overview.listenTitle")}
      canEdit={canEdit}
      editing={editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(bgpListenForm(config.listen))}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(bgpListenProblem(form, ranges), async () => {
          await service.saveListen(config.listen, form);
          await onSaved();
        });
      }}
    >
        <div className="space-y-4">
          <div className="w-[220px]">
            <TextLeaf
              id="bgp-listen-limit"
              label={t("content.overview.connectionLimit")}
              value={shown.limit}
              editing={editing}
              disabled={section.saving}
              range={bgpRange(ranges, "listen_limit")}
              onChange={(limit) => section.update({ limit })}
            />
          </div>
          <div className="space-y-2">
            {shown.ranges.map((row, index) => (
              // Index keys: the prefix is editable, a name key would remount the row while typing.
              <div key={index} className="flex items-end gap-3">
                <div className="flex-1">
                  <TextLeaf
                    id={`bgp-listen-range-${index}`}
                    label={t("content.prefix")}
                    value={row.prefix}
                    editing={editing}
                    disabled={section.saving}
                    placeholder={t("eg", { value: "10.0.0.0/24" })}
                    onChange={(prefix) => setRow(index, { prefix })}
                  />
                </div>
                <div className="flex-1 space-y-1">
                  <Label htmlFor={`bgp-listen-range-${index}-peer-group`} className="text-xs">{t("content.peerGroup")}</Label>
                  <NamedListSelect
                    id={`bgp-listen-range-${index}-peer-group`}
                    value={row.peerGroup}
                    names={peerGroups}
                    disabled={!editing || section.saving}
                    onValueChange={(peerGroup) => setRow(index, { peerGroup })}
                  />
                </div>
                {editing && (
                  <Button
                    type="button"
                    aria-label={tc("removeValue", { value: row.prefix || t("content.prefix") })}
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-destructive hover:text-destructive"
                    disabled={section.saving}
                    onClick={() => section.update({ ranges: shown.ranges.filter((_, i) => i !== index) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {editing && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={section.saving}
                onClick={() => section.update({ ranges: [...shown.ranges, { prefix: "", peerGroup: "" }] })}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t("content.listen.addRange")}
              </Button>
            )}
          </div>
        </div>
    </SectionCard>
  );
}

/** `srv6 locator` and `sid vpn per-vrf export`. */
export function BgpSrv6Card({ config, capabilities, service, canEdit, screen, onSaved }: OverviewCardProps) {
  const t = useTranslations("bgp");
  const section = useBgpSection<BgpSrv6Form>(t("content.saveFailed"), screen);
  const shown = section.form ?? bgpSrv6Form(config);
  const ranges = capabilities?.ranges;
  const sidKeywords = capabilities?.features.sid_export?.values || [];

  return (
    <SectionCard
      title={t("content.srv6.title")}
      canEdit={canEdit}
      editing={section.editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(bgpSrv6Form(config))}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(bgpSrv6Problem(form, { ranges, sidKeywords }), async () => {
          await service.saveSrv6(config, form);
          await onSaved();
        });
      }}
    >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {section.editing ? (
              <div className="space-y-1">
                <Label htmlFor="bgp-srv6-locator" className="text-xs">{t("content.srv6.locator")}</Label>
                {/* A stored locator that is not configured stays in the list. */}
                <NamedListSelect
                  id="bgp-srv6-locator"
                  value={shown.locator}
                  names={config.srv6_locator_names || []}
                  disabled={section.saving}
                  onValueChange={(locator) => section.update({ locator })}
                />
              </div>
            ) : (
              <LeafValue label={t("content.srv6.locator")} value={shown.locator} />
            )}
            <TextLeaf
              id="bgp-sid-per-vrf-export"
              label={t("content.srv6.sidPerVrfExport")}
              value={shown.sidExport}
              editing={section.editing}
              disabled={section.saving}
              placeholder={t("content.af.vpn.keywordPlaceholder", {
                keywords: sidKeywords.join(t("listSeparator")),
                ...bgpRange(ranges, "sid_index"),
              })}
              onChange={(sidExport) => section.update({ sidExport })}
            />
          </div>
        </div>
    </SectionCard>
  );
}

/** `interface <if> mpls forwarding`. */
export function BgpInterfacesCard({ config, service, canEdit, screen, onSaved }: OverviewCardProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const section = useBgpSection<{ rows: BgpInterfaceRow[] }>(t("content.saveFailed"), screen);
  const rows = section.form?.rows ?? bgpInterfaceRows(config.interfaces);
  const editing = section.editing;
  const names = rows.map((row) => row.name);

  return (
    <SectionCard
      title={t("content.interfaces.title")}
      canEdit={canEdit}
      editing={editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start({ rows: bgpInterfaceRows(config.interfaces) })}
      onCancel={section.cancel}
      onSave={() => {
        const form = section.form;
        if (!form) return;
        void section.save(null, async () => {
          await service.saveInterfaces(config.interfaces, form.rows);
          await onSaved();
        });
      }}
    >
        <div className="space-y-3">
          {rows.length === 0 && !editing && <p className="text-sm text-muted-foreground">{tc("notSet")}</p>}
          {rows.map((row) => (
            <div key={row.name} className="flex items-center gap-3">
              <span className="w-[160px] text-sm font-mono">{row.name}</span>
              <Checkbox
                id={`bgp-interface-${row.name}-mpls`}
                checked={row.mplsForwarding}
                disabled={!editing || section.saving}
                onCheckedChange={(checked) =>
                  section.update({
                    rows: rows.map((other) => (other.name === row.name ? { ...other, mplsForwarding: checked === true } : other)),
                  })
                }
              />
              <Label htmlFor={`bgp-interface-${row.name}-mpls`} className="text-sm cursor-pointer">
                {t("content.interfaces.mplsForwarding")}
              </Label>
              {editing && (
                <Button
                  type="button"
                  aria-label={tc("removeValue", { value: row.name })}
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  disabled={section.saving}
                  onClick={() => section.update({ rows: rows.filter((other) => other.name !== row.name) })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          {editing && (
            <div className="w-[260px] space-y-1">
              <Label htmlFor="bgp-interface-add" className="text-xs">{tc("addInterface")}</Label>
              <InterfaceSelect
                id="bgp-interface-add"
                value=""
                disabled={section.saving}
                filter={(iface) => !names.includes(iface.name)}
                onValueChange={(name) => {
                  if (name) section.update({ rows: [...rows, { name, mplsForwarding: true }] });
                }}
              />
            </div>
          )}
        </div>
    </SectionCard>
  );
}
