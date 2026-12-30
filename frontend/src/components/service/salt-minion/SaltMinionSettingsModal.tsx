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
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import {
  saltMinionService,
  type SaltMinionCapabilities,
  type SaltMinionConfig,
} from "@/lib/api/salt-minion";
import {
  draftFromConfig,
  saltMinionProblem,
  type SaltMinionDraft,
} from "@/lib/api/salt-minion-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { canonicalAddress } from "@/lib/validators/ip-address";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";

interface SaltMinionSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SaltMinionConfig;
  capabilities: SaltMinionCapabilities;
  intervalRange: NumberRange;
  onSuccess: () => void;
}

export function SaltMinionSettingsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  intervalRange,
  onSuccess,
}: SaltMinionSettingsModalProps) {
  const t = useTranslations("saltMinion");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<SaltMinionDraft>(() => draftFromConfig(config));
  // A master typed into the add box but not added is saved too.
  const [masterDraft, setMasterDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<SaltMinionDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    // Compared by the key the save check dedups masters by, so another spelling of a listed one adds nothing.
    const submitted: SaltMinionDraft = {
      ...draft,
      masters: withDraftValue(draft.masters, masterDraft, canonicalAddress),
    };
    const problem = saltMinionProblem(submitted, intervalRange);
    if (problem) {
      setError(problem.key === "intervalRange" ? tc("rangeError", { field: t("settings.interval"), ...problem.values }) : t(`problem.${problem.key}`, problem.values));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await saltMinionService.updateSettings(config, submitted);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("settings.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-6 py-1 min-w-0">
          <MultiValueInput
            label={t("settings.masterServers")}
            placeholder={t("settings.masterServersPlaceholder")}
            values={draft.masters}
            onChange={(masters) => update({ masters })}
            draft={masterDraft}
            onDraftChange={editList(setMasterDraft)}
            compareKey={canonicalAddress}
            disabled={submitting}
          />

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="sm-id" className="text-sm font-medium">
              {t("settings.minionId")}
            </Label>
            <Input
              id="sm-id"
              placeholder={tc("defaultPlaceholder", { value: t("content.hostname") })}
              value={draft.id}
              onChange={(e) => update({ id: e.target.value })}
            />
          </div>

          <Separator />

          <div className="flex items-end gap-2">
            <NumberField
              id="sm-interval"
              className="space-y-1.5"
              label={t("settings.interval")}
              range={intervalRange}
              placeholder={tc("defaultPlaceholder", {
                value: String(capabilities.features.interval.default),
              })}
              value={draft.interval}
              onChange={(interval) => update({ interval })}
              inputClassName="w-40"
            />
            <span className="pb-2 text-sm text-muted-foreground">{t("settings.minutes")}</span>
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="sm-hash" className="text-sm font-medium">
              {t("settings.hash")}
            </Label>
            <NamedListSelect
              id="sm-hash"
              value={draft.hash}
              names={capabilities.features.hash.values || []}
              onValueChange={(hash) => update({ hash })}
              noneLabel={tc("defaultPlaceholder", { value: capabilities.features.hash.default })}
              disabled={submitting}
            />
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="sm-master-key" className="text-sm font-medium">
              {t("settings.masterKeyUrl")}
            </Label>
            <Input
              id="sm-master-key"
              placeholder="https://..."
              value={draft.masterKey}
              onChange={(e) => update({ masterKey: e.target.value })}
            />
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="sm-source-interface" className="text-sm font-medium">
              {tc("sourceInterface")}
            </Label>
            <InterfaceSelect
              id="sm-source-interface"
              value={draft.sourceInterface}
              onValueChange={(sourceInterface) => update({ sourceInterface })}
              noneOption={{ label: tc("none"), value: "" }}
              disabled={submitting}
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
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
