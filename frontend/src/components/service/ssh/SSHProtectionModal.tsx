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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { sshService, type SSHCapabilities, type SSHConfig } from "@/lib/api/ssh";
import { sshProblem, type SSHRangeField, type SSHRanges } from "@/lib/api/ssh-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { useSSHProblemMessage } from "./ssh-form";

interface SSHProtectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SSHConfig;
  capabilities: SSHCapabilities;
  ranges: SSHRanges;
  onSuccess: () => void;
}

export function SSHProtectionModal({
  open,
  onOpenChange,
  config,
  capabilities,
  ranges,
  onSuccess,
}: SSHProtectionModalProps) {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const problemMessage = useSSHProblemMessage();
  const defaults = capabilities.defaults;

  const [disableHostValidation, setDisableHostValidation] = useState(config.disable_host_validation);
  const [dpEnabled, setDpEnabled] = useState(config.dynamic_protection.enabled);
  const [allowFrom, setAllowFrom] = useState<string[]>(config.dynamic_protection.allow_from);
  const [allowFromDraft, setAllowFromDraft] = useState("");
  const [blockTime, setBlockTime] = useState(config.dynamic_protection.block_time ?? "");
  const [detectTime, setDetectTime] = useState(config.dynamic_protection.detect_time ?? "");
  const [threshold, setThreshold] = useState(config.dynamic_protection.threshold ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const next: SSHConfig = {
      ...config,
      disable_host_validation: disableHostValidation,
      dynamic_protection: {
        enabled: dpEnabled,
        allow_from: withPendingValue(allowFrom, allowFromDraft, canonicalPrefix),
        block_time: blockTime,
        detect_time: detectTime,
        threshold,
      },
    };
    const problem = sshProblem(next, ranges);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await sshService.updateConfig(config, next, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("protection.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const numberField = (
    id: string,
    label: string,
    field: SSHRangeField,
    value: string,
    onChange: (value: string) => void,
  ) => (
    <NumberField
      id={id}
      className="space-y-1.5"
      labelClassName="text-xs font-medium"
      label={label}
      range={ranges[field]}
      placeholder={t("content.defaultValue", { value: defaults[field] ?? "" })}
      value={value}
      disabled={!dpEnabled}
      onChange={editList(onChange)}
    />
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("content.protection")}</DialogTitle>
          <DialogDescription>{t("protection.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <div className="flex items-center gap-3">
            <Checkbox
              id="ssh-disable-host-validation"
              checked={disableHostValidation}
              onCheckedChange={(checked) => editList(setDisableHostValidation)(checked === true)}
            />
            <Label htmlFor="ssh-disable-host-validation" className="cursor-pointer">
              {t("protection.disableHostValidation")}
            </Label>
          </div>

          <Separator />

          <div className="flex items-center gap-3">
            <Checkbox
              id="ssh-dynamic-protection"
              checked={dpEnabled}
              onCheckedChange={(checked) => editList(setDpEnabled)(checked === true)}
            />
            <Label htmlFor="ssh-dynamic-protection" className="cursor-pointer">
              {t("protection.enableDynamic")}
            </Label>
          </div>

          <div className="space-y-4 pl-7">
            <MultiValueInput
              id="ssh-allow-from"
              label={t("content.allowFrom")}
              placeholder={t("protection.allowFromPlaceholder")}
              values={allowFrom}
              onChange={editList(setAllowFrom)}
              draft={allowFromDraft}
              onDraftChange={editList(setAllowFromDraft)}
              compareKey={canonicalPrefix}
              addLabel={tc("addValue", { label: t("content.allowFrom") })}
              removeLabel={(value) => tc("removeValue", { value })}
              disabled={!dpEnabled}
            />
            <div className="grid grid-cols-3 gap-4">
              {numberField("ssh-dp-threshold", t("content.threshold"), "dynamic_protection_threshold", threshold, setThreshold)}
              {numberField("ssh-dp-block-time", t("protection.blockTimeSeconds"), "dynamic_protection_block_time", blockTime, setBlockTime)}
              {numberField("ssh-dp-detect-time", t("protection.detectTimeSeconds"), "dynamic_protection_detect_time", detectTime, setDetectTime)}
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
