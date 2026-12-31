"use client";

import { useState, type FormEvent } from "react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  wirelessAsVlanParent,
  wirelessService,
  type WirelessCapabilities,
  type WirelessInterface,
} from "@/lib/api/wireless";
import {
  AP_FLAGS,
  NO_WIRELESS_DRAFTS,
  isOwnProblem,
  wirelessDefault,
  wirelessForm,
  wirelessProblem,
  wirelessProblemTab,
  wirelessSubCapabilities,
  wirelessSupports,
  wirelessTakesNoVlans,
  wirelessValues,
  wirelessWithDrafts,
  type WirelessDrafts,
  type WirelessForm,
  type WirelessPeer,
  type WirelessProblem,
  type WirelessRangeField,
  type WirelessSection,
  type WirelessTab,
} from "@/lib/api/wireless-save-ops";
import type { SubDrafts, SubForm } from "@/lib/api/ethernet-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import { isSecretMaskProblem } from "@/lib/save-ops";
import {
  AddressField,
  CheckField,
  DhcpFields,
  IpFields,
  MirrorFields,
  TextField,
  useEthernetProblemText,
  useProblemLists,
} from "@/components/network/EthernetSubInterfaceFields";
import { SelectField } from "@/components/network/ValueFieldControls";
import { InterfaceVlanDialogs, InterfaceVlanList, useInterfaceVlans } from "./InterfaceVlans";
import { WirelessSecurityFields } from "./WirelessSecurityFields";
import { WirelessCapabilityFields } from "./WirelessCapabilityFields";

const EXAMPLE_MAC = "00:11:22:33:44:55";

const AP_FLAG_LABELS = {
  disable_broadcast_ssid: "disableBroadcastSsid",
  expunge_failing_stations: "expungeFailingStations",
  isolate_stations: "isolateStations",
  per_client_thread: "perClientThread",
  stationary_ap: "stationaryAp",
  enable_bf_protection: "enableBfProtection",
} as const;

interface WirelessModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  /** A VLAN of the interface was saved or deleted: the page reloads the config and this dialog stays open. */
  onVlanChange: () => void;
  capabilities: WirelessCapabilities | null;
  /** The other configured wireless interfaces. */
  others: WirelessPeer[];
  /** The interface being edited as the page last loaded it; null to create one. */
  existing: WirelessInterface | null;
}

/**
 * The page passes a `key` that changes per open, so the form is seeded from
 * props once. Only the VLAN list follows `existing` afterwards: a VLAN commit
 * reloads the page config without touching the unsaved interface form.
 */
