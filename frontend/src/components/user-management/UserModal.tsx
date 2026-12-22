"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { SiteRole, type UserListItem } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import {
  PASSWORD_MIN,
  emptyUserDraft,
  siteRoleHintKey,
  submitUserCreate,
  submitUserUpdate,
  userDraftFrom,
  validateUserCreate,
  validateUserShared,
  type UserDraft,
} from "./user-form";

interface UserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /** The user to edit, or null to create one. The tab mounts the dialog anew per open. */
  existing?: UserListItem | null;
}

export function UserModal({ open, onOpenChange, onSuccess, existing }: UserModalProps) {
  const t = useTranslations("userManagement");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const [draft, setDraft] = useState<UserDraft>(() => (existing ? userDraftFrom(existing) : emptyUserDraft()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (fields: Partial<UserDraft>) => setDraft((d) => ({ ...d, ...fields }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const validationError = isEdit ? validateUserShared(draft) : validateUserCreate(draft);
    if (validationError) {
      setError(t(validationError, { min: PASSWORD_MIN }));
      return;
    }

    const write = modalWriteKind(existing ? { name: existing.id } : null);
    setLoading(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        await submitUserUpdate(existing, draft);
      } else {
        await submitUserCreate(draft);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, isEdit ? t("form.updateFailed") : t("form.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("form.editDescription")
              : t("form.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={loading} className="min-w-0 space-y-4">
            <FormErrorLine message={error} />

            <div className="space-y-2">
              <Label htmlFor="user-name">
                {tc("name")} <span className="text-muted-foreground text-xs">({tc("optional")})</span>
              </Label>
              <Input
                id="user-name"
                placeholder={t("form.namePlaceholder")}
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-email">{t("form.email")}</Label>
              <Input
                id="user-email"
                type="email"
                placeholder="john@example.com"
                value={draft.email}
                onChange={(e) => patch({ email: e.target.value })}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-site-role">{t("form.siteRole")}</Label>
              <Select
                value={draft.siteRole}
                onValueChange={(value) => patch({ siteRole: value as SiteRole })}
                disabled={loading}
              >
                <SelectTrigger id="user-site-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SiteRole.ADMIN}>{t("roles.admin")}</SelectItem>
                  <SelectItem value={SiteRole.VIEWER}>{t("roles.viewer")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t(siteRoleHintKey(draft.siteRole))}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-password">
                {isEdit ? t("form.newPassword") : tc("password")}
              </Label>
              <Input
                id="user-password"
                type="password"
                autoComplete="new-password"
                value={draft.password}
                onChange={(e) => patch({ password: e.target.value })}
                required={!isEdit}
              />
              <p className="text-xs text-muted-foreground">{t("form.passwordHint", { min: PASSWORD_MIN })}</p>
            </div>

            {(!isEdit || draft.password) && (
              <div className="space-y-2">
                <Label htmlFor="user-confirm-password">
                  {isEdit ? t("form.confirmNewPassword") : t("form.confirmPassword")}
                </Label>
                <Input
                  id="user-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={draft.confirmPassword}
                  onChange={(e) => patch({ confirmPassword: e.target.value })}
                  required
                />
              </div>
            )}
          </fieldset>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={loading}
            >
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {loading
                ? isEdit
                  ? t("form.updating")
                  : tc("creating")
                : isEdit
                  ? t("form.updateSubmit")
                  : t("form.createTitle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
