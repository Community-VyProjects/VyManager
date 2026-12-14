"use client";

import { useEffect, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { ethernetService } from "@/lib/api/ethernet";
import { showService } from "@/lib/api/show";
import { pkiService, type PKIConfigResponse } from "@/lib/api/pki";
import type { EthernetCapabilities, EthernetInterface } from "@/lib/api/types/ethernet";
import {
  COALESCE_FLAGS,
  COALESCE_VALUES,
  MASKED_SECRET,
  NO_DRAFTS,
  OFFLOAD_FLAGS,
  coalesceRangeKey,
  ethernetForm,
  ethernetProblem,
  ethernetSubCapabilities,
  ethernetSupports,
  withDrafts,
  type EthernetForm,
  type OffloadFlag,
  type ProblemArea,
  type SubDrafts,
  type SubForm,
} from "@/lib/api/ethernet-save-ops";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import {
  AddressField,
  CheckField,
  DhcpFields,
  IpFields,
  MirrorFields,
  TextField,
  useEthernetProblemText,
} from "./EthernetSubInterfaceFields";

interface ComprehensiveEthernetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: EthernetCapabilities | null;
  /** The interface being edited; null to configure a new port. */
  existing: EthernetInterface | null;
  /** Names of the ethernet interfaces already configured; the create picker leaves them out. */
  configuredNames: string[];
}

/** Ports with no configuration yet (create only). */
interface Available {
  loading: boolean;
  names: string[];
}

