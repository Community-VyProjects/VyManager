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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Eye, EyeOff, Key, Loader2, RefreshCw } from "lucide-react";
import { ipsecService, AuthPPK, AuthPSK, IPSecCapabilities } from "@/lib/api/ipsec";
import { ppkProblem, pskProblem, type AuthKeyDraft } from "@/lib/api/ipsec-save-ops";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { randomHex } from "@/lib/random-hex";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { OptionalText } from "@/components/ui/optional-text";

type AuthPSKModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities | null;
} & (
  | {
    kind: "psk";
    existingKey: AuthPSK | null;
    /** Every configured PSK; Add rejects their names. */
    keys: AuthPSK[];
  }
  | {
    kind: "ppk";
    existingKey: AuthPPK | null;
    /** Every configured PPK; Add rejects their names, and an id names one PPK only. */
    keys: AuthPPK[];
  }
);

/** Bytes of a generated secret. */
const GENERATED_SECRET_BYTES = 32;

/** A pre-shared key or a post-quantum key. Mounted with a fresh key on every open. */
export function AuthPSKModal(props: AuthPSKModalProps) {
  const { open, onOpenChange, onSuccess, capabilities } = props;
  const t = useTranslations("ipsecSettings");
  const tm = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isPpk = props.kind === "ppk";
  const existing = props.existingKey;
  const isEdit = !!existing;
  // The secret is required, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<AuthKeyDraft>(() => ({
    name: existing?.name || "",
    secret: "",
    secret_type: existing?.secret_type || "",
    ids: existing?.identities || [],
    dhcp_interfaces: props.kind === "psk" ? props.existingKey?.dhcp_interface || [] : [],
  }));
  const [idDraft, setIdDraft] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<AuthKeyDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: AuthKeyDraft = { ...draft, ids: withDraftValue(draft.ids, idDraft) };
    const issue = props.kind === "ppk"
      ? ppkProblem(props.existingKey, saved, props.keys.filter((key) => key.name !== props.existingKey?.name))
      : pskProblem(props.existingKey, saved, props.keys.map((key) => key.name));
    if (issue) {
      const { problem, params } = issue;
      setError(problem === "nameRequired" ? (isPpk ? t("shared.nameRequired") : t("psk.nameRequired"))
        : problem === "nameExists" ? tc("alreadyConfigured", { name: params.name })
        : isSecretMaskProblem(problem) ? tc(problem, { field: t("psk.secret") })
        : t(`psk.${problem}`, params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (props.kind === "ppk") await ipsecService.savePPK(props.existingKey, saved);
      else await ipsecService.savePSK(props.existingKey, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isPpk ? t("ppk.saveFailed") : t("psk.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="h-5 w-5 text-primary" />
            {isPpk
              ? (isEdit ? t("ppk.titleEdit") : t("ppk.titleCreate"))
              : (isEdit ? t("psk.titleEdit") : t("psk.titleCreate"))}
          </DialogTitle>
          <DialogDescription>{isPpk ? t("ppk.description") : t("psk.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="auth-key-name">{tc("name")}</Label>
              <Input
                id="auth-key-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={tm("modal.examplePlaceholder", { example: isPpk ? "ppk-1" : "psk-1" })}
                disabled={isEdit}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="auth-key-secret">{t("psk.secret")}</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    update({ secret: randomHex(GENERATED_SECRET_BYTES) });
                    setShowSecret(true);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> {t("psk.generate")}
                </Button>
              </div>
              <div className="relative">
                <SecretInput
                  id="auth-key-secret"
                  type={showSecret ? "text" : "password"}
                  value={draft.secret}
                  onChange={(e) => update({ secret: e.target.value })}
                  placeholder={existing?.secret ? tm("modal.leaveBlankToKeep") : undefined}
                  className="pr-10"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full px-3"
                  aria-label={showSecret ? t("psk.hideSecret") : t("psk.showSecret")}
                  onClick={() => setShowSecret(!showSecret)}
                >
                  {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <MultiValueInput
              id="auth-key-ids"
              label={tm("page.psk.identities")}
              values={draft.ids}
              onChange={(ids) => update({ ids })}
              draft={idDraft}
              onDraftChange={setIdDraft}
              placeholder={tm("modal.examplePlaceholder", { example: "@remote-id" })}
              disabled={loading}
            />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="auth-key-secret-type"><OptionalText label={t("psk.secretType")} /></Label>
                <NamedListSelect
                  id="auth-key-secret-type"
                  value={draft.secret_type}
                  names={capabilities?.features.ipsec.psk_secret_types || []}
                  onValueChange={(secret_type) => update({ secret_type })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              {!isPpk && (
                <div className="space-y-2">
                  <Label htmlFor="auth-key-dhcp"><OptionalText label={t("psk.dhcpInterface")} /></Label>
                  <InterfaceMultiSelect
                    id="auth-key-dhcp"
                    values={draft.dhcp_interfaces}
                    onChange={(dhcp_interfaces) => update({ dhcp_interfaces })}
                    disabled={loading}
                  />
                </div>
              )}
            </div>
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : isPpk ? t("ppk.create") : t("psk.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
