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
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { ipsecService, IPSecProfile, IPSecCapabilities } from "@/lib/api/ipsec";
import { IPSEC_PSK, profileProblem, type ProfileDraft } from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface ProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities | null;
  ikeGroups: string[];
  espGroups: string[];
  existingProfile: IPSecProfile | null;
  /** Configured profile names; Add rejects them. */
  profileNames: string[];
}

/** A profile binds tunnel interfaces only. */
const TUNNEL_PREFIX = "tun";

/** Mounted with a fresh key on every open, so the fields start from the profile on screen. */
export function ProfileModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  ikeGroups,
  espGroups,
  existingProfile,
  profileNames,
}: ProfileModalProps) {
  const t = useTranslations("ipsec");
  const tc = useTranslations("common");
  const isEdit = !!existingProfile;
  // The PSK is required in PSK mode, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<ProfileDraft>(() => ({
    name: existingProfile?.name || "",
    disabled: !!existingProfile?.disabled,
    ike_group: existingProfile?.ike_group || "",
    esp_group: existingProfile?.esp_group || "",
    auth_mode: existingProfile?.auth_mode || "",
    psk: "",
    bind_tunnels: existingProfile?.bind_tunnels || [],
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<ProfileDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = profileProblem(existingProfile, draft, profileNames);
    if (issue) {
      const { problem, params } = issue;
      switch (problem) {
        case "nameExists": setError(tc("alreadyConfigured", { name: params.name })); break;
        case "nameInvalid": setError(t("modal.connectionNameInvalid", params)); break;
        case "ikeGroupRequired": setError(t("modal.ikeGroupRequired")); break;
        case "espGroupRequired": setError(t("modal.espGroupRequired")); break;
        case "secretIsMask":
        case "secretContainsMask": setError(tc(problem, { field: t("modal.preSharedKey") })); break;
        case "pskRequired": setError(t("modal.pskRequired")); break;
        default: setError(t(`profileModal.${problem}`, params));
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.saveProfile(existingProfile, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("profileModal.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {isEdit ? t("profileModal.titleEdit") : t("profileModal.titleCreate")}
          </DialogTitle>
          <DialogDescription>{t("profileModal.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="profile-name">{tc("name")}</Label>
              <Input
                id="profile-name"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder={t("modal.examplePlaceholder", { example: "dmvpn" })}
                disabled={isEdit}
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="profile-disable" checked={draft.disabled} onCheckedChange={(c) => update({ disabled: c === true })} />
              <Label htmlFor="profile-disable" className="cursor-pointer text-sm">{tc("disabled")}</Label>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="profile-ike-group">{t("page.ikeGroup")}</Label>
                <NamedListSelect
                  id="profile-ike-group"
                  value={draft.ike_group}
                  names={ikeGroups}
                  onValueChange={(ike_group) => update({ ike_group })}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="profile-esp-group">{t("page.espGroup")}</Label>
                <NamedListSelect
                  id="profile-esp-group"
                  value={draft.esp_group}
                  names={espGroups}
                  onValueChange={(esp_group) => update({ esp_group })}
                  disabled={loading}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="profile-auth-mode">{t("modal.authMode")}</Label>
                <NamedListSelect
                  id="profile-auth-mode"
                  value={draft.auth_mode}
                  names={capabilities?.features.profiles.auth_modes || []}
                  onValueChange={(auth_mode) => update({ auth_mode })}
                  disabled={loading}
                />
              </div>
              {draft.auth_mode === IPSEC_PSK && (
                <div className="space-y-2">
                  <Label htmlFor="profile-psk">{t("modal.preSharedKey")}</Label>
                  <SecretInput
                    id="profile-psk"
                    value={draft.psk}
                    onChange={(e) => update({ psk: e.target.value })}
                    placeholder={existingProfile?.auth_psk ? t("modal.leaveBlankToKeep") : undefined}
                  />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="profile-bind-tunnels">{t("profileModal.bindTunnels")}</Label>
              <InterfaceMultiSelect
                id="profile-bind-tunnels"
                values={draft.bind_tunnels}
                onChange={(bind_tunnels) => update({ bind_tunnels })}
                filter={(iface) => iface.name.startsWith(TUNNEL_PREFIX)}
                disabled={loading}
              />
            </div>
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : tc("creating")}</> : isEdit ? tc("saveChanges") : t("profileModal.titleCreate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
