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
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { tftpServerService, TFTPServerListenAddress } from "@/lib/api/tftp-server";
import {
  listenDraftFrom,
  listenProblem,
  normalizeListenDraft,
  type TFTPServerListenDraft,
} from "@/lib/api/tftp-server-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface TFTPServerListenAddressModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored listen address to edit, or null to add one. */
  existing: TFTPServerListenAddress | null;
  existingAddresses: string[];
  onSuccess: () => void;
}

export function TFTPServerListenAddressModal({
  open,
  onOpenChange,
  existing,
  existingAddresses,
  onSuccess,
}: TFTPServerListenAddressModalProps) {
  const t = useTranslations("tftpServer");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const [draft, setDraft] = useState<TFTPServerListenDraft>(() => listenDraftFrom(existing));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<TFTPServerListenDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = listenProblem(draft, isEdit ? [] : existingAddresses);
    if (problem) {
      setError(t(`listen.${problem.key}`, problem.values));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await tftpServerService.saveListenAddress(existing, normalizeListenDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("listen.editTitle") : t("listen.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("listen.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-4 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="tftp-listen-address">{t("listen.ipAddress")}</Label>
            <Input
              id="tftp-listen-address"
              placeholder={t("listen.ipAddressPlaceholder")}
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              disabled={isEdit || submitting}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tftp-listen-vrf">{tc("vrf")}</Label>
            <VrfSelect
              id="tftp-listen-vrf"
              value={draft.vrf}
              onValueChange={(vrf) => update({ vrf })}
              disabled={submitting}
              className="font-mono"
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
