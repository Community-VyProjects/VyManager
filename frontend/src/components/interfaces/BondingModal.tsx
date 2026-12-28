"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { bondingService, type BondingCapabilities, type BondingInterface } from "@/lib/api/bonding";
import { showService, type InterfaceName } from "@/lib/api/show";
import {
  NO_BONDING_DRAFTS,
  bondMemberCandidates,
  bondPortNames,
  bondingDefault,
  bondingForm,
  bondingProblem,
  bondingSubCapabilities,
  bondingSupports,
  isOwnProblem,
  withBondingDrafts,
  type BondMembers,
  type BondingDrafts,
  type BondingForm,
  type BondingOwnProblemKey,
  type BondingProblem,
  type BondingRangeField,
} from "@/lib/api/bonding-save-ops";
import type { SubDrafts, SubForm } from "@/lib/api/ethernet-save-ops";
import type { EthernetInterface } from "@/lib/api/types/ethernet";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import {
  AddressField,
  CheckField,
  DhcpFields,
  EapolFields,
  IpFields,
  MirrorFields,
  TextField,
  useEapolPki,
  useEthernetProblemText,
} from "@/components/network/EthernetSubInterfaceFields";

type BondingTab = "basic" | "bond" | "ip" | "dhcp" | "advanced" | "eapol";

interface BondingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  capabilities: BondingCapabilities | null;
  /** The other configured bonds with their members. */
  others: BondMembers[];
  /**
   * The ethernet interfaces as the page loaded them (empty without ethernet
   * read): extra members to pick from, and the address / VRF the member check reads.
   */
  ethernet: Pick<EthernetInterface, "name" | "addresses" | "vrf">[];
  /** The interfaces that are bridge members; the member picker leaves them out. */
  bridgeMembers: string[];
  /** The interface being edited; null to create one. */
  existing: BondingInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props once. */
