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
import type { PkiIssue } from "@/lib/api/pki-save-ops";
import { usePkiProblemText } from "./usePkiProblemText";

/** What every PKI dialog takes. The page remounts it per open, so it seeds its fields once. */
export interface PkiDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

/** One save of a PKI dialog: the check, the call, and closing only after the device took it. */
export function usePkiSave({ onOpenChange, onSuccess }: Pick<PkiDialogProps, "onOpenChange" | "onSuccess">) {
  const problemText = usePkiProblemText();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (problem: PkiIssue | null, call: () => Promise<unknown>, failed: string) => {
    if (problem) {
      setError(problemText(problem));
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

interface PkiFormDialogProps extends Pick<PkiDialogProps, "open" | "onOpenChange"> {
  icon: LucideIcon;
  title: string;
  description: string;
  submitLabel: string;
  savingLabel: string;
  submitDisabled?: boolean;
  saving: boolean;
  error: string | null;
  onSubmit: () => Promise<void>;
  children: ReactNode;
}

/**
 * The frame of every PKI dialog. While a save runs its fields are locked and it ignores a close,
 * so a failure is never lost. Radix selects inside need `disabled={saving}` of their own.
 */
export function PkiFormDialog({
  open,
  onOpenChange,
  icon: Icon,
  title,
  description,
  submitLabel,
  savingLabel,
  submitDisabled = false,
  saving,
  error,
  onSubmit,
  children,
}: PkiFormDialogProps) {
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
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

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
