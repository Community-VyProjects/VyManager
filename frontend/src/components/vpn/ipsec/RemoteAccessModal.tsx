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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Plus, Trash2, Wifi } from "lucide-react";
import { ipsecService, RAConnection, IPSecCapabilities } from "@/lib/api/ipsec";
import {
  IPSEC_PSK,
  IPSEC_X509,
  raConnectionDraft,
  raConnectionProblem,
  raServerMode,
  raUsesX509,
  type RAConnectionContext,
  type RAConnectionDraft,
  type RALocalUserRow,
} from "@/lib/api/ipsec-save-ops";
import { listedNames } from "@/lib/named-list-select-options";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { CaCheckboxList } from "@/components/pki/CaCheckboxList";
import { OptionalText } from "@/components/ui/optional-text";

const PICKS = ["pki"] as const;

interface RemoteAccessModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  ikeGroups: string[];
  espGroups: string[];
  /** Configured remote-access pool names. */
  poolNames: string[];
  /** The PPK ids the authentication PPKs define. */
  ppkIds: string[];
  existingConnection: RAConnection | null;
  /** What the save check reads from the rest of the config (connection names, DHCP and RADIUS servers). */
  context: RAConnectionContext;
}

/** A remote-access connection binds `vti` interfaces only. */
const VTI_PREFIX = "vti";

