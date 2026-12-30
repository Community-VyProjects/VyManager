"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2, type LucideIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { caughtMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/** What a form dialog tells its page. */
export interface FormDialogHandlers {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

/**
 * One save of a form dialog: the check, the call, and closing only after the device took it. The check's
 * issue is shown as the feature's `issueText` words it, a refused commit with the device's own text.
 */
export function useFormSave<Issue>({ onOpenChange, onSuccess }: FormDialogHandlers, issueText: (issue: Issue) => string) {
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `failed` is shown when the call fails without a text of its own. */
  const save = async (issue: Issue | null, call: () => Promise<unknown>, failed = tc("operationFailed")) => {
    if (issue) {
      setError(issueText(issue));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await call();
    } catch (err) {
      setError(caughtMessage(err, failed));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  return { saving, error, clearError: () => setError(null), save };
}

interface FormDialogProps {
  /** Left out by a dialog that is rendered only while open. */
  open?: boolean;
  onOpenChange: (open: boolean) => void;
  icon?: LucideIcon;
  title: string;
  description: string;
  submitLabel: string;
  /** Replaces `submitLabel` while a save runs. */
  savingLabel?: string;
  submitDisabled?: boolean;
  saving: boolean;
  error: string | null;
  /** A pick list that failed to load. */
  loadError?: string | null;
  onSubmit: () => Promise<void>;
  /** The width; `sm:max-w-lg` unless given. Without `sm:` it would not replace the base width. */
  className?: `sm:max-w-${string}`;
  children: ReactNode;
}

/**
 * The frame of a form dialog. While a save runs its fields are locked and it ignores a close, so a
 * failure is never lost. Radix selects inside need `disabled={saving}` of their own.
 */
export function FormDialog({
  open = true,
  onOpenChange,
  icon: Icon,
  title,
  description,
  submitLabel,
  savingLabel = submitLabel,
  submitDisabled = false,
  saving,
  error,
  loadError = null,
  onSubmit,
  className,
  children,
}: FormDialogProps) {
  const tc = useTranslations("common");

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={cn("max-h-[85vh] overflow-y-auto", className)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {Icon && <Icon className="h-5 w-5" />}
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={loadError} />

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            {children}
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving || submitDisabled}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? savingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
