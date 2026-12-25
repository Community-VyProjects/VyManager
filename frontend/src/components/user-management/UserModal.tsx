"use client";

import { useState, type FormEvent, type ReactNode } from "react";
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
import { Loader2, Lock } from "lucide-react";
import { SiteRole, type UserListItem } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  buildUserUpdate,
  changeTouchesCaller,
  emptyUserDraft,
  saveRefusalKey,
  siteRoleHintKey,
  siteRoleLocked,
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
  /** Who is signed in. */
  callerId: string | null;
  /** Called after a save changed what the caller's own session holds. */
  onCallerChanged: () => void;
}

const muted = (chunks: ReactNode) => <span className="text-muted-foreground text-xs">{chunks}</span>;

export function UserModal({ open, onOpenChange, onSuccess, existing, callerId, onCallerChanged }: UserModalProps) {
  const t = useTranslations("userManagement");
  const isEdit = modalIsEdit(existing);
  const [busy, setBusy] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };

  const handleSaved = () => {
    onSuccess();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
          <DialogDescription>{isEdit ? t("form.editDescription") : t("form.createDescription")}</DialogDescription>
        </DialogHeader>

        {/* What is typed lives in the form below, which is gone once the dialog has closed. */}
        <UserForm
          existing={existing ?? null}
          callerId={callerId}
          onCallerChanged={onCallerChanged}
          onSaved={handleSaved}
          onCancel={() => handleOpenChange(false)}
          onBusyChange={setBusy}
        />
      </DialogContent>
    </Dialog>
  );
}

interface UserFormProps {
  existing: UserListItem | null;
  callerId: string | null;
  onCallerChanged: () => void;
  onSaved: () => void;
  onCancel: () => void;
  /** Reported when a save starts and when it ends, so the dialog does not close meanwhile. */
  onBusyChange: (busy: boolean) => void;
}

function UserForm({ existing, callerId, onCallerChanged, onSaved, onCancel, onBusyChange }: UserFormProps) {
  const t = useTranslations("userManagement");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  // The SSO group mapping sets this user's site role on every login: it is not edited here.
  const roleLocked = siteRoleLocked(existing);
  const [draft, setDraft] = useState<UserDraft>(() => (existing ? userDraftFrom(existing) : emptyUserDraft()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (fields: Partial<UserDraft>) => setDraft((current) => ({ ...current, ...fields }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    const validationError = existing ? validateUserShared(draft, existing.email) : validateUserCreate(draft);
    if (validationError) {
      setError(t(validationError, { min: PASSWORD_MIN, max: PASSWORD_MAX }));
      return;
    }

    const write = modalWriteKind(existing ? { name: existing.id } : null);
    setSaving(true);
    onBusyChange(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        await submitUserUpdate(existing, draft);
      } else {
        await submitUserCreate(draft);
      }
    } catch (err) {
      const refusal = saveRefusalKey(err);
      setError(refusal ? t(refusal) : answeredMessage(err, isEdit ? t("form.updateFailed") : t("form.createFailed")));
      return;
    } finally {
      setSaving(false);
      onBusyChange(false);
    }
    // The save succeeded. An edit of the caller's own account changes what their session holds.
    if (existing && changeTouchesCaller(existing.id, callerId, buildUserUpdate(existing, draft))) onCallerChanged();
    onSaved();
  };

  return (
    // The validators own the messages: the browser's own checks would show its text, in its language.
    <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <FormErrorLine message={error} />

        <div className="space-y-2">
          <Label htmlFor="user-name">{tc.rich("optionalField", { label: tc("name"), muted })}</Label>
          <Input
            id="user-name"
            placeholder={t("form.namePlaceholder")}
            value={draft.name}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="user-email">{t("form.email")}</Label>
          <Input
            id="user-email"
            type="email"
            value={draft.email}
            onChange={(event) => patch({ email: event.target.value })}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="user-site-role">{t("form.siteRole")}</Label>
          <Select
            value={draft.siteRole}
            onValueChange={(value) => patch({ siteRole: value as SiteRole })}
            disabled={saving || roleLocked}
          >
            <SelectTrigger id="user-site-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SiteRole.ADMIN}>{t("roles.admin")}</SelectItem>
              <SelectItem value={SiteRole.VIEWER}>{t("roles.viewer")}</SelectItem>
            </SelectContent>
          </Select>
          {roleLocked ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" />
              {t("access.siteRoleSso")}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t(siteRoleHintKey(draft.siteRole))}</p>
          )}
        </div>

        {/* A password is set on create only: the backend changes one through the reset flow. */}
        {!isEdit && (
          <>
            <div className="space-y-2">
              <Label htmlFor="user-password">{tc("password")}</Label>
              <Input
                id="user-password"
                type="password"
                autoComplete="new-password"
                value={draft.password}
                onChange={(event) => patch({ password: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">{t("form.passwordHint", { min: PASSWORD_MIN })}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-confirm-password">{t("form.confirmPassword")}</Label>
              <Input
                id="user-confirm-password"
                type="password"
                autoComplete="new-password"
                value={draft.confirmPassword}
                onChange={(event) => patch({ confirmPassword: event.target.value })}
              />
            </div>
          </>
        )}
      </fieldset>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {saving
            ? isEdit
              ? t("form.updating")
              : tc("creating")
            : isEdit
              ? t("form.updateSubmit")
              : t("form.createTitle")}
        </Button>
      </DialogFooter>
    </form>
  );
}
