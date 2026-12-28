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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Shield } from "lucide-react";
import { l2tpService, L2TPCapabilities, L2TPIPSecSettings } from "@/lib/api/l2tp";
import {
  IPSEC_PSK,
  IPSEC_X509,
  ipsecProblem,
  L2TP_RANGES,
  type L2TPIPSecDraft,
} from "@/lib/api/l2tp-save-ops";
import { pkiService } from "@/lib/api/pki";
import { ipsecService } from "@/lib/api/ipsec";
import { listedNames } from "@/lib/named-list-select-options";
import { isRefused } from "@/lib/refused-reads";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";

interface IPSecSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  currentSettings: L2TPIPSecSettings;
  /** The stored outside address: IPsec settings need one. */
  outsideAddress: string | null | undefined;
  capabilities: L2TPCapabilities | null;
}

/** Labels for the `ipsec-settings authentication mode` values; the page's IPsec card reads the same map. */
export function ipsecModeLabels(
  t: (key: "ipsec.modePsk" | "ipsec.modeX509") => string,
): Record<string, string> {
  return {
    [IPSEC_PSK]: t("ipsec.modePsk"),
    [IPSEC_X509]: t("ipsec.modeX509"),
  };
}

/** The names the IPsec pickers offer: PKI CAs and certificates, IPsec IKE and ESP groups. */
interface IpsecPickLists {
  /** The PKI read succeeded, so an empty CA list means the PKI has none. */
  pkiLoaded: boolean;
  cas: string[];
  certificates: string[];
  ikeGroups: string[];
  espGroups: string[];
}

const NO_LISTS: IpsecPickLists = { pkiLoaded: false, cas: [], certificates: [], ikeGroups: [], espGroups: [] };

/**
 * Reads the pick lists while the dialog is open. Each list comes from a feature with its own
 * permission: a refused read (403) leaves its picker with the loaded value only and stays silent;
 * any other failure is shown.
 */
function useIpsecPickLists(open: boolean): { lists: IpsecPickLists; listErrors: string[] } {
  const t = useTranslations("l2tp");
  const [lists, setLists] = useState<IpsecPickLists>(NO_LISTS);
  const [listErrors, setListErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const failed: string[] = [];
    const pki = pkiService.getConfig().then(
      (config) => ({
        pkiLoaded: true,
        cas: config.ca.map((item) => item.name),
        // x509 needs a certificate with its private key.
        certificates: config.certificates.filter((item) => !!item.private_key).map((item) => item.name),
      }),
      (err: unknown) => {
        if (!isRefused(err)) failed.push(caughtMessage(err, t("ipsec.loadPkiFailed")));
        return { pkiLoaded: false, cas: [], certificates: [] };
      },
    );
    const ipsec = ipsecService.getConfig().then(
      (config) => ({
        ikeGroups: config.ike_groups.map((group) => group.name),
        espGroups: config.esp_groups.map((group) => group.name),
      }),
      (err: unknown) => {
        if (!isRefused(err)) failed.push(caughtMessage(err, t("ipsec.loadGroupsFailed")));
        return { ikeGroups: [], espGroups: [] };
      },
    );
    void Promise.all([pki, ipsec]).then(([pkiLists, ipsecLists]) => {
      if (!active) return;
      setLists({ ...pkiLists, ...ipsecLists });
      setListErrors(failed);
    });
    return () => {
      active = false;
    };
  }, [open, t]);

  return { lists, listErrors };
}