export function BondingModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  others,
  ethernet,
  bridgeMembers,
  existing,
}: BondingModalProps) {
  const t = useTranslations("bonding");
  const te = useTranslations("ethernet");
  const ti = useTranslations("interfaces");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<BondingInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<BondingForm>(() => bondingForm(original));
  const [drafts, setDrafts] = useState<BondingDrafts>(NO_BONDING_DRAFTS);
  const [tab, setTab] = useState<BondingTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = bondingSubCapabilities(capabilities);
  const hasEapol = bondingSupports(capabilities, "eapol");
  // EAPoL certificate and CA picks, read only where the device has EAPoL.
  const pki = useEapolPki(open && hasEapol);

  // The interface list is readable with bonding read alone; the page's ethernet config needs ethernet read.
  const [shown, setShown] = useState<InterfaceName[]>([]);
  const [shownError, setShownError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!cancelled) setShown(res.interfaces);
      })
      .catch((err) => {
        if (cancelled || isRefused(err)) return;
        setShownError(answeredMessage(err, ti("page.failedToLoadInterfaces")));
      });
    return () => {
      cancelled = true;
    };
  }, [open, ti]);

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  // An interface cannot mirror or redirect to itself, nor delegate a prefix to itself.
  const ownName = lockedName.value.trim();
  const candidates = bondMemberCandidates(
    bondPortNames(shown, ethernet.map((i) => i.name)),
    ownName,
    others,
    bridgeMembers,
  );

  const update = (patch: Partial<BondingForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<BondingDrafts>) => setDrafts((d) => ({ ...d, ...patch }));
  const updateSubDrafts = (patch: Partial<SubDrafts>) => updateDrafts(patch);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const rangeLabel = (field: BondingRangeField): string => {
    switch (field) {
      case "minLinks":
        return t("form.minLinks");
      case "arpMonitorInterval":
        return t("form.arpInterval");
      case "evpnEsDfPref":
        return t("form.esDfPref");
    }
  };

  const problemText = (p: BondingProblem) => {
    if (!isOwnProblem(p)) return sharedProblemText(p);
    if (p.key === "alreadyConfigured") return tc("alreadyConfigured", { name: p.values?.name ?? "" });
    if (p.key === "range" && p.field) {
      return tc("rangeError", { field: rangeLabel(p.field), min: p.values?.min ?? "", max: p.values?.max ?? "" });
    }
    return t(`validation.${p.key as Exclude<BondingOwnProblemKey, "alreadyConfigured" | "range">}`, p.values);
  };

  /** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
  const problemTab = (p: BondingProblem): BondingTab => {
    if (p.key === "capabilitiesMissing") return tab;
    return p.area;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withBondingDrafts(form, drafts);
    const issue = bondingProblem(original, saved, capabilities, { others: others.map((o) => o.name), ethernet });
    if (issue) {
      setTab(problemTab(issue));
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await bondingService.saveInterface(write.kind === "update" ? original : null, saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? te("modal.editFailed") : te("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  /** The device default as the unset item and the placeholder; until capabilities load, the common texts. */
  const defaultText = (leaf: "mtu" | "mode" | "hash_policy" | "lacp_rate") => {
    const value = bondingDefault(capabilities, leaf);
    return value ? tc("defaultPlaceholder", { value }) : undefined;
  };
  const ranges = capabilities?.ranges;
  const values = capabilities?.values;
  const arpTargetsLabel = t("form.arpTargets");
  const loadError = hasEapol ? pki.error : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{original ? t("edit.title", { name: original.name }) : t("create.title")}</DialogTitle>
            <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-2">
            <FormErrorLine message={shownError} />
            <FormErrorLine message={loadError} />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as BondingTab)} className="mt-2">
            <TabsList className={`grid w-full ${hasEapol ? "grid-cols-6" : "grid-cols-5"}`}>
              <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
              <TabsTrigger value="bond">{ti("types.bonding")}</TabsTrigger>
              <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
              <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
              <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
              {hasEapol && <TabsTrigger value="eapol">{te("modal.tabs.eapol")}</TabsTrigger>}
            </TabsList>

            <TabsContent value="basic" className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="bond-name">
                    {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                  </Label>
                  <Input
                    id="bond-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="bond0"
                    disabled={lockedName.disabled || loading}
                    className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bond-description">{tc("description")}</Label>
                  <Input
                    id="bond-description"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={tc("optionalDescription")}
                    disabled={loading}
                  />
                </div>
                <div className="col-span-2">
                  <AddressField
                    idPrefix="bond"
                    form={form}
                    onChange={updateSub}
                    caps={sub}
                    disabled={loading}
                    drafts={drafts}
                    onDraftsChange={updateSubDrafts}
                  />
                </div>
                <TextField
                  id="bond-mtu"
                  label="MTU"
                  value={form.mtu}
                  onChange={(mtu) => update({ mtu })}
                  range={ranges?.mtu}
                  placeholder={defaultText("mtu")}
                  disabled={loading}
                />
                <div className="space-y-2">
                  <Label htmlFor="bond-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="bond-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                </div>
                <TextField
                  id="bond-mac"
                  label={te("fields.macAddress")}
                  value={form.mac}
                  onChange={(mac) => update({ mac })}
                  placeholder="00:11:22:33:44:55"
                  disabled={loading}
                  mono
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <CheckField
                  id="bond-disable"
                  label={te("fields.disable")}
                  checked={form.disable}
                  onChange={(disable) => update({ disable })}
                  disabled={loading}
                />
                <CheckField
                  id="bond-disable-link-detect"
                  label={te("fields.disableLinkDetect")}
                  checked={form.disable_link_detect}
                  onChange={(disable_link_detect) => update({ disable_link_detect })}
                  disabled={loading}
                />
              </div>
            </TabsContent>

            <TabsContent value="bond" className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="bond-mode">{ti("table.mode")}</Label>
                  <NamedListSelect
                    id="bond-mode"
                    value={form.mode}
                    names={values?.mode || []}
                    noneLabel={defaultText("mode") ?? tc("default")}
                    onValueChange={(mode) => update({ mode })}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bond-hash-policy">{ti("table.hashPolicy")}</Label>
                  <NamedListSelect
                    id="bond-hash-policy"
                    value={form.hash_policy}
                    names={values?.hash_policy || []}
                    noneLabel={defaultText("hash_policy") ?? tc("default")}
                    onValueChange={(hash_policy) => update({ hash_policy })}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bond-lacp-rate">{t("form.lacpRate")}</Label>
                  <NamedListSelect
                    id="bond-lacp-rate"
                    value={form.lacp_rate}
                    names={values?.lacp_rate || []}
                    noneLabel={defaultText("lacp_rate") ?? tc("default")}
                    onValueChange={(lacp_rate) => update({ lacp_rate })}
                    disabled={loading}
                  />
                </div>
                <TextField
                  id="bond-min-links"
                  label={t("form.minLinks")}
                  value={form.min_links}
                  onChange={(min_links) => update({ min_links })}
                  range={ranges?.min_links}
                  disabled={loading}
                />
                <TextField
                  id="bond-mii-mon-interval"
                  label={t("form.miiMonInterval")}
                  value={form.mii_mon_interval}
                  onChange={(mii_mon_interval) => update({ mii_mon_interval })}
                  range={ranges?.mii_mon_interval}
                  placeholder={
                    ranges
                      ? t("form.miiMonIntervalPlaceholder", {
                          off: ranges.mii_mon_interval_disabled.max,
                          min: ranges.mii_mon_interval.min,
                          max: ranges.mii_mon_interval.max,
                        })
                      : undefined
                  }
                  disabled={loading}
                />
                <TextField
                  id="bond-system-mac"
                  label={t("form.systemMac")}
                  value={form.system_mac}
                  onChange={(system_mac) => update({ system_mac })}
                  placeholder="00:11:22:33:44:55"
                  disabled={loading}
                  mono
                />
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="bond-members">{ti("table.members")}</Label>
                  <InterfaceMultiSelect
                    id="bond-members"
                    values={form.members}
                    onChange={(members) => update({ members })}
                    interfaces={candidates.map((name) => ({ name, type: "ethernet", description: null }))}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bond-primary">{t("form.primary")}</Label>
                  <NamedListSelect
                    id="bond-primary"
                    value={form.primary}
                    names={form.members}
                    onValueChange={(primary) => update({ primary })}
                    disabled={loading}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="ip" className="mt-4">
              <IpFields
                idPrefix="bond"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateSubDrafts}
              />
            </TabsContent>

            <TabsContent value="dhcp" className="mt-4">
              <DhcpFields
                idPrefix="bond"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateSubDrafts}
                storedPd={bondingForm(original).dhcpv6_options.pd}
                ownName={ownName}
              />
            </TabsContent>

            <TabsContent value="advanced" className="mt-4 space-y-6">
              <MirrorFields idPrefix="bond" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />

              <div role="group" aria-labelledby="bond-arp-monitor-title" className="space-y-3">
                <h4 id="bond-arp-monitor-title" className="text-sm font-medium text-foreground">
                  {t("form.arpMonitor")}
                </h4>
                <TextField
                  id="bond-arp-interval"
                  label={t("form.arpInterval")}
                  value={form.arp_monitor.interval}
                  onChange={(interval) => update({ arp_monitor: { ...form.arp_monitor, interval } })}
                  range={ranges?.arp_monitor_interval}
                  disabled={loading}
                />
                <MultiValueInput
                  id="bond-arp-targets"
                  label={arpTargetsLabel}
                  values={form.arp_monitor.targets}
                  onChange={(targets) => update({ arp_monitor: { ...form.arp_monitor, targets } })}
                  draft={drafts.arpTargets}
                  onDraftChange={(arpTargets) => updateDrafts({ arpTargets })}
                  placeholder="192.0.2.1"
                  addLabel={tc("addValue", { label: arpTargetsLabel })}
                  removeLabel={(value) => tc("removeValue", { value })}
                  disabled={loading}
                />
              </div>

              <div role="group" aria-labelledby="bond-evpn-title" className="space-y-3">
                <h4 id="bond-evpn-title" className="text-sm font-medium text-foreground">
                  {t("form.evpn")}
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <TextField
                    id="bond-evpn-es-id"
                    label={t("form.esId")}
                    value={form.evpn.es_id}
                    onChange={(es_id) => update({ evpn: { ...form.evpn, es_id } })}
                    placeholder={
                      ranges
                        ? tc("rangePlaceholder", { min: ranges.evpn_es_id.min, max: ranges.evpn_es_id.max })
                        : undefined
                    }
                    disabled={loading}
                    mono
                  />
                  <TextField
                    id="bond-evpn-es-df-pref"
                    label={t("form.esDfPref")}
                    value={form.evpn.es_df_pref}
                    onChange={(es_df_pref) => update({ evpn: { ...form.evpn, es_df_pref } })}
                    range={ranges?.evpn_es_df_pref}
                    disabled={loading}
                  />
                  <TextField
                    id="bond-evpn-es-sys-mac"
                    label={t("form.esSysMac")}
                    value={form.evpn.es_sys_mac}
                    onChange={(es_sys_mac) => update({ evpn: { ...form.evpn, es_sys_mac } })}
                    placeholder="00:11:22:33:44:55"
                    disabled={loading}
                    mono
                  />
                </div>
                <CheckField
                  id="bond-evpn-uplink"
                  label={te("modal.enableEvpnUplink")}
                  checked={form.evpn.uplink}
                  onChange={(uplink) => update({ evpn: { ...form.evpn, uplink } })}
                  disabled={loading}
                />
              </div>
            </TabsContent>

            {hasEapol && (
              <TabsContent value="eapol" className="mt-4">
                <EapolFields
                  idPrefix="bond"
                  eapol={form.eapol}
                  onChange={(eapol) => update({ eapol })}
                  pki={pki}
                  disabled={loading}
                />
              </TabsContent>
            )}
          </Tabs>

          <div className="mt-4 empty:hidden">
            <FormErrorLine message={error} />
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                ti("create.bonding")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
