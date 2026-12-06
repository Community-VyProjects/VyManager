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
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import {
  saltMinionService,
  type SaltMinionCapabilities,
  type SaltMinionConfig,
} from "@/lib/api/salt-minion";
import {
  draftFromConfig,
  saltMinionProblem,
  type SaltMinionDraft,
  type SaltMinionIntervalRange,
} from "@/lib/api/salt-minion-save-ops";
import type { ApiError } from "@/lib/types/api";

interface SaltMinionSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SaltMinionConfig;
  capabilities: SaltMinionCapabilities;
  intervalRange: SaltMinionIntervalRange;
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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SaltMinionDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = saltMinionProblem(draft, intervalRange);
    if (problem) {
      setError(t(`problem.${problem.key}`, problem.values));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await saltMinionService.updateSettings(config, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("settings.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[65vh] pr-4">
          <div className="space-y-6 py-1">
            <MultiValueInput
              label={t("settings.masterServers")}
              placeholder={t("settings.masterServersPlaceholder")}
              values={draft.masters}
              onChange={(masters) => update({ masters })}
            />

            <Separator />

            <div className="space-y-1.5">
              <Label htmlFor="sm-id" className="text-sm font-medium">
                {t("settings.minionId")}
              </Label>
              <Input
                id="sm-id"
                placeholder={t("settings.minionIdPlaceholder")}
                value={draft.id}
                onChange={(e) => update({ id: e.target.value })}
              />
            </div>

            <Separator />

            <div className="space-y-1.5">
              <Label htmlFor="sm-interval" className="text-sm font-medium">
                {t("settings.interval")}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="sm-interval"
                  type="number"
                  min={intervalRange.min}
                  max={intervalRange.max}
                  placeholder={t("settings.intervalPlaceholder", {
                    value: String(capabilities.features.interval.default),
                  })}
                  value={draft.interval}
                  onChange={(e) => update({ interval: e.target.value })}
                  className="w-40"
                />
                <span className="text-sm text-muted-foreground">{t("settings.minutes")}</span>
              </div>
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
                noneLabel={t("hash.defaultLabel", { value: capabilities.features.hash.default })}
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
                {t("settings.sourceInterface")}
              </Label>
              <InterfaceSelect
                id="sm-source-interface"
                value={draft.sourceInterface}
                onValueChange={(sourceInterface) => update({ sourceInterface })}
                noneOption={{ label: tc("none"), value: "" }}
              />
            </div>
          </div>
        </ScrollArea>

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
