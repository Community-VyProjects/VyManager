"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";

/** What every load-balancing dialog takes. It is rendered only while open, so its form starts from the stored values each time. */
export interface LoadBalancingDialogProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

/**
 * The save of a load-balancing dialog: the check's issue (as `issueText` words it) or the refused commit
 * is shown, and nothing closes the dialog while it runs.
 */
export function useLoadBalancingSave<Issue>({ onOpenChange, onSuccess }: LoadBalancingDialogProps, issueText: (issue: Issue) => string) {
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (issue: Issue | null, send: () => Promise<unknown>) => {
    if (issue) {
      setError(issueText(issue));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await send();
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const close = (open: boolean) => {
    if (!loading) onOpenChange(open);
  };

  return { loading, error, setError, save, close };
}

/** The frame of a load-balancing dialog: its fields are locked while `loading`. */
export function LoadBalancingDialog({
  title, description, saveLabel, loading, error, loadError = null, close, onSave, children,
}: {
  title: string;
  description: string;
  saveLabel: string;
  loading: boolean;
  error: string | null;
  /** A pick list that failed to load. */
  loadError?: string | null;
  close: (open: boolean) => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const tc = useTranslations("common");
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={loadError} />

        <fieldset disabled={loading} className="min-w-0 space-y-5 py-2">
          {children}
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={onSave} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {saveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
