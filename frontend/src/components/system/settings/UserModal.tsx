"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { failedSaveMessage } from "./save-results";
import { UserPlus, Edit2 } from "lucide-react";
import { systemSettingsService, type LoginUser } from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = create mode */
  user: LoginUser | null;
  /** Configured user names, refused on create (an Add would merge into the user). */
  existingNames: string[];
  onSuccess: () => void;
}

/** The page passes a fresh `key` on every open, so the fields seed from the props. */
export function UserModal({ open, onOpenChange, user, existingNames, onSuccess }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const isEdit = !!user;
  const [username, setUsername] = useState(user?.username ?? "");
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [encrypted, setEncrypted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const name = username.trim();
    if (!isEdit && !name) {
      setError(t("userModal.usernameRequired"));
      return;
    }
    if (!isEdit && existingNames.includes(name)) {
      setError(t("userModal.usernameExists", { name }));
      return;
    }
    if (password && !encrypted && password !== confirmPassword) {
      setError(t("userModal.passwordMismatch"));
      return;
    }

    setLoading(true);
    try {
      const values = { fullName, password, encrypted };
      const result = user
        ? await systemSettingsService.updateUser(user, values)
        : await systemSettingsService.createUser(name, values);
      const refused = failedSaveMessage(result, tc("operationFailed"));
      if (refused) {
        setError(refused);
        return;
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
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
          <DialogDescription>
            {isEdit ? t("userModal.editDescription") : t("userModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <FormErrorLine message={error} />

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
            <Label htmlFor="user-fullname">{t("userModal.fullNameOptional")}</Label>
            <Input
              id="user-fullname"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("userModal.fullNamePlaceholder")}
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="user-password">
              {isEdit ? t("userModal.newPassword") : t("userModal.passwordOptional")}
            </Label>
            <Input
              id="user-password"
              type={encrypted ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={encrypted ? "$6$..." : "••••••••"}
              autoComplete="new-password"
              className={encrypted ? "font-mono" : undefined}
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="user-password-encrypted"
              checked={encrypted}
              onCheckedChange={(v) => setEncrypted(v === true)}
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
