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
import { Loader2, Users } from "lucide-react";
import { l2tpService, L2TPCapabilities, L2TPLocalUser } from "@/lib/api/l2tp";
import { localUserProblem, type L2TPLocalUserDraft } from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface LocalUserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: L2TPCapabilities;
  existingUser: L2TPLocalUser | null;
  /** Configured usernames; Add rejects them. */
  configuredUsers: string[];
}

/** Mounted with a fresh key on every open, so the fields start from the user on screen. */
export function LocalUserModal({ open, onOpenChange, onSuccess, capabilities, existingUser, configuredUsers }: LocalUserModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const rangeLabels = {
    rateDownloadRange: t("user.rateDownload"),
    rateUploadRange: t("user.rateUpload"),
  };
  const isEdit = !!existingUser;
  // The password is required, so it loads blank: blank keeps the stored one.
  const [draft, setDraft] = useState<L2TPLocalUserDraft>(() => ({
    username: existingUser?.username || "",
    password: "",
    static_ip: existingUser?.static_ip || "",
    rate_download: existingUser?.rate_limit.download || "",
    rate_upload: existingUser?.rate_limit.upload || "",
    disabled: existingUser?.disabled || false,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<L2TPLocalUserDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = localUserProblem(existingUser, draft, capabilities.ranges, configuredUsers);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: tc("password") })
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`user.${issue.problem}`, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.saveLocalUser(existingUser, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("user.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {isEdit ? t("user.titleEdit") : t("user.titleAdd")}
          </DialogTitle>
          <DialogDescription>{t("user.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="l2tp-user-name">{tc("username")}</Label>
            <Input
              id="l2tp-user-name"
              value={draft.username}
              onChange={(e) => update({ username: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "user1" })}
              disabled={isEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-user-password">{tc("password")}</Label>
            <SecretInput
              id="l2tp-user-password"
              value={draft.password}
              onChange={(e) => update({ password: e.target.value })}
              placeholder={existingUser?.password ? t("leaveBlankToKeep") : t("user.enterPassword")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-user-ip">{t("user.staticIp")}</Label>
            <Input
              id="l2tp-user-ip"
              value={draft.static_ip}
              onChange={(e) => update({ static_ip: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "10.255.0.10" })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="l2tp-user-down"
              label={t("user.rateDownload")}
              value={draft.rate_download}
              onChange={(rate_download) => update({ rate_download })}
              range={capabilities.ranges.rate_limit}
            />
            <NumberField
              id="l2tp-user-up"
              label={t("user.rateUpload")}
              value={draft.rate_upload}
              onChange={(rate_upload) => update({ rate_upload })}
              range={capabilities.ranges.rate_limit}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-user-disabled" checked={draft.disabled} onCheckedChange={(v) => update({ disabled: !!v })} />
            <Label htmlFor="l2tp-user-disabled" className="cursor-pointer">{tc("disabled")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : tc("addUser")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
