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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";
import type { BfdCapabilities, BfdProfile } from "@/lib/api/bfd";
import { bfdProfileFields, bfdProfileProblem, type BfdProfileFields } from "@/lib/api/bfd-save-ops";
import { BfdCheck, BfdNumberField, BfdTimerInputs } from "./BfdTimerInputs";
import { useBfdProblemText } from "./useBfdProblemText";

interface BfdProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits the save; a rejection keeps the dialog open with the device error. */
  onSubmit: (fields: BfdProfileFields) => Promise<void>;
  existingProfile: BfdProfile | null;
  /** Every configured profile name (duplicate check). */
  profileNames: string[];
  capabilities: BfdCapabilities;
}

export function BfdProfileModal({
  open,
  onOpenChange,
  onSubmit,
  existingProfile,
  profileNames,
  capabilities,
}: BfdProfileModalProps) {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const isEditMode = existingProfile !== null;
  const echoSupported = capabilities.features.echo_mode.supported;

  // The page remounts this dialog on every open, so the draft starts from the loaded profile.
  const [fields, setFields] = useState<BfdProfileFields>(() => bfdProfileFields(existingProfile));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (next: Partial<BfdProfileFields>) => setFields((prev) => ({ ...prev, ...next }));
  const problemText = useBfdProblemText();

  const handleOpenChange = (next: boolean) => {
    // A close while the commit runs would drop its error.
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = bfdProfileProblem(existingProfile, fields, capabilities.ranges, profileNames);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(fields);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveProfile")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("profileModal.editTitle") : t("profileModal.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("profileModal.editDescription", { name: existingProfile.name })
              : t("profileModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          <div className="space-y-2">
            <Label htmlFor="bfd-profile-name">{t("content.profileName")}</Label>
            <Input
              id="bfd-profile-name"
              value={fields.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder={t("profileModal.namePlaceholder")}
              maxLength={32}
              disabled={isEditMode || loading}
              className={isEditMode ? "bg-muted" : ""}
            />
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-medium">{t("form.statusAndMode")}</h4>
            <div className="space-y-3 rounded-lg border p-3">
              <BfdCheck
                id="bfd-profile-shutdown"
                label={t("content.shutdown")}
                checked={fields.shutdown}
                onChange={(shutdown) => patch({ shutdown })}
                disabled={loading}
              />
              <BfdCheck
                id="bfd-profile-passive"
                label={t("form.passiveMode")}
                checked={fields.passive}
                onChange={(passive) => patch({ passive })}
                disabled={loading}
              />
              {echoSupported && (
                <BfdCheck
                  id="bfd-profile-echo-mode"
                  label={t("form.echoMode")}
                  checked={fields.echoMode}
                  onChange={(echoMode) => patch({ echoMode })}
                  disabled={loading}
                />
              )}
            </div>
          </div>

          <BfdTimerInputs idPrefix="bfd-profile" fields={fields} ranges={capabilities.ranges} onChange={patch} disabled={loading} />

          <div className="space-y-3">
            <h4 className="text-sm font-medium">{t("form.advanced")}</h4>
            <BfdNumberField
              idPrefix="bfd-profile"
              field="minimumTtl"
              ranges={capabilities.ranges}
              value={fields.minimumTtl}
              onChange={(minimumTtl) => patch({ minimumTtl })}
              disabled={loading}
            />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : tc("creating")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              t("profileModal.createProfile")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