/** Mounted with a fresh key on every open, so the fields start from the connection on screen. */
export function RemoteAccessModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  ikeGroups,
  espGroups,
  poolNames,
  ppkIds,
  existingConnection,
  context,
}: RemoteAccessModalProps) {
  const t = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isEdit = !!existingConnection;
  const ra = capabilities.features.remote_access;
  // The required PSK and user passwords load blank (blank keeps); the optional passphrase loads as the mask.
  const [draft, setDraft] = useState<RAConnectionDraft>(() => raConnectionDraft(existingConnection));
  const [prefixDraft, setPrefixDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open);

  const update = (patch: Partial<RAConnectionDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const updateUser = (index: number, patch: Partial<RALocalUserRow>) =>
    setDraft((current) => ({
      ...current,
      users: current.users.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
  const mode = raServerMode(draft);
  // The served keywords (dhcp, radius), then every configured pool, then any stored name neither lists.
  const poolChoices = draft.pools.reduce(
    (names, name) => listedNames(names, name),
    [...ra.pool_values, ...poolNames.filter((name) => !ra.pool_values.includes(name))],
  );
  const togglePool = (name: string, checked: boolean) =>
    update({ pools: checked ? [...draft.pools, name] : draft.pools.filter((item) => item !== name) });

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: RAConnectionDraft = { ...draft, local_prefixes: withDraftValue(draft.local_prefixes, prefixDraft) };
    const issue = raConnectionProblem(existingConnection, saved, capabilities.ranges, context);
    if (issue) {
      const { problem, params } = issue;
      switch (problem) {
        case "nameExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "nameInvalid": setError(t("modal.connectionNameInvalid", params)); break;
        case "ikeGroupRequired": setError(t("modal.ikeGroupRequired")); break;
        case "ikev2Required": setError(t("modal.ikev2Required", params)); break;
        case "espGroupRequired": setError(t("modal.espGroupRequired")); break;
        case "descriptionQuote":
        case "descriptionTooLong":
        case "descriptionMultiline": setError(tc(problem, params)); break;
        case "localAddressInvalid": setError(t("modal.localAddressInvalid", params)); break;
        case "localAddressRequired": setError(t("modal.localAddressRequired")); break;
        case "replayWindowRange": setError(tc("rangeError", { field: t("modal.replayWindow"), ...params })); break;
        case "timeoutRange": setError(tc("rangeError", { field: t("page.settings.timeout"), ...params })); break;
        case "localPortRange": setError(tc("rangeError", { field: t("modal.localPort"), ...params })); break;
        case "prefixInvalid": setError(t("modal.prefixInvalid", params)); break;
        case "secretIsMask":
        case "secretContainsMask":
          setError(tc(problem, {
            field: params.user ? t("raModal.passwordRow", { name: params.user })
              : t(params.secret === "psk" ? "modal.preSharedKey" : "modal.passphrase"),
          }));
          break;
        case "pskRequired": setError(t("modal.pskRequired")); break;
        case "caRequired": setError(t("modal.caRequired")); break;
        case "certificateRequired": setError(t("modal.certificateRequired")); break;
        default: setError(t(`raModal.${problem}`, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveRAConnection(existingConnection, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("raModal.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wifi className="h-5 w-5 text-primary" />
            {isEdit ? t("raModal.titleEdit") : t("raModal.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("raModal.description")}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={pkiError} />

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ra-name">{tc("name")}</Label>
              <Input
                id="ra-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={t("modal.examplePlaceholder", { example: "ra-vpn" })}
                disabled={isEdit}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ra-description">{tc("description")}</Label>
              <Input
                id="ra-description"
                value={draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ra-ike-group">{t("page.ikeGroup")}</Label>
                <NamedListSelect
                  id="ra-ike-group"
                  value={draft.ike_group}
                  names={ikeGroups}
                  onValueChange={(ike_group) => update({ ike_group })}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ra-esp-group">{t("page.espGroup")}</Label>
                <NamedListSelect
                  id="ra-esp-group"
                  value={draft.esp_group}
                  names={espGroups}
                  onValueChange={(esp_group) => update({ esp_group })}
                  disabled={loading}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ra-local-address">{t("page.ra.localAddress")}</Label>
                <Input
                  id="ra-local-address"
                  value={draft.local_address}
                  onChange={(e) => update({ local_address: e.target.value })}
                  placeholder={t("modal.localAddressPlaceholder")}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ra-dhcp-interface">{t("page.settings.dhcpInterface")}</Label>
                <InterfaceSelect
                  id="ra-dhcp-interface"
                  value={draft.dhcp_interface}
                  onValueChange={(dhcp_interface) => update({ dhcp_interface })}
                  noneOption={{ label: tc("none"), value: "" }}
                  disabled={loading}
                />
              </div>
            </div>
            <div role="group" aria-labelledby="ra-pools-label" className="space-y-2">
              <p id="ra-pools-label" className="text-sm font-medium">{t("page.pools")}</p>
              {poolChoices.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {poolChoices.map((name, i) => (
                    <div key={name} className="flex items-center gap-2">
                      <Checkbox
                        id={`ra-pool-${i}`}
                        checked={draft.pools.includes(name)}
                        onCheckedChange={(checked) => togglePool(name, checked === true)}
                      />
                      <Label htmlFor={`ra-pool-${i}`} className="cursor-pointer font-mono text-sm">{name}</Label>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("page.pool.empty")}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="ra-disable" checked={draft.disabled} onCheckedChange={(c) => update({ disabled: c === true })} />
              <Label htmlFor="ra-disable" className="cursor-pointer text-sm">{tc("disabled")}</Label>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ra-unique">{t("modal.unique")}</Label>
                <NamedListSelect
                  id="ra-unique"
                  value={draft.unique}
                  names={ra.unique_values}
                  onValueChange={(unique) => update({ unique })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <NumberField
                id="ra-replay-window"
                label={t("modal.replayWindow")}
                value={draft.replay_window}
                onChange={(replay_window) => update({ replay_window })}
                range={capabilities.ranges.replay_window}
              />
              <NumberField
                id="ra-timeout"
                label={t("page.settings.timeout")}
                value={draft.timeout}
                onChange={(timeout) => update({ timeout })}
                range={capabilities.ranges.ra_timeout}
              />
              <NumberField
                id="ra-local-port"
                label={t("modal.localPort")}
                value={draft.local_port}
                onChange={(local_port) => update({ local_port })}
                range={capabilities.ranges.port}
              />
              {ra.bind && (
                <div className="space-y-2">
                  <Label htmlFor="ra-bind">{t("modal.boundInterface")}</Label>
                  <InterfaceSelect
                    id="ra-bind"
                    value={draft.bind}
                    onValueChange={(bind) => update({ bind })}
                    filter={(iface) => iface.name.startsWith(VTI_PREFIX)}
                    noneOption={{ label: tc("none"), value: "" }}
                    disabled={loading}
                  />
                </div>
              )}
              {ra.childless && (
                <div className="space-y-2">
                  <Label htmlFor="ra-childless">{t("modal.childless")}</Label>
                  <NamedListSelect
                    id="ra-childless"
                    value={draft.childless}
                    names={ra.childless_values}
                    onValueChange={(childless) => update({ childless })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
              )}
            </div>
            <MultiValueInput
              id="ra-local-prefix"
              label={t("modal.localPrefix")}
              values={draft.local_prefixes}
              onChange={(local_prefixes) => update({ local_prefixes })}
              draft={prefixDraft}
              onDraftChange={setPrefixDraft}
              placeholder={t("modal.examplePlaceholder", { example: "0.0.0.0/0" })}
              disabled={loading}
            />

            <div className="border-t pt-4 space-y-4">
              <p className="text-sm font-medium">{t("page.tabs.authentication")}</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="ra-server-mode">{t("raModal.serverMode")}</Label>
                  <NamedListSelect
                    id="ra-server-mode"
                    value={draft.server_mode}
                    names={ra.server_modes}
                    onValueChange={(server_mode) => update({ server_mode })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ra-client-mode">{t("raModal.clientMode")}</Label>
                  <NamedListSelect
                    id="ra-client-mode"
                    value={draft.client_mode}
                    names={ra.client_modes}
                    onValueChange={(client_mode) => update({ client_mode })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="ra-local-id">{t("modal.localId")}</Label>
                  <Input
                    id="ra-local-id"
                    value={draft.local_id}
                    onChange={(e) => update({ local_id: e.target.value })}
                    placeholder={t("modal.examplePlaceholder", { example: "@vpn-server" })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ra-eap-id">{t("raModal.eapId")}</Label>
                  <Input
                    id="ra-eap-id"
                    value={draft.eap_id}
                    onChange={(e) => update({ eap_id: e.target.value })}
                    placeholder={tc("default")}
                  />
                </div>
              </div>
              {ra.ppk && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="ra-ppk-id">{t("modal.ppk")}</Label>
                    <NamedListSelect
                      id="ra-ppk-id"
                      value={draft.ppk_id}
                      names={ppkIds}
                      onValueChange={(ppk_id) => update({ ppk_id })}
                      disabled={loading}
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-7">
                    <Checkbox
                      id="ra-ppk-required"
                      checked={draft.ppk_required}
                      onCheckedChange={(c) => update({ ppk_required: c === true })}
                    />
                    <Label htmlFor="ra-ppk-required" className="cursor-pointer text-sm">{t("modal.ppkRequired")}</Label>
                  </div>
                </div>
              )}
              {mode === IPSEC_PSK && (
                <div className="space-y-2">
                  <Label htmlFor="ra-psk">{t("modal.preSharedKey")}</Label>
                  <SecretInput
                    id="ra-psk"
                    value={draft.psk}
                    onChange={(e) => update({ psk: e.target.value })}
                    placeholder={existingConnection?.auth_psk ? t("modal.leaveBlankToKeep") : undefined}
                  />
                </div>
              )}
              {/* Server mode x509 and the x509 / eap-tls client modes read the CA and the certificate. */}
              {raUsesX509(draft) && (
                <>
                  <CaCheckboxList
                    id="ra-ca"
                    label={t("modal.caCertificate")}
                    values={draft.ca_certificates}
                    onChange={(ca_certificates) => update({ ca_certificates })}
                    pki={pki}
                    disabled={loading}
                  />
                  <div className="space-y-2">
                    <Label htmlFor="ra-certificate">{t("modal.certificate")}</Label>
                    <NamedListSelect
                      id="ra-certificate"
                      value={draft.certificate}
                      names={pki.certificates}
                      onValueChange={(certificate) => update({ certificate })}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ra-x509-passphrase"><OptionalText label={t("modal.passphrase")} /></Label>
                    <SecretInput
                      id="ra-x509-passphrase"
                      value={draft.x509_passphrase}
                      onChange={(e) => update({ x509_passphrase: e.target.value })}
                    />
                  </div>
                  {mode === IPSEC_X509 && capabilities.features.always_send_cert.supported && (
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="ra-always-send-cert"
                        checked={draft.always_send_cert}
                        onCheckedChange={(c) => update({ always_send_cert: c === true })}
                      />
                      <Label htmlFor="ra-always-send-cert" className="cursor-pointer text-sm">{t("raModal.alwaysSendCert")}</Label>
                    </div>
                  )}
                </>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("raModal.localUsers")}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => update({ users: [...draft.users, { username: "", password: "", disabled: false, loadedName: null }] })}
                  >
                    <Plus className="mr-1 h-3 w-3" /> {tc("addUser")}
                  </Button>
                </div>
                {draft.users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("raModal.noLocalUsers")}</p>
                ) : (
                  draft.users.map((user, i) => {
                    const rowName = user.username.trim() || t("raModal.userN", { n: i + 1 });
                    const stored = !!user.loadedName && user.loadedName === user.username.trim();
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <Input
                          id={`ra-user-${i}-name`}
                          aria-label={t("raModal.usernameRow", { n: i + 1 })}
                          value={user.username}
                          onChange={(e) => updateUser(i, { username: e.target.value })}
                          placeholder={tc("username")}
                        />
                        <SecretInput
                          id={`ra-user-${i}-password`}
                          aria-label={t("raModal.passwordRow", { name: rowName })}
                          value={user.password}
                          onChange={(e) => updateUser(i, { password: e.target.value })}
                          placeholder={stored ? t("modal.leaveBlankToKeep") : tc("password")}
                        />
                        <div className="flex items-center gap-1.5">
                          <Checkbox
                            id={`ra-user-${i}-disable`}
                            checked={user.disabled}
                            onCheckedChange={(c) => updateUser(i, { disabled: c === true })}
                          />
                          <Label htmlFor={`ra-user-${i}-disable`} className="text-xs">{tc("disabled")}</Label>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={tc("removeValue", { value: rowName })}
                          onClick={() => update({ users: draft.users.filter((_, j) => j !== i) })}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("raModal.createConnection")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