/** Mounted with a fresh key on every open, so the fields start from the settings on screen. */
export function IPSecSettingsModal({
  open,
  onOpenChange,
  onSuccess,
  currentSettings,
  outsideAddress,
  capabilities,
}: IPSecSettingsModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const auth = currentSettings.authentication;
  // The required PSK loads blank (blank keeps a stored one); the optional passphrase loads as the mask.
  const [draft, setDraft] = useState<L2TPIPSecDraft>(() => ({
    mode: auth.mode || "",
    psk: "",
    ca_certificates: auth.x509.ca_certificates,
    certificate: auth.x509.certificate || "",
    passphrase: auth.x509.passphrase || "",
    ike_group: currentSettings.ike_group || "",
    esp_group: currentSettings.esp_group || "",
    ike_lifetime: currentSettings.ike_lifetime || "",
    lifetime: currentSettings.lifetime || "",
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lists, listErrors } = useIpsecPickLists(open);

  const modeLabels = ipsecModeLabels(t);
  const mode = draft.mode.trim();
  // Every CA the PKI lists, plus any stored or ticked one it does not (still shown, so it can be unticked).
  const caNames = draft.ca_certificates.reduce((names, name) => listedNames(names, name), lists.cas);
  const update = (patch: Partial<L2TPIPSecDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const toggleCa = (name: string, checked: boolean) => {
    setDraft((current) => ({
      ...current,
      ca_certificates: checked
        ? [...current.ca_certificates, name]
        : current.ca_certificates.filter((item) => item !== name),
    }));
  };

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = ipsecProblem(currentSettings, draft, outsideAddress);
    if (issue) {
      const { problem, params } = issue;
      setError(isSecretMaskProblem(problem) ? tc(problem, { field: t(mode === IPSEC_PSK ? "ipsec.preSharedSecret" : "ipsec.passphrase") }) : t(`ipsec.${problem}`, params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.updateIPSecSettings(currentSettings, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ipsec.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {t("ipsec.title")}
          </DialogTitle>
          <DialogDescription>{t("ipsec.description")}</DialogDescription>
        </DialogHeader>

        {listErrors.map((message, i) => <FormErrorLine key={i} message={message} />)}

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-ipsec-mode">{t("ipsec.authMode")}</Label>
            <NamedListSelect
              id="l2tp-ipsec-mode"
              value={draft.mode}
              names={capabilities?.values.ipsec_auth_modes || []}
              labels={modeLabels}
              onValueChange={(next) => update({ mode: next })}
              disabled={loading}
            />
          </div>

          {mode === IPSEC_PSK && (
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipsec-psk">{t("ipsec.preSharedSecret")}</Label>
              <SecretInput
                id="l2tp-ipsec-psk"
                value={draft.psk}
                onChange={(e) => update({ psk: e.target.value })}
                placeholder={auth.pre_shared_secret ? t("leaveBlankToKeep") : t("ipsec.enterSecret")}
              />
            </div>
          )}

          {mode === IPSEC_X509 && (
            <>
              <div role="group" aria-labelledby="l2tp-ipsec-cas" className="space-y-2">
                <p id="l2tp-ipsec-cas" className="text-sm font-medium">{t("ipsec.caCertificates")}</p>
                {caNames.length === 0 ? (
                  lists.pkiLoaded && <p className="text-xs text-muted-foreground">{t("ipsec.noCas")}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                    {caNames.map((name, i) => (
                      <div key={name} className="flex items-center gap-2">
                        <Checkbox
                          id={`l2tp-ipsec-ca-${i}`}
                          checked={draft.ca_certificates.includes(name)}
                          onCheckedChange={(v) => toggleCa(name, v === true)}
                        />
                        <Label htmlFor={`l2tp-ipsec-ca-${i}`} className="cursor-pointer font-mono text-sm">{name}</Label>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="l2tp-ipsec-cert">{t("ipsec.certificate")}</Label>
                <NamedListSelect
                  id="l2tp-ipsec-cert"
                  value={draft.certificate}
                  names={lists.certificates}
                  onValueChange={(certificate) => update({ certificate })}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="l2tp-ipsec-passphrase">{t("ipsec.passphrase")}</Label>
                <SecretInput
                  id="l2tp-ipsec-passphrase"
                  value={draft.passphrase}
                  onChange={(e) => update({ passphrase: e.target.value })}
                />
              </div>
            </>
          )}

          <Separator />
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipsec-ike-group">{t("ipsec.ikeGroup")}</Label>
              <NamedListSelect
                id="l2tp-ipsec-ike-group"
                value={draft.ike_group}
                names={lists.ikeGroups}
                onValueChange={(ike_group) => update({ ike_group })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipsec-esp-group">{t("ipsec.espGroup")}</Label>
              <NamedListSelect
                id="l2tp-ipsec-esp-group"
                value={draft.esp_group}
                names={lists.espGroups}
                onValueChange={(esp_group) => update({ esp_group })}
                disabled={loading}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="l2tp-ipsec-ike-lifetime"
              label={t("ipsec.ikeLifetime")}
              value={draft.ike_lifetime}
              onChange={(ike_lifetime) => update({ ike_lifetime })}
              range={L2TP_RANGES.ipsecLifetime}
            />
            <NumberField
              id="l2tp-ipsec-lifetime"
              label={t("ipsec.lifetime")}
              value={draft.lifetime}
              onChange={(lifetime) => update({ lifetime })}
              range={L2TP_RANGES.ipsecLifetime}
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
