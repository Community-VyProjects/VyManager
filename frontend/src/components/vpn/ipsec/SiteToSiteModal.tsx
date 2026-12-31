"use client";

import { useState } from "react";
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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Network, Plus, Trash2 } from "lucide-react";
import { ipsecService, SiteToSitePeer, IPSecCapabilities } from "@/lib/api/ipsec";
import {
  emptyTunnelRow,
  IPSEC_RSA,
  IPSEC_X509,
  nextFreeNumber,
  s2sPeerDraft,
  s2sPeerProblem,
  type S2SPeerContext,
  type S2SPeerDraft,
  type S2STunnelRow,
} from "@/lib/api/ipsec-save-ops";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { CaCheckboxList } from "@/components/pki/CaCheckboxList";
import { OptionalText } from "@/components/ui/optional-text";

const PICKS = ["pki"] as const;

interface SiteToSiteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  ikeGroups: string[];
  espGroups: string[];
  /** The PPK ids the authentication PPKs define. */
  ppkIds: string[];
  existingPeer: SiteToSitePeer | null;
  /** Peer names and the IKE / ESP group leaves the save check reads. */
  context: S2SPeerContext;
}

/** A tunnel row with the text typed in its prefix add boxes. */
type TunnelForm = S2STunnelRow & { localDraft: string; remoteDraft: string };

/** A VTI binds `vti` interfaces only. */
const VTI_PREFIX = "vti";

