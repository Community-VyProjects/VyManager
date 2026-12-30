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
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, User } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoELocalUser } from "@/lib/api/pppoe-server";
import { localUserProblem, type PPPoELocalUserDraft } from "@/lib/api/pppoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { OptionalText } from "@/components/ui/optional-text";

interface LocalUserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: PPPoECapabilities;
  existingUser: PPPoELocalUser | null;
  /** Configured usernames; Add rejects them. */
  configuredUsers: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the user on screen. */
export function LocalUserModal({ open, onOpenChange, onSuccess, capabilities, existingUser, configuredUsers }: LocalUserModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const rangeLabels = {
    rateDownloadRange: t("localUser.rateDownload"),
    rateUploadRange: t("localUser.rateUpload"),
  };
  const isEdit = !!existingUser;
  // The password is required, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<PPPoELocalUserDraft>(() => ({
    username: existingUser?.username || "",
    password: "",
    static_ip: existingUser?.static_ip || "",
    rate_download: existingUser?.rate_limit.download || "",
    rate_upload: existingUser?.rate_limit.upload || "",
    disabled: existingUser?.disabled || false,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<PPPoELocalUserDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = localUserProblem(existingUser, draft, capabilities.ranges, configuredUsers);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: tc("password") })
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`localUser.${issue.problem}`, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.saveLocalUser(existingUser, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("localUser.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5 text-primary" />
            {isEdit ? t("localUser.editTitle") : t("localUser.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("localUser.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pppoe-user-name">{tc("username")}</Label>
            <Input
              id="pppoe-user-name"
              value={draft.username}
              onChange={(e) => update({ username: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "user@example.com" })}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-user-password">{tc("password")}</Label>
            <SecretInput
              id="pppoe-user-password"
              value={draft.password}
              onChange={(e) => update({ password: e.target.value })}
              placeholder={existingUser?.password ? t("leaveBlankToKeep") : t("localUser.enterPassword")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-user-ip"><OptionalText label={t("localUser.staticIp")} /></Label>
            <Input
              id="pppoe-user-ip"
              value={draft.static_ip}
              onChange={(e) => update({ static_ip: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "192.168.100.10" })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="pppoe-user-down"
              label={t("localUser.rateDownload")}
              value={draft.rate_download}
              onChange={(rate_download) => update({ rate_download })}
              range={capabilities.ranges.rate_limit}
            />
            <NumberField
              id="pppoe-user-up"
              label={t("localUser.rateUpload")}
              value={draft.rate_upload}
              onChange={(rate_upload) => update({ rate_upload })}
              range={capabilities.ranges.rate_limit}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="user-disabled" checked={draft.disabled} onCheckedChange={(v) => update({ disabled: !!v })} />
            <Label htmlFor="user-disabled" className="cursor-pointer">{tc("disabled")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : tc("addUser")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
