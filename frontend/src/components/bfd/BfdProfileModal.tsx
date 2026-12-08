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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AlertCircle, Loader2 } from "lucide-react";
import { thrownMessage } from "@/lib/api-error";
import type { BfdCapabilities, BfdProfile } from "@/lib/api/bfd";
import { bfdProfileFields, bfdProfileProblem, type BfdProfileFields } from "@/lib/api/bfd-save-ops";
import { BfdNumberField, BfdTimerInputs } from "./BfdTimerInputs";
import { useBfdProblemText } from "./useBfdProblemText";

interface BfdProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits the save; a rejection keeps the dialog open with the device error. */
  onSubmit: (fields: BfdProfileFields) => Promise<void>;
  existingProfile: BfdProfile | null;
  /** Every configured profile name (duplicate check). */
  profileNames: string[];
  capabilities: BfdCapabilities | null;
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
  const echoSupported = capabilities?.features.echo_mode.supported ?? false;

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
    const problem = bfdProfileProblem(existingProfile, fields, profileNames);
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
      setError(thrownMessage(err, t("errors.saveProfile")));
    } finally {
      setLoading(false);
    }
  };

  const check = (id: string, label: string, checked: boolean, onChange: (value: boolean) => void) => (
    <div className="flex items-center space-x-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
        disabled={loading}
      />
      <Label htmlFor={id} className="cursor-pointer">
        {label}
      </Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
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

        <ScrollArea className="flex-1 min-h-0 pr-4">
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
                {check("bfd-profile-shutdown", t("content.shutdown"), fields.shutdown, (shutdown) => patch({ shutdown }))}
                {check("bfd-profile-passive", t("form.passiveMode"), fields.passive, (passive) => patch({ passive }))}
                {echoSupported &&
                  check("bfd-profile-echo-mode", t("form.echoMode"), fields.echoMode, (echoMode) => patch({ echoMode }))}
              </div>
            </div>

            <BfdTimerInputs idPrefix="bfd-profile" fields={fields} onChange={patch} disabled={loading} />

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("form.advanced")}</h4>
              <BfdNumberField
                idPrefix="bfd-profile"
                field="minimumTtl"
                value={fields.minimumTtl}
                onChange={(minimumTtl) => patch({ minimumTtl })}
                disabled={loading}
              />
            </div>
          </div>
        </ScrollArea>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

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