export function WirelessModal({
  open,
  onOpenChange,
  onSuccess,
  onVlanChange,
  capabilities,
  others,
  existing,
}: WirelessModalProps) {
  const t = useTranslations("wireless");
  const te = useTranslations("ethernet");
  const ti = useTranslations("interfaces");
  const tp = useTranslations("pppoe");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();
  const list = useProblemLists();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<WirelessInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<WirelessForm>(() => wirelessForm(original));
  const [drafts, setDrafts] = useState<WirelessDrafts>(NO_WIRELESS_DRAFTS);
  const [tab, setTab] = useState<WirelessTab | "vlans">("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = wirelessSubCapabilities(capabilities);
  // The VLANs as the page last loaded them.
  const live = original ? (existing ?? original) : null;
  // What the save checks against: the leaves as loaded at open, over the VLANs of now.
  const base = original && live ? { ...original, vif: live.vif, vif_s: live.vif_s } : null;
  const vlans = useInterfaceVlans({
    live,
    asParent: wirelessAsVlanParent,
    service: wirelessService,
    capabilities: sub,
    onChange: onVlanChange,
  });

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  // An interface cannot mirror or redirect to itself, nor delegate a prefix to itself.
  const ownName = lockedName.value.trim();

  const update = (patch: Partial<WirelessForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<WirelessDrafts>) => setDrafts((d) => ({ ...d, ...patch }));
  const updateSubDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const rangeLabel = (field: WirelessRangeField): string => {
    switch (field) {
      case "channel":
        return ti("table.channel");
      case "maxStations":
        return t("ap.maxStations");
      case "reduceTransmitPower":
        return t("ap.reduceTransmitPower");
      default:
        return t(`capabilities.${field}`);
    }
  };
  const sectionTitle = (section: WirelessSection) => t(`capabilities.${section}Title`);

  const problemText = (p: WirelessProblem) => {
    if (!isOwnProblem(p)) return sharedProblemText(p);
    // The username texts are the ones the PPPoE dialog shows.
    if (p.source === "authentication") return tp(`modal.errors.${p.problem}`, p.params);
    if (p.problem === "range") {
      const line = tc("rangeError", { field: rangeLabel(p.field), ...p.params });
      // A field two sections have is named with its section.
      return p.section ? tc("rowError", { name: sectionTitle(p.section), error: line }) : line;
    }
    if (p.problem === "stbcRxInvalid") {
      return tc("rowError", { name: sectionTitle(p.section), error: t("validation.stbcRxInvalid", { digits: list(p.lists).digits }) });
    }
    if (p.problem === "nameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(p.problem)) {
      const server = p.params.server;
      return server
        ? tc("rowError", { name: server, error: tc(p.problem, { field: t("security.sharedSecret") }) })
        : tc(p.problem, { field: te("modal.passphrase") });
    }
    if (p.problem === "alreadyConfigured") return tc("alreadyConfigured", p.params);
    return t(`validation.${p.problem}`, p.params);
  };

  /** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
  const problemTab = (p: WirelessProblem) => (p.problem === "capabilitiesMissing" ? tab : wirelessProblemTab(p));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = wirelessWithDrafts(form, drafts);
    const issue = wirelessProblem(base, saved, capabilities, others);
    if (issue) {
      setTab(problemTab(issue));
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await wirelessService.saveInterface(write.kind === "update" ? original : null, saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? te("modal.editFailed") : te("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  /** The device default as a placeholder; none until capabilities load. */
  const defaultText = (value: string) => (value ? tc("defaultPlaceholder", { value }) : undefined);
  /** The empty item of a Select whose leaf has a device default. */
  const defaultLabel = (value: string) => defaultText(value) ?? tc("default");
  const types = wirelessValues(capabilities, "type");
  /** The RADIUS servers whose key the device holds. */
  const storedServers = original
    ? original.security.wpa.radius.servers.filter((r) => r.key).map((r) => r.server)
    : [];

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
          <form noValidate onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>
                {original ? t("edit.title", { name: original.name }) : ti("create.wirelessInterface")}
              </DialogTitle>
              <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
            </DialogHeader>

            <Tabs value={tab} onValueChange={(v) => setTab(v as WirelessTab | "vlans")} className="mt-4">
              <TabsList className={`grid w-full ${isEdit ? "grid-cols-9" : "grid-cols-8"}`}>
                <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
                <TabsTrigger value="ap">{t("tabs.accessPoint")}</TabsTrigger>
                <TabsTrigger value="security">{ti("table.security")}</TabsTrigger>
                <TabsTrigger value="capabilities">{t("tabs.capabilities")}</TabsTrigger>
                <TabsTrigger value="addresses">{ti("table.addresses")}</TabsTrigger>
                <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
                <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
                <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
                {isEdit && <TabsTrigger value="vlans">{tc("shown.vlans")}</TabsTrigger>}
              </TabsList>

              <TabsContent value="basic" className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="wireless-name">
                      {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                    </Label>
                    <Input
                      id="wireless-name"
                      value={lockedName.value}
                      onChange={(e) => update({ name: e.target.value })}
                      placeholder="wlan0"
                      disabled={lockedName.disabled || loading}
                      className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                    />
                  </div>
                  {isEdit ? (
                    <SelectField
                      id="wireless-type"
                      label={t("basic.wirelessType")}
                      value={form.wireless_type}
                      names={types}
                      onChange={(wireless_type) => update({ wireless_type })}
                      noneLabel={defaultLabel(wirelessDefault(capabilities, "type"))}
                      disabled={loading}
                    />
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="wireless-type">
                        {t("basic.wirelessType")} <span className="text-destructive">*</span>
                      </Label>
                      {/* A create has no bare node to set, so the type has no unset item here. */}
                      <Select
                        value={form.wireless_type}
                        onValueChange={(wireless_type) => update({ wireless_type })}
                        disabled={loading}
                      >
                        <SelectTrigger id="wireless-type">
                          <SelectValue placeholder={t("basic.selectType")} />
                        </SelectTrigger>
                        <SelectContent>
                          {types.map((type) => (
                            <SelectItem key={type} value={type} className="font-mono">
                              {type}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <TextField
                    id="wireless-ssid"
                    label="SSID"
                    value={form.ssid}
                    onChange={(ssid) => update({ ssid })}
                    disabled={loading}
                  />
                  <SelectField
                    id="wireless-mode"
                    label={t("basic.radioMode")}
                    value={form.mode}
                    names={wirelessValues(capabilities, "mode")}
                    onChange={(mode) => update({ mode })}
                    noneLabel={defaultLabel(wirelessDefault(capabilities, "mode"))}
                    disabled={loading}
                  />
                  <TextField
                    id="wireless-channel"
                    label={ti("table.channel")}
                    value={form.channel}
                    onChange={(channel) => update({ channel })}
                    range={capabilities?.ranges.channel}
                    placeholder={defaultText(wirelessDefault(capabilities, "channel"))}
                    disabled={loading}
                  />
                  <TextField
                    id="wireless-physical-device"
                    label={t("basic.physicalDevice")}
                    value={form.physical_device}
                    onChange={(physical_device) => update({ physical_device })}
                    placeholder={defaultText(wirelessDefault(capabilities, "physical_device"))}
                    disabled={loading}
                    mono
                  />
                  <TextField
                    id="wireless-hw-id"
                    label={te("modal.hwId")}
                    value={form.hw_id}
                    onChange={(hw_id) => update({ hw_id })}
                    placeholder={EXAMPLE_MAC}
                    disabled={loading}
                    mono
                  />
                  <TextField
                    id="wireless-mac"
                    label={te("fields.macAddress")}
                    value={form.mac}
                    onChange={(mac) => update({ mac })}
                    placeholder={EXAMPLE_MAC}
                    disabled={loading}
                    mono
                  />
                  {wirelessSupports(capabilities, "bssid") && (
                    <TextField
                      id="wireless-bssid"
                      label="BSSID"
                      value={form.bssid}
                      onChange={(bssid) => update({ bssid })}
                      placeholder={EXAMPLE_MAC}
                      disabled={loading}
                      mono
                    />
                  )}
                  {wirelessSupports(capabilities, "country_code") && (
                    <SelectField
                      id="wireless-country-code"
                      label={t("basic.countryCode")}
                      value={form.country_code}
                      names={wirelessValues(capabilities, "country_code")}
                      onChange={(country_code) => update({ country_code })}
                      noneLabel={tc("none")}
                      disabled={loading}
                    />
                  )}
                  <div className="col-span-2 space-y-2">
                    <Label htmlFor="wireless-description">{tc("description")}</Label>
                    <Input
                      id="wireless-description"
                      value={form.description}
                      onChange={(e) => update({ description: e.target.value })}
                      placeholder={tc("optionalDescription")}
                      disabled={loading}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <CheckField
                    id="wireless-disable"
                    label={te("fields.disable")}
                    checked={form.disable}
                    onChange={(disable) => update({ disable })}
                    disabled={loading}
                  />
                  <CheckField
                    id="wireless-disable-link-detect"
                    label={te("fields.disableLinkDetect")}
                    checked={form.disable_link_detect}
                    onChange={(disable_link_detect) => update({ disable_link_detect })}
                    disabled={loading}
                  />
                </div>
              </TabsContent>

              <TabsContent value="ap" className="mt-4 space-y-4">
                <div className="grid grid-cols-3 gap-4">
                  <TextField
                    id="wireless-max-stations"
                    label={t("ap.maxStations")}
                    value={form.max_stations}
                    onChange={(max_stations) => update({ max_stations })}
                    range={capabilities?.ranges.max_stations}
                    disabled={loading}
                  />
                  <TextField
                    id="wireless-reduce-transmit-power"
                    label={t("ap.reduceTransmitPower")}
                    value={form.reduce_transmit_power}
                    onChange={(reduce_transmit_power) => update({ reduce_transmit_power })}
                    range={capabilities?.ranges.reduce_transmit_power}
                    disabled={loading}
                  />
                  <SelectField
                    id="wireless-mgmt-frame-protection"
                    label={t("ap.mgmtFrameProtection")}
                    value={form.mgmt_frame_protection}
                    names={wirelessValues(capabilities, "mgmt_frame_protection")}
                    onChange={(mgmt_frame_protection) => update({ mgmt_frame_protection })}
                    noneLabel={defaultLabel(wirelessDefault(capabilities, "mgmt_frame_protection"))}
                    disabled={loading}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {AP_FLAGS.map((k) => (
                    <CheckField
                      key={k}
                      id={`wireless-${k}`}
                      label={t(`ap.${AP_FLAG_LABELS[k]}`)}
                      checked={form[k]}
                      onChange={(v) => update({ [k]: v })}
                      disabled={loading}
                    />
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="security" className="mt-4">
                <WirelessSecurityFields
                  form={form}
                  onChange={update}
                  capabilities={capabilities}
                  storedServers={storedServers}
                  storedWepKeys={original?.security.wep.keys.length ?? 0}
                  drafts={drafts}
                  onDraftsChange={updateDrafts}
                  defaultLabel={defaultLabel}
                  disabled={loading}
                />
              </TabsContent>

              <TabsContent value="capabilities" className="mt-4">
                <WirelessCapabilityFields
                  value={form.capabilities}
                  onChange={(capabilities) => update({ capabilities })}
                  capabilities={capabilities}
                  disabled={loading}
                />
              </TabsContent>

              <TabsContent value="addresses" className="mt-4 space-y-4">
                <AddressField
                  idPrefix="wireless"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateSubDrafts}
                />
                <div className="space-y-2">
                  <Label htmlFor="wireless-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="wireless-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                </div>
              </TabsContent>

              <TabsContent value="ip" className="mt-4">
                <IpFields
                  idPrefix="wireless"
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
                  idPrefix="wireless"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateSubDrafts}
                  storedPd={wirelessForm(original).dhcpv6_options.pd}
                  ownName={ownName}
                  pdLengthPlaceholder={defaultText(wirelessDefault(capabilities, "dhcpv6_pd_length"))}
                />
              </TabsContent>

              <TabsContent value="advanced" className="mt-4">
                <MirrorFields idPrefix="wireless" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />
              </TabsContent>

              {isEdit && (
                <TabsContent value="vlans" className="mt-4 space-y-3">
                  <InterfaceVlanList
                  vlans={vlans}
                  disabled={loading}
                  addDisabled={Boolean(live && wirelessTakesNoVlans(live, capabilities))}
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
                  te("modal.createInterface")
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <InterfaceVlanDialogs vlans={vlans} />
    </>
  );
}
