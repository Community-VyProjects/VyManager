"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { SecretInput } from "@/components/ui/secret-input";
import { UserPlus, Edit2 } from "lucide-react";
import { systemSettingsService, type LoginUser, type SystemCapabilities } from "@/lib/api/system-settings";
import { loginUserValues, type LoginUserValues } from "@/lib/api/system-save-ops";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { isSecretMaskProblem, secretMaskProblem } from "@/lib/save-ops";
import { changedNumberIssue } from "@/lib/save-issue";
import { useSettingsSave } from "./EditableCard";
import { userLeafIssue, userProblem } from "./login-form";
import { OptionalText } from "@/components/ui/optional-text";

const HOME_EXAMPLE = "/home/admin";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = create mode */
  user: LoginUser | null;
  /** Configured user names, refused on create (an Add would merge into the user). */
  existingNames: string[];
  capabilities: SystemCapabilities;
  /** Configured operator groups, the only ones the commit takes. */
  groupNames: string[];
  onSuccess: () => Promise<void>;
}

/** The page passes a fresh `key` on every open, so the fields seed from the props. */
export function UserModal({ open, onOpenChange, user, existingNames, capabilities, groupNames, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!user;
  const [username, setUsername] = useState(user?.username ?? "");
  const before = loginUserValues(user);
  const [draft, setDraft] = useState<LoginUserValues>(before);
  const [confirmPassword, setConfirmPassword] = useState("");
  // A principal typed but not yet added with "+" or Enter.
  const [principalDraft, setPrincipalDraft] = useState("");
  const { busy: loading, run } = useSettingsSave(onSuccess);
  const [error, setError] = useState<string | null>(null);

  const { ranges, versioned_nodes: nodes } = capabilities;
  const { password, encrypted } = draft;
  const update = (patch: Partial<LoginUserValues>) => setDraft((current) => ({ ...current, ...patch }));
  const editPrincipals = listEditor(() => setError(null));
  // A stored group stays listed when it is not among the configured ones.
  const groupChoices = [...new Set([...groupNames, ...before.operatorGroups])];
  const toggleGroup = (name: string, checked: boolean) =>
    update({ operatorGroups: checked ? [...draft.operatorGroups, name] : draft.operatorGroups.filter((group) => group !== name) });

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = username.trim();
    const problem = userProblem({ username, password, confirmPassword, encrypted }, isEdit ? null : existingNames, capabilities.password_hashes);
    if (problem) {
      if (problem === "exists") setError(tc("alreadyConfigured", { name }));
      else if (isSecretMaskProblem(problem)) setError(tc(problem, { field: tc("password") }));
      else setError(t(`userModal.${problem}`));
      return;
    }

    const mask = secretMaskProblem(before.otpKey, draft.otpKey);
    if (mask) {
      setError(tc(mask, { field: t("userModal.otpKey") }));
      return;
    }
    const bad = changedNumberIssue(before, draft, {
      otpRateLimit: ranges.login_otp_rate_limit,
      otpRateTime: ranges.login_otp_rate_time,
      otpWindowSize: ranges.login_otp_window_size,
    });
    if (bad) {
      const range = tc("rangeError", { field: t(`userModal.${bad.field}`), ...bad.params });
      setError(tc("rowError", { name: t("users.oneTimePassword"), error: range }));
      return;
    }
    const values: LoginUserValues = { ...draft, principals: withDraftValue(draft.principals, principalDraft) };
    const issue = userLeafIssue(before, values);
    if (issue) {
      setError(t(`userModal.${issue.problem}`, issue.params));
      return;
    }
    setDraft(values);
    setPrincipalDraft("");
    const send = () =>
      user ? systemSettingsService.updateUser(user, values) : systemSettingsService.createUser(name, values);
    if (await run(send, t("userModal.saved", { name: user?.username ?? name }), setError)) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? (
              <>
                <Edit2 className="h-5 w-5" />
                {t("userModal.editTitle", { name: user?.username ?? "" })}
              </>
            ) : (
              <>
                <UserPlus className="h-5 w-5" />
                {tc("addUser")}
              </>
            )}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Every field is locked while the save runs. */}
          <fieldset disabled={loading} className="space-y-4 min-w-0">
            <div className="space-y-2">
              <Label htmlFor="user-username">{tc("username")}</Label>
              <Input
                id="user-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isEdit}
                // eslint-disable-next-line vymanager/no-untranslated-text -- example username, typed literally
                placeholder="admin"
                autoComplete="off"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-fullname"><OptionalText label={t("users.fullName")} /></Label>
              <Input
                id="user-fullname"
                value={draft.fullName}
                onChange={(e) => update({ fullName: e.target.value })}
                placeholder={t("userModal.fullNamePlaceholder")}
                autoComplete="off"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-password">
                {isEdit ? t("userModal.newPassword") : <OptionalText label={tc("password")} />}
              </Label>
              <Input
                id="user-password"
                type={encrypted ? "text" : "password"}
                value={password}
                onChange={(e) => update({ password: e.target.value })}
                placeholder={encrypted ? "$6$..." : "••••••••"}
                autoComplete="new-password"
                className={encrypted ? "font-mono" : undefined}
              />
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id="user-password-encrypted"
                checked={encrypted}
                onCheckedChange={(v) => update({ encrypted: v === true })}
                disabled={loading}
              />
              <Label htmlFor="user-password-encrypted">{t("userModal.encryptedPassword")}</Label>
            </div>

            {password && !encrypted && (
              <div className="space-y-2">
                <Label htmlFor="user-confirm-password">{t("userModal.confirmPassword")}</Label>
                <Input
                  id="user-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="user-home"><OptionalText label={t("userModal.homeDirectory")} /></Label>
              <Input
                id="user-home"
                value={draft.homeDirectory}
                onChange={(e) => update({ homeDirectory: e.target.value })}
                placeholder={HOME_EXAMPLE}
                className="font-mono"
                autoComplete="off"
              />
            </div>

            <div role="group" aria-label={t("users.oneTimePassword")} className="space-y-4 rounded-md border p-3">
              <div className="space-y-2">
                <Label htmlFor="user-otp-key"><OptionalText label={t("userModal.otpKey")} /></Label>
                <SecretInput
                  id="user-otp-key"
                  value={draft.otpKey}
                  onChange={(e) => update({ otpKey: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NumberField
                  id="user-otp-rate-limit"
                  label={t("userModal.otpRateLimit")}
                  value={draft.otpRateLimit}
                  onChange={(otpRateLimit) => update({ otpRateLimit })}
                  range={ranges.login_otp_rate_limit}
                  optional
                />
                <NumberField
                  id="user-otp-rate-time"
                  label={t("userModal.otpRateTime")}
                  value={draft.otpRateTime}
                  onChange={(otpRateTime) => update({ otpRateTime })}
                  range={ranges.login_otp_rate_time}
                  optional
                />
                <NumberField
                  id="user-otp-window-size"
                  label={t("userModal.otpWindowSize")}
                  value={draft.otpWindowSize}
                  onChange={(otpWindowSize) => update({ otpWindowSize })}
                  range={ranges.login_otp_window_size}
                  optional
                />
              </div>
            </div>

            {nodes["login user authentication principal"] === true && (
              <MultiValueInput
                id="user-principals"
                label={t("users.principals")}
                optional
                values={draft.principals}
                onChange={editPrincipals((principals) => update({ principals }))}
                draft={principalDraft}
                onDraftChange={editPrincipals(setPrincipalDraft)}
                disabled={loading}
              />
            )}

            {nodes["login user operator"] === true && (
              <div role="group" aria-labelledby="user-operator-groups" className="space-y-2">
                <p id="user-operator-groups" className="text-sm font-medium leading-none"><OptionalText label={t("users.operatorGroups")} /></p>
                {groupChoices.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                    {groupChoices.map((name, i) => (
                      <div key={name} className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          id={`user-operator-group-${i}`}
                          checked={draft.operatorGroups.includes(name)}
                          onCheckedChange={(checked) => toggleGroup(name, checked === true)}
                          disabled={loading}
                        />
                        <Label htmlFor={`user-operator-group-${i}`} className="min-w-0 break-all font-mono text-sm">{name}</Label>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("operatorGroups.empty")}</p>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Checkbox
                id="user-disabled"
                checked={draft.disabled}
                onCheckedChange={(v) => update({ disabled: v === true })}
                disabled={loading}
              />
              <Label htmlFor="user-disabled">{t("userModal.disableUser")}</Label>
            </div>
          </fieldset>

          <FormErrorLine message={error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? tc("saving") : isEdit ? tc("saveChanges") : t("userModal.createUser")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
