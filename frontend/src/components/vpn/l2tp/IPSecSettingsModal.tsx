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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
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
  type L2TPIPSecDraft,
} from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { CaCheckboxList } from "@/components/pki/CaCheckboxList";
import { usePickLists } from "@/hooks/usePickLists";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface IPSecSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  currentSettings: L2TPIPSecSettings;
  /** The stored outside address: IPsec settings need one. */
  outsideAddress: string | null | undefined;
  capabilities: L2TPCapabilities;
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

/** The PKI objects and the IPsec groups the pickers offer. */
const PICKS = ["pki", "ipsecGroups"] as const;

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
  const rangeLabels = {
    ikeLifetimeRange: t("ipsec.ikeLifetime"),
    lifetimeRange: t("ipsec.lifetime"),
  };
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
  const { lists, error: listsError } = usePickLists(PICKS, open);

  const modeLabels = ipsecModeLabels(t);
  const mode = draft.mode.trim();
  const update = (patch: Partial<L2TPIPSecDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = ipsecProblem(currentSettings, draft, capabilities.ranges, outsideAddress);
    if (issue) {
      const { problem, params } = issue;
      setError(
        isSecretMaskProblem(problem) ? tc(problem, { field: t(mode === IPSEC_PSK ? "ipsec.preSharedSecret" : "ipsec.passphrase") })
          : isFieldRange(rangeLabels, problem) ? tc("rangeError", { field: rangeLabels[problem], ...params })
          : t(`ipsec.${problem}`, params),
      );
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

        <FormErrorLine message={listsError} />

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-ipsec-mode">{t("ipsec.authMode")}</Label>
            <NamedListSelect
              id="l2tp-ipsec-mode"
              value={draft.mode}
              names={capabilities.values.ipsec_auth_modes}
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
              <CaCheckboxList
                id="l2tp-ipsec-ca"
                label={t("ipsec.caCertificates")}
                values={draft.ca_certificates}
                onChange={(ca_certificates) => update({ ca_certificates })}
                pki={lists.pki}
                disabled={loading}
              />
              <div className="space-y-2">
                <Label htmlFor="l2tp-ipsec-cert">{t("ipsec.certificate")}</Label>
                <NamedListSelect
                  id="l2tp-ipsec-cert"
                  value={draft.certificate}
                  names={lists.pki.certificates}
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
                names={lists.ipsecGroups.ike}
                onValueChange={(ike_group) => update({ ike_group })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipsec-esp-group">{t("ipsec.espGroup")}</Label>
              <NamedListSelect
                id="l2tp-ipsec-esp-group"
                value={draft.esp_group}
                names={lists.ipsecGroups.esp}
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
              range={capabilities.ranges.ipsec_lifetime}
            />
            <NumberField
              id="l2tp-ipsec-lifetime"
              label={t("ipsec.lifetime")}
              value={draft.lifetime}
              onChange={(lifetime) => update({ lifetime })}
              range={capabilities.ranges.ipsec_lifetime}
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
