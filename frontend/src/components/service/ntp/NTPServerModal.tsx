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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { ntpService, type NTPCapabilities, type NTPConfig, type NTPServer } from "@/lib/api/ntp";
import {
  ntpServerProblem,
  serverDraftFromConfig,
  type NTPServerDraft,
  type NTPServerProblem,
} from "@/lib/api/ntp-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface NTPServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored server row; null adds one. */
  existing: NTPServer | null;
  /** The loaded servers (duplicate check) and service `ptp` (server PTP needs it). */
  config: Pick<NTPConfig, "servers" | "ptp">;
  capabilities: NTPCapabilities;
  onSuccess: () => void;
}

type FlagField = "pool" | "prefer" | "nts" | "noselect" | "interleave" | "ptp";

export function NTPServerModal({
  open,
  onOpenChange,
  existing,
  config,
  capabilities,
  onSuccess,
}: NTPServerModalProps) {
  const t = useTranslations("ntp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const features = capabilities.features;

  const [draft, setDraft] = useState<NTPServerDraft>(() => serverDraftFromConfig(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flags: { field: FlagField; label: string; shown: boolean }[] = [
    { field: "pool", label: t("field.pool"), shown: true },
    { field: "prefer", label: t("field.prefer"), shown: true },
    { field: "nts", label: t("field.nts"), shown: true },
    { field: "noselect", label: t("field.noSelect"), shown: true },
    { field: "interleave", label: t("field.interleave"), shown: features.server_interleave.supported },
    { field: "ptp", label: t("field.ptp"), shown: features.server_ptp.supported },
  ];

  const update = (patch: Partial<NTPServerDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const problemMessage = (issue: NTPServerProblem): string => {
    switch (issue.problem) {
      case "nameInvalid":
      case "nameExists":
        return t(`server.${issue.problem}`, issue.params);
      default:
        return t(`server.${issue.problem}`);
    }
  };

  const handleSubmit = async () => {
    const problem = ntpServerProblem(existing, draft, config, features);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await ntpService.saveServer(existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("server.editTitle") : t("server.addTitle")}</DialogTitle>
          <DialogDescription>
            {isEdit ? t("server.editDescription") : t("server.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="ntp-server-name">{tc("server")}</Label>
            <Input
              id="ntp-server-name"
              placeholder={t("server.namePlaceholder")}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              readOnly={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <Separator />

          <div className="space-y-3">
            <Label className="text-sm font-medium">{t("server.options")}</Label>
            <div className="grid grid-cols-2 gap-3">
              {flags
                .filter((flag) => flag.shown)
                .map((flag) => (
                  <div key={flag.field} className="flex items-center gap-2">
                    <Checkbox
                      id={`ntp-server-${flag.field}`}
                      checked={draft[flag.field]}
                      onCheckedChange={(checked) => update({ [flag.field]: checked === true })}
                    />
                    <Label htmlFor={`ntp-server-${flag.field}`} className="cursor-pointer">
                      {flag.label}
                    </Label>
                  </div>
                ))}
            </div>
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("addServer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