/** Mounted with a fresh key on every open, so the fields start from the peer on screen. */
export function SiteToSiteModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  ikeGroups,
  espGroups,
  ppkIds,
  existingPeer,
  context,
}: SiteToSiteModalProps) {
  const t = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isEdit = !!existingPeer;
  const s2s = capabilities.features.site_to_site;
  // Required leaves load as stored; the optional passphrases load as the mask (unchanged keeps them).
  const [draft, setDraft] = useState<S2SPeerDraft>(() => s2sPeerDraft(existingPeer));
  const [tunnels, setTunnels] = useState<TunnelForm[]>(() =>
    s2sPeerDraft(existingPeer).tunnels.map((row) => ({ ...row, localDraft: "", remoteDraft: "" })));
  const [remoteDraft, setRemoteDraft] = useState("");
  const [virtualDraft, setVirtualDraft] = useState("");
  const [tsLocalDraft, setTsLocalDraft] = useState("");
  const [tsRemoteDraft, setTsRemoteDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open);

  const update = (patch: Partial<S2SPeerDraft>) => setDraft((current) => ({ ...current, ...patch }));
  // Rows are keyed by their number: it is assigned when the row is added and not editable.
  const updateTunnel = (number: string, patch: Partial<TunnelForm>) =>
    setTunnels((rows) => rows.map((row) => (row.number === number ? { ...row, ...patch } : row)));
  const addTunnel = () => {
    const number = nextFreeNumber(tunnels.map((row) => row.number),
      (existingPeer?.tunnels ?? []).map((tunnel) => tunnel.number), capabilities.ranges.tunnel);
    setTunnels((rows) => [...rows, { ...emptyTunnelRow(number), localDraft: "", remoteDraft: "" }]);
  };
  const mode = draft.auth_mode.trim();
  const bound = !!draft.vti_bind.trim();

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: S2SPeerDraft = {
      ...draft,
      remote_addresses: withDraftValue(draft.remote_addresses, remoteDraft),
      virtual_addresses: withDraftValue(draft.virtual_addresses, virtualDraft),
      vti_local_prefixes: withDraftValue(draft.vti_local_prefixes, tsLocalDraft),
      vti_remote_prefixes: withDraftValue(draft.vti_remote_prefixes, tsRemoteDraft),
      tunnels: tunnels.map(({ localDraft, remoteDraft: rowRemoteDraft, ...row }) => ({
        ...row,
        local_prefixes: withDraftValue(row.local_prefixes, localDraft),
        remote_prefixes: withDraftValue(row.remote_prefixes, rowRemoteDraft),
      })),
    };
    const issue = s2sPeerProblem(existingPeer, saved, capabilities.ranges, context);
    if (issue) {
      const { problem, params } = issue;
      const tunnel = (field: string) => tc("rowError", {
        name: t("s2sModal.tunnelN", { number: params.number }),
        error: tc("rangeError", { field, min: params.min, max: params.max }),
      });
      switch (problem) {
        case "nameExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "descriptionQuote":
        case "descriptionTooLong":
        case "descriptionMultiline": setError(tc(problem, params)); break;
        case "localAddressInvalid": setError(t("modal.localAddressInvalid", params)); break;
        case "localAddressRequired": setError(t("modal.localAddressRequired")); break;
        case "ikeGroupRequired": setError(t("modal.ikeGroupRequired")); break;
        case "ikev2Required": setError(t("modal.ikev2Required", params)); break;
        case "virtualAddressInvalid": setError(t("modal.addressInvalid", params)); break;
        case "replayWindowRange":
          setError(tc("rangeError", { field: t("modal.replayWindow"), ...params }));
          break;
        case "caRequired": setError(t("modal.caRequired")); break;
        case "certificateRequired": setError(t("modal.certificateRequired")); break;
        case "secretIsMask":
        case "secretContainsMask": setError(tc(problem, { field: t("modal.passphrase") })); break;
        case "prefixInvalid": setError(t("modal.prefixInvalid", params)); break;
        case "tunnelRange": setError(tunnel(t("s2sModal.tunnelNumber"))); break;
        case "tunnelLocalPortRange": setError(tunnel(t("modal.localPort"))); break;
        case "tunnelRemotePortRange": setError(tunnel(t("s2sModal.remotePort"))); break;
        case "tunnelPriorityRange": setError(tunnel(t("s2sModal.priority"))); break;
        default: setError(t(`s2sModal.${problem}`, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveS2SPeer(existingPeer, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("s2sModal.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-primary" />
            {isEdit ? t("s2sModal.titleEdit") : t("s2sModal.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("s2sModal.description")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={pkiError} />

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading}>
            <Tabs defaultValue="general" className="w-full">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="general">{t("s2sModal.general")}</TabsTrigger>
                <TabsTrigger value="auth">{t("page.tabs.authentication")}</TabsTrigger>
                <TabsTrigger value="tunnels">{t("page.s2s.tunnels")}</TabsTrigger>
                <TabsTrigger value="vti">{t("page.s2s.vti")}</TabsTrigger>
              </TabsList>

              <TabsContent value="general" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="s2s-name">{t("s2sModal.peerName")}</Label>
                  <Input
                    id="s2s-name"
                    value={draft.name}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder={t("modal.examplePlaceholder", { example: "peer-1" })}
                    disabled={isEdit}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="s2s-description">{tc("description")}</Label>
                  <Input
                    id="s2s-description"
                    value={draft.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={t("modal.examplePlaceholder", { example: t("s2sModal.descriptionExample") })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="s2s-ike-group">{t("page.ikeGroup")}</Label>
                    <NamedListSelect
                      id="s2s-ike-group"
                      value={draft.ike_group}
                      names={ikeGroups}
                      onValueChange={(ike_group) => update({ ike_group })}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="s2s-default-esp-group">{t("s2sModal.defaultEspGroup")}</Label>
                    <NamedListSelect
                      id="s2s-default-esp-group"
                      value={draft.default_esp_group}
                      names={espGroups}
                      onValueChange={(default_esp_group) => update({ default_esp_group })}
                      disabled={loading}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="s2s-local-address">{t("page.ra.localAddress")}</Label>
                    <Input
                      id="s2s-local-address"
                      value={draft.local_address}
                      onChange={(e) => update({ local_address: e.target.value })}
                      placeholder={t("modal.localAddressPlaceholder")}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="s2s-dhcp-interface">{t("page.settings.dhcpInterface")}</Label>
                    <InterfaceSelect
                      id="s2s-dhcp-interface"
                      value={draft.dhcp_interface}
                      onValueChange={(dhcp_interface) => update({ dhcp_interface })}
                      noneOption={{ label: tc("none"), value: "" }}
                      disabled={loading}
                    />
                  </div>
                </div>
                <MultiValueInput
                  id="s2s-remote-addresses"
                  label={t("s2sModal.remoteAddresses")}
                  values={draft.remote_addresses}
                  onChange={(remote_addresses) => update({ remote_addresses })}
                  draft={remoteDraft}
                  onDraftChange={setRemoteDraft}
                  placeholder={t("modal.examplePlaceholder", { example: "203.0.113.1" })}
                  disabled={loading}
                />
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="s2s-connection-type">{t("s2sModal.connectionType")}</Label>
                    <NamedListSelect
                      id="s2s-connection-type"
                      value={draft.connection_type}
                      names={s2s.connection_types}
                      onValueChange={(connection_type) => update({ connection_type })}
                      noneLabel={tc("default")}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="s2s-ikev2-reauth">{t("s2sModal.ikev2Reauth")}</Label>
                    <NamedListSelect
                      id="s2s-ikev2-reauth"
                      value={draft.ikev2_reauth}
                      names={s2s.ikev2_reauth_values}
                      onValueChange={(ikev2_reauth) => update({ ikev2_reauth })}
                      noneLabel={tc("default")}
                      disabled={loading}
                    />
                  </div>
                </div>
                <div className="flex gap-6">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="s2s-force-udp"
                      checked={draft.force_udp_encapsulation}
                      onCheckedChange={(c) => update({ force_udp_encapsulation: c === true })}
                    />
                    <Label htmlFor="s2s-force-udp" className="cursor-pointer text-sm">{t("s2sModal.forceUdp")}</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox id="s2s-disable" checked={draft.disabled} onCheckedChange={(c) => update({ disabled: c === true })} />
                    <Label htmlFor="s2s-disable" className="cursor-pointer text-sm">{tc("disabled")}</Label>
                  </div>
                </div>
                <NumberField
                  id="s2s-replay-window"
                  label={t("modal.replayWindow")}
                  value={draft.replay_window}
                  onChange={(replay_window) => update({ replay_window })}
                  range={capabilities.ranges.replay_window}
                />
                <MultiValueInput
                  id="s2s-virtual-addresses"
                  label={t("s2sModal.virtualAddress")}
                  values={draft.virtual_addresses}
                  onChange={(virtual_addresses) => update({ virtual_addresses })}
                  draft={virtualDraft}
                  onDraftChange={setVirtualDraft}
                  placeholder={t("modal.examplePlaceholder", { example: "0.0.0.0" })}
                  disabled={loading}
                />
                {(s2s.unique || s2s.childless) && (
                  <div className="grid grid-cols-2 gap-4">
                    {s2s.unique && (
                      <div className="space-y-2">
                        <Label htmlFor="s2s-unique">{t("modal.unique")}</Label>
                        <NamedListSelect
                          id="s2s-unique"
                          value={draft.unique}
                          names={s2s.unique_values}
                          onValueChange={(unique) => update({ unique })}
                          noneLabel={tc("default")}
                          disabled={loading}
                        />
                      </div>
                    )}
                    {s2s.childless && (
                      <div className="space-y-2">
                        <Label htmlFor="s2s-childless">{t("modal.childless")}</Label>
                        <NamedListSelect
                          id="s2s-childless"
                          value={draft.childless}
                          names={s2s.childless_values}
                          onValueChange={(childless) => update({ childless })}
                          noneLabel={tc("default")}
                          disabled={loading}
                        />
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="auth" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="s2s-auth-mode">{t("modal.authMode")}</Label>
                  <NamedListSelect
                    id="s2s-auth-mode"
                    value={draft.auth_mode}
                    names={s2s.auth_modes}
                    onValueChange={(auth_mode) => update({ auth_mode })}
                    disabled={loading}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="s2s-local-id">{t("modal.localId")}</Label>
                    <Input
                      id="s2s-local-id"
                      value={draft.local_id}
                      onChange={(e) => update({ local_id: e.target.value })}
                      placeholder={t("modal.examplePlaceholder", { example: "@local-id" })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="s2s-remote-id">{t("s2sModal.remoteId")}</Label>
                    <Input
                      id="s2s-remote-id"
                      value={draft.remote_id}
                      onChange={(e) => update({ remote_id: e.target.value })}
                      placeholder={t("modal.examplePlaceholder", { example: "@remote-id" })}
                    />
                  </div>
                </div>
                {s2s.ppk && (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="s2s-ppk-id">{t("modal.ppk")}</Label>
                      <NamedListSelect
                        id="s2s-ppk-id"
                        value={draft.ppk_id}
                        names={ppkIds}
                        onValueChange={(ppk_id) => update({ ppk_id })}
                        disabled={loading}
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-7">
                      <Checkbox
                        id="s2s-ppk-required"
                        checked={draft.ppk_required}
                        onCheckedChange={(c) => update({ ppk_required: c === true })}
                      />
                      <Label htmlFor="s2s-ppk-required" className="cursor-pointer text-sm">{t("modal.ppkRequired")}</Label>
                    </div>
                  </div>
                )}
                {mode === IPSEC_X509 && (
                  <>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="s2s-use-x509-id"
                        checked={draft.use_x509_id}
                        onCheckedChange={(c) => update({ use_x509_id: c === true })}
                      />
                      <Label htmlFor="s2s-use-x509-id" className="cursor-pointer text-sm">{t("s2sModal.useX509Id")}</Label>
                    </div>
                    <CaCheckboxList
                      id="s2s-ca"
                      label={t("modal.caCertificate")}
                      values={draft.ca_certificates}
                      onChange={(ca_certificates) => update({ ca_certificates })}
                      pki={pki}
                      disabled={loading}
                    />
                    <div className="space-y-2">
                      <Label htmlFor="s2s-certificate">{t("modal.certificate")}</Label>
                      <NamedListSelect
                        id="s2s-certificate"
                        value={draft.certificate}
                        names={pki.certificates}
                        onValueChange={(certificate) => update({ certificate })}
                        disabled={loading}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="s2s-x509-passphrase"><OptionalText label={t("modal.passphrase")} /></Label>
                      <SecretInput
                        id="s2s-x509-passphrase"
                        value={draft.x509_passphrase}
                        onChange={(e) => update({ x509_passphrase: e.target.value })}
                      />
                    </div>
                  </>
                )}
                {mode === IPSEC_RSA && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="s2s-rsa-local-key">{t("s2sModal.localKey")}</Label>
                        <NamedListSelect
                          id="s2s-rsa-local-key"
                          value={draft.rsa_local_key}
                          names={pki.privateKeys}
                          onValueChange={(rsa_local_key) => update({ rsa_local_key })}
                          disabled={loading}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="s2s-rsa-remote-key">{t("s2sModal.remoteKey")}</Label>
                        <NamedListSelect
                          id="s2s-rsa-remote-key"
                          value={draft.rsa_remote_key}
                          names={pki.publicKeys}
                          onValueChange={(rsa_remote_key) => update({ rsa_remote_key })}
                          disabled={loading}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="s2s-rsa-passphrase"><OptionalText label={t("modal.passphrase")} /></Label>
                      <SecretInput
                        id="s2s-rsa-passphrase"
                        value={draft.rsa_passphrase}
                        onChange={(e) => update({ rsa_passphrase: e.target.value })}
                      />
                    </div>
                  </>
                )}
              </TabsContent>

              <TabsContent value="tunnels" className="space-y-4 mt-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("page.s2s.tunnels")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={addTunnel}>
                    <Plus className="h-4 w-4 mr-1" /> {t("s2sModal.addTunnel")}
                  </Button>
                </div>
                {tunnels.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground text-sm">{t("s2sModal.noTunnels")}</div>
                ) : (
                  tunnels.map((tun) => {
                    const label = t("s2sModal.tunnelN", { number: tun.number });
                    return (
                      <div key={tun.number} className="rounded-lg border p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium">{label}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:bg-destructive/10"
                            aria-label={tc("removeValue", { value: label })}
                            onClick={() => setTunnels((rows) => rows.filter((row) => row.number !== tun.number))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-2">
                            <Label htmlFor={`s2s-tunnel-${tun.number}-esp`}>{t("page.espGroup")}</Label>
                            <NamedListSelect
                              id={`s2s-tunnel-${tun.number}-esp`}
                              value={tun.esp_group}
                              names={espGroups}
                              onValueChange={(esp_group) => updateTunnel(tun.number, { esp_group })}
                              noneLabel={t("s2sModal.defaultEspGroup")}
                              disabled={loading}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor={`s2s-tunnel-${tun.number}-protocol`}>{t("s2sModal.protocol")}</Label>
                            <NamedListSelect
                              id={`s2s-tunnel-${tun.number}-protocol`}
                              value={tun.protocol}
                              names={s2s.tunnel_protocols}
                              onValueChange={(protocol) => updateTunnel(tun.number, { protocol })}
                              noneLabel={t("s2sModal.any")}
                              disabled={loading}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <MultiValueInput
                            id={`s2s-tunnel-${tun.number}-local-prefix`}
                            label={t("modal.localPrefix")}
                            values={tun.local_prefixes}
                            onChange={(local_prefixes) => updateTunnel(tun.number, { local_prefixes })}
                            draft={tun.localDraft}
                            onDraftChange={(text) => updateTunnel(tun.number, { localDraft: text })}
                            placeholder={t("modal.examplePlaceholder", { example: "10.0.0.0/24" })}
                            disabled={loading}
                          />
                          <MultiValueInput
                            id={`s2s-tunnel-${tun.number}-remote-prefix`}
                            label={t("s2sModal.remotePrefix")}
                            values={tun.remote_prefixes}
                            onChange={(remote_prefixes) => updateTunnel(tun.number, { remote_prefixes })}
                            draft={tun.remoteDraft}
                            onDraftChange={(text) => updateTunnel(tun.number, { remoteDraft: text })}
                            placeholder={t("modal.examplePlaceholder", { example: "10.1.0.0/24" })}
                            disabled={loading}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                          <NumberField
                            id={`s2s-tunnel-${tun.number}-local-port`}
                            label={t("modal.localPort")}
                            value={tun.local_port}
                            onChange={(local_port) => updateTunnel(tun.number, { local_port })}
                            range={capabilities.ranges.port}
                          />
                          <NumberField
                            id={`s2s-tunnel-${tun.number}-remote-port`}
                            label={t("s2sModal.remotePort")}
                            value={tun.remote_port}
                            onChange={(remote_port) => updateTunnel(tun.number, { remote_port })}
                            range={capabilities.ranges.port}
                          />
                          <NumberField
                            id={`s2s-tunnel-${tun.number}-priority`}
                            label={t("s2sModal.priority")}
                            value={tun.priority}
                            onChange={(priority) => updateTunnel(tun.number, { priority })}
                            range={capabilities.ranges.tunnel_priority}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id={`s2s-tunnel-${tun.number}-disable`}
                            checked={tun.disabled}
                            onCheckedChange={(c) => updateTunnel(tun.number, { disabled: c === true })}
                          />
                          <Label htmlFor={`s2s-tunnel-${tun.number}-disable`} className="cursor-pointer text-sm">{tc("disabled")}</Label>
                        </div>
                      </div>
                    );
                  })
                )}
              </TabsContent>

              <TabsContent value="vti" className="space-y-4 mt-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="s2s-vti-bind">{t("modal.boundInterface")}</Label>
                    <InterfaceSelect
                      id="s2s-vti-bind"
                      value={draft.vti_bind}
                      onValueChange={(vti_bind) => update({ vti_bind })}
                      filter={(iface) => iface.name.startsWith(VTI_PREFIX)}
                      noneOption={{ label: tc("none"), value: "" }}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="s2s-vti-esp-group">{t("page.espGroup")}</Label>
                    <NamedListSelect
                      id="s2s-vti-esp-group"
                      value={draft.vti_esp_group}
                      names={espGroups}
                      onValueChange={(vti_esp_group) => update({ vti_esp_group })}
                      noneLabel={tc("default")}
                      disabled={loading || !bound}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <MultiValueInput
                    id="s2s-vti-ts-local"
                    label={t("s2sModal.tsLocalPrefix")}
                    values={draft.vti_local_prefixes}
                    onChange={(vti_local_prefixes) => update({ vti_local_prefixes })}
                    draft={tsLocalDraft}
                    onDraftChange={setTsLocalDraft}
                    placeholder={t("modal.examplePlaceholder", { example: "0.0.0.0/0" })}
                    disabled={loading || !bound}
                  />
                  <MultiValueInput
                    id="s2s-vti-ts-remote"
                    label={t("s2sModal.tsRemotePrefix")}
                    values={draft.vti_remote_prefixes}
                    onChange={(vti_remote_prefixes) => update({ vti_remote_prefixes })}
                    draft={tsRemoteDraft}
                    onDraftChange={setTsRemoteDraft}
                    placeholder={t("modal.examplePlaceholder", { example: "0.0.0.0/0" })}
                    disabled={loading || !bound}
                  />
                </div>
              </TabsContent>
            </Tabs>
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("s2sModal.createPeer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