/** Offload flags only some versions have. */
const OFFLOAD_FEATURE: Partial<Record<OffloadFlag, "offload_rx">> = { rx: "offload_rx" };

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function ComprehensiveEthernetModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existing,
  configuredNames,
}: ComprehensiveEthernetModalProps) {
  const t = useTranslations("ethernet");
  const tc = useTranslations("common");
  const tPki = useTranslations("pki");
  const problemText = useEthernetProblemText();
  const isEdit = !!existing;
  const original = existing ?? null;
  const sub = ethernetSubCapabilities(capabilities);

  const [form, setForm] = useState<EthernetForm>(() => ethernetForm(original));
  const [drafts, setDrafts] = useState<SubDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<ProblemArea>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<Available>({ loading: !isEdit, names: [] });
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [pki, setPki] = useState<PKIConfigResponse | null>(null);
  const [pkiError, setPkiError] = useState<string | null>(null);

  // A stable dependency for the effect below (the page passes a new array each render).
  const configuredKey = configuredNames.join("\n");

  // Ports that have no configuration yet; a failed read is shown, not taken as "none free".
  // The show route leaves out only ports with an address, so configured ports are dropped
  // here too: a create diffs against the empty form and would ignore their stored leaves.
  useEffect(() => {
    if (!open || isEdit) return;
    let cancelled = false;
    const configured = new Set(configuredKey.split("\n"));
    showService
      .getAvailableEthernetInterfaces()
      .then((res) => {
        if (cancelled) return;
        const names = res.interfaces.filter((name) => !configured.has(name));
        setAvailable({ loading: false, names });
        setAvailableError(null);
        // A pick made before the configured names arrived may be a configured port.
        setForm((f) => (names.includes(f.name) ? f : { ...f, name: names[0] ?? "" }));
      })
      .catch((err) => {
        if (cancelled) return;
        setAvailable({ loading: false, names: [] });
        setForm((f) => ({ ...f, name: "" }));
        setAvailableError(answeredMessage(err, t("modal.availableLoadFailed")));
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, configuredKey, t]);

  // EAPoL certificate and CA picks; a refused read (403) leaves them empty without an error.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    pkiService
      .getConfig()
      .then((config) => {
        if (!cancelled) setPki(config);
      })
      .catch((err) => {
        if (cancelled || (err as { status?: number })?.status === 403) return;
        setPkiError(answeredMessage(err, tPki("page.failedToLoad")));
      });
    return () => {
      cancelled = true;
    };
  }, [open, tPki]);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  const ownName = lockedName.value.trim();
  const update = (patch: Partial<EthernetForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved = withDrafts(form, drafts);
    const issue = ethernetProblem(original, saved, capabilities);
    if (issue) {
      setTab(issue.area);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      await ethernetService.saveInterface(write.kind === "update" ? original : null, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.editFailed" : "modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const ranges = capabilities?.ranges;
  const values = capabilities?.values;
  const certNames = (pki?.certificates ?? []).filter((c) => !c.password_protected).map((c) => c.name);
  // A loaded CA the PKI list lacks stays listed, so the edit does not drop it.
  const caNames = [...new Set([...(pki?.ca ?? []).map((c) => c.name), ...form.eapol.ca_certificate])];
  const coalescing = ethernetSupports(capabilities, "interrupt_coalescing");
  const ic = form.interrupt_coalescing;
  const loadError = [availableError, pkiError].filter(Boolean).join("\n") || null;
  const noFreePorts = !isEdit && !available.loading && !availableError && available.names.length === 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("modal.editTitle", { name: existing.name }) : t("modal.createTitle")}</DialogTitle>
          <DialogDescription>{isEdit ? t("modal.editDescription") : t("modal.createDescription")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={loadError} />
        <FormErrorLine message={error} />

        <Tabs value={tab} onValueChange={(v) => setTab(v as ProblemArea)}>
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="basic">{t("modal.tabs.basic")}</TabsTrigger>
            <TabsTrigger value="ip">{t("modal.tabs.ip")}</TabsTrigger>
            <TabsTrigger value="dhcp">{t("modal.tabs.dhcp")}</TabsTrigger>
            <TabsTrigger value="advanced">{t("modal.tabs.advanced")}</TabsTrigger>
            <TabsTrigger value="eapol">{t("modal.tabs.eapol")}</TabsTrigger>
          </TabsList>

          <TabsContent value="basic" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="eth-name">
                {t("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
              </Label>
              {isEdit ? (
                <Input id="eth-name" value={lockedName.value} disabled className="bg-muted font-mono" />
              ) : available.loading ? (
                <div className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("modal.loadingInterfaces")}
                </div>
              ) : noFreePorts ? (
                <p className="text-sm text-muted-foreground">{t("modal.allConfigured")}</p>
              ) : (
                <InterfaceSelect
                  id="eth-name"
                  value={form.name}
                  onValueChange={(name) => update({ name })}
                  interfaces={available.names.map((name) => ({ name, type: "ethernet", description: null }))}
                  placeholder={t("modal.selectInterface")}
                  disabled={loading}
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label htmlFor="eth-description">{tc("description")}</Label>
                <Input
                  id="eth-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  disabled={loading}
                />
              </div>
              <div className="col-span-2">
                <AddressField
                  idPrefix="eth"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateDrafts}
                />
              </div>
              <TextField
                id="eth-mtu"
                label="MTU"
                value={form.mtu}
                onChange={(mtu) => update({ mtu })}
                range={ranges?.mtu}
                disabled={loading}
              />
              <div className="space-y-2">
                <Label htmlFor="eth-vrf">{tc("vrf")}</Label>
                <VrfSelect id="eth-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="eth-speed">{t("modal.speed")}</Label>
                <NamedListSelect
                  id="eth-speed"
                  value={form.speed}
                  names={values?.speed ?? []}
                  onValueChange={(speed) => update({ speed })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="eth-duplex">{t("modal.duplex")}</Label>
                <NamedListSelect
                  id="eth-duplex"
                  value={form.duplex}
                  names={values?.duplex ?? []}
                  onValueChange={(duplex) => update({ duplex })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <TextField
                id="eth-mac"
                label={t("fields.macAddress")}
                value={form.mac}
                onChange={(mac) => update({ mac })}
                placeholder="00:11:22:33:44:55"
                disabled={loading}
                mono
              />
              <TextField
                id="eth-hw-id"
                label={t("modal.hwId")}
                value={form.hw_id}
                onChange={(hw_id) => update({ hw_id })}
                placeholder="00:11:22:33:44:55"
                disabled={loading}
                mono
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <CheckField
                id="eth-disable"
                label={t("fields.disable")}
                checked={form.disable}
                onChange={(disable) => update({ disable })}
                disabled={loading}
              />
              <CheckField
                id="eth-disable-link-detect"
                label={t("fields.disableLinkDetect")}
                checked={form.disable_link_detect}
                onChange={(disable_link_detect) => update({ disable_link_detect })}
                disabled={loading}
              />
              <CheckField
                id="eth-disable-flow-control"
                label={t("modal.disableFlowControl")}
                checked={form.disable_flow_control}
                onChange={(disable_flow_control) => update({ disable_flow_control })}
                disabled={loading}
              />
            </div>
          </TabsContent>

          <TabsContent value="ip" className="mt-4">
            <IpFields
              idPrefix="eth"
              form={form}
              onChange={updateSub}
              caps={sub}
              disabled={loading}
              drafts={drafts}
              onDraftsChange={updateDrafts}
            />
          </TabsContent>

          <TabsContent value="dhcp" className="mt-4">
            <DhcpFields
              idPrefix="eth"
              form={form}
              onChange={updateSub}
              caps={sub}
              disabled={loading}
              drafts={drafts}
              onDraftsChange={updateDrafts}
              storedPd={ethernetForm(original).dhcpv6_options.pd}
              ownName={ownName}
            />
          </TabsContent>

          <TabsContent value="advanced" className="mt-4 space-y-6">
            <MirrorFields idPrefix="eth" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />

            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground">{t("modal.offloadSettings")}</h4>
              <div className="grid grid-cols-2 gap-2">
                {OFFLOAD_FLAGS.filter((k) => {
                  const feature = OFFLOAD_FEATURE[k];
                  return !feature || ethernetSupports(capabilities, feature);
                }).map((k) => (
                  <CheckField
                    key={k}
                    id={`eth-offload-${k}`}
                    label={t(`modal.offload.${k}`)}
                    checked={form.offload[k]}
                    onChange={(v) => update({ offload: { ...form.offload, [k]: v } })}
                    disabled={loading}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground">{t("modal.ringBuffer")}</h4>
              <div className="grid grid-cols-2 gap-4">
                <TextField
                  id="eth-ring-rx"
                  label={t("modal.rxBuffer")}
                  value={form.ring_buffer.rx}
                  onChange={(rx) => update({ ring_buffer: { ...form.ring_buffer, rx } })}
                  range={ranges?.ring_buffer}
                  disabled={loading}
                />
                <TextField
                  id="eth-ring-tx"
                  label={t("modal.txBuffer")}
                  value={form.ring_buffer.tx}
                  onChange={(tx) => update({ ring_buffer: { ...form.ring_buffer, tx } })}
                  range={ranges?.ring_buffer}
                  disabled={loading}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ethernetSupports(capabilities, "switchdev") && (
                <CheckField
                  id="eth-switchdev"
                  label={t("modal.enableSwitchdev")}
                  checked={form.switchdev}
                  onChange={(switchdev) => update({ switchdev })}
                  disabled={loading}
                />
              )}
              <CheckField
                id="eth-evpn-uplink"
                label={t("modal.enableEvpnUplink")}
                checked={form.evpn_uplink}
                onChange={(evpn_uplink) => update({ evpn_uplink })}
                disabled={loading}
              />
            </div>

            {coalescing && (
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.interruptCoalescing")}</h4>
                <div className="grid grid-cols-2 gap-2">
                  {COALESCE_FLAGS.map((k) => (
                    <CheckField
                      key={k}
                      id={`eth-ic-${k}`}
                      label={t(`modal.coalesce.${k}`)}
                      checked={ic[k]}
                      onChange={(v) => update({ interrupt_coalescing: { ...ic, [k]: v } })}
                      disabled={loading}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-4">
                  {COALESCE_VALUES.map((k) => (
                    <TextField
                      key={k}
                      id={`eth-ic-${k}`}
                      label={t(`modal.coalesce.${k}`)}
                      value={ic[k]}
                      onChange={(v) => update({ interrupt_coalescing: { ...ic, [k]: v } })}
                      range={ranges?.[coalesceRangeKey(k)]}
                      disabled={loading}
                    />
                  ))}
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="eapol" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="eth-eapol-certificate">{t("modal.eapolCertificate")}</Label>
              <NamedListSelect
                id="eth-eapol-certificate"
                value={form.eapol.certificate}
                names={certNames}
                onValueChange={(certificate) => update({ eapol: { ...form.eapol, certificate } })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <p id="eth-eapol-ca-label" className="text-sm font-medium">
                {t("modal.eapolCaCertificates")}
              </p>
              {caNames.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("modal.noCas")}</p>
              ) : (
                <div role="group" aria-labelledby="eth-eapol-ca-label" className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {caNames.map((name) => (
                    <label key={name} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={form.eapol.ca_certificate.includes(name)}
                        onCheckedChange={(v) =>
                          update({
                            eapol: {
                              ...form.eapol,
                              ca_certificate: v
                                ? [...form.eapol.ca_certificate, name]
                                : form.eapol.ca_certificate.filter((x) => x !== name),
                            },
                          })
                        }
                        disabled={loading}
                      />
                      <span className="font-mono">{name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="eth-eapol-passphrase">{t("modal.passphrase")}</Label>
              <Input
                id="eth-eapol-passphrase"
                type="password"
                autoComplete="new-password"
                value={form.eapol.passphrase}
                onChange={(e) => update({ eapol: { ...form.eapol, passphrase: e.target.value } })}
                onFocus={(e) => {
                  if (e.target.value === MASKED_SECRET) e.target.select();
                }}
                disabled={loading}
              />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading || (!isEdit && !form.name)}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : tc("creating")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("modal.createInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
