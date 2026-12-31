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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import {
  configSyncService,
  type ConfigSyncCapabilities,
  type ConfigSyncConfig,
} from "@/lib/api/config-sync";
import {
  configSyncProblem,
  draftFromConfig,
  withSectionChild,
  withWholeSection,
  type ConfigSyncDraft,
} from "@/lib/api/config-sync-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isFieldRange } from "@/lib/save-issue";
import { isSecretMaskProblem } from "@/lib/save-ops";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ConfigSyncConfig;
  capabilities: ConfigSyncCapabilities;
  onSuccess: () => void;
}

export function ConfigSyncModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("configSync");
  const tc = useTranslations("common");
  const tw = useTranslations("wireguard");
  const rangeLabels = {
    portRange: tc("port"),
    timeoutRange: t("modal.timeout"),
  };
  const [activeTab, setActiveTab] = useState<"connection" | "sections">("connection");
  const [draft, setDraft] = useState<ConfigSyncDraft>(() => draftFromConfig(config));
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const modeLabels: Record<string, string> = { load: t("modal.modeLoad"), set: t("modal.modeSet") };
  const tree = capabilities.features.sections.tree;
  const wholeSections = Object.keys(tree).filter((name) => tree[name].length === 0);
  const groupSections = Object.keys(tree).filter((name) => tree[name].length > 0);
  const keyStored = config.secondary.key !== null;

  const update = (patch: Partial<ConfigSyncDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const setSections = (next: (sections: Record<string, string[]>) => Record<string, string[]>) => {
    setDraft((prev) => ({ ...prev, sections: next(prev.sections) }));
    setError(null);
  };

  const toggleWhole = (name: string, on: boolean) =>
    setSections((sections) => withWholeSection(sections, name, on));

  const toggleChild = (name: string, child: string, on: boolean) =>
    setSections((sections) => withSectionChild(sections, name, child, on));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = configSyncProblem(config, draft, capabilities.ranges);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem) ? tc(issue.problem, { field: t("content.apiKey") })
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`problem.${issue.problem}`));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await configSyncService.saveConfig(config, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{config.configured ? t("modal.editTitle") : t("modal.configureTitle")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "connection" | "sections")}
          className="min-w-0"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="connection">{t("content.connection")}</TabsTrigger>
            <TabsTrigger value="sections">{t("content.syncSections")}</TabsTrigger>
          </TabsList>

          <fieldset disabled={saving} className="min-w-0">
            <TabsContent value="connection" className="mt-4 space-y-5">
              {/* Sync Mode */}
              <div className="space-y-2">
                <p className="text-sm font-medium" id="sync-mode">{t("modal.syncMode")}</p>
                <RadioGroup
                  aria-labelledby="sync-mode"
                  value={draft.mode}
                  onValueChange={(v) => update({ mode: v })}
                  className="flex gap-6"
                >
                  {capabilities.features.mode.values.map((value) => (
                    <div key={value} className="flex items-center space-x-2">
                      <RadioGroupItem value={value} id={`mode-${value}`} />
                      <Label htmlFor={`mode-${value}`} className="font-normal cursor-pointer">
                        {modeLabels[value] ?? value}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              <Separator />

              {/* Secondary Router */}
              <div className="space-y-4">
                <p className="text-sm font-medium">{t("modal.secondaryRouter")}</p>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="address" className="text-xs text-muted-foreground">{t("content.address")}</Label>
                    <Input
                      id="address"
                      value={draft.address}
                      onChange={(e) => update({ address: e.target.value })}
                      placeholder="192.168.1.2"
                    />
                  </div>

                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="apiKey" className="text-xs text-muted-foreground">{t("content.apiKey")}</Label>
                    <div className="relative">
                      <SecretInput
                        id="apiKey"
                        type={showKey ? "text" : "password"}
                        value={draft.key}
                        onChange={(e) => update({ key: e.target.value })}
                        placeholder={keyStored ? t("modal.apiKeyKeep") : t("modal.apiKeyPlaceholder")}
                        className="pr-10"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={showKey ? tw("keyVisibility.hide") : tw("keyVisibility.show")}
                        className="absolute right-0 top-0 h-full w-10"
                        onClick={() => setShowKey((v) => !v)}
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    </div>
                  </div>

                  <NumberField
                    id="port"
                    label={tc("port")}
                    value={draft.port}
                    onChange={(port) => update({ port })}
                    range={capabilities.ranges.port}
                    placeholder={tc("defaultPlaceholder", {
                      value: String(capabilities.features.secondary.port.default),
                    })}
                    className="space-y-1.5"
                    labelClassName="text-xs text-muted-foreground"
                  />

                  <NumberField
                    id="timeout"
                    label={t("modal.timeout")}
                    value={draft.timeout}
                    onChange={(timeout) => update({ timeout })}
                    range={capabilities.ranges.timeout}
                    placeholder={tc("defaultPlaceholder", {
                      value: String(capabilities.features.secondary.timeout.default),
                    })}
                    className="space-y-1.5"
                    labelClassName="text-xs text-muted-foreground"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="sections" className="mt-4 space-y-5">
              {/* Sections without children */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {t("modal.simpleSections")}
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {wholeSections.map((name) => (
                    <div key={name} className="flex items-center space-x-2">
                      <Checkbox
                        id={`sec-${name}`}
                        checked={name in draft.sections}
                        onCheckedChange={(v) => toggleWhole(name, !!v)}
                      />
                      <Label htmlFor={`sec-${name}`} className="font-normal cursor-pointer text-sm font-mono">
                        {name}
                      </Label>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sections with children: "all", or narrowed to the ticked children */}
              {groupSections.map((name) => (
                <div key={name} role="group" aria-labelledby={`sec-group-${name}`} className="space-y-2">
                  <Separator className="mb-5" />
                  <p id={`sec-group-${name}`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide font-mono">
                    {name}
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    <div className="flex items-center space-x-2 col-span-4">
                      <Checkbox
                        id={`sec-${name}`}
                        checked={draft.sections[name]?.length === 0}
                        onCheckedChange={(v) => toggleWhole(name, !!v)}
                      />
                      <Label htmlFor={`sec-${name}`} className="font-normal cursor-pointer text-sm">
                        {t("content.all")}
                      </Label>
                    </div>
                    {tree[name].map((child) => (
                      <div key={child} className="flex items-center space-x-2">
                        <Checkbox
                          id={`sec-${name}-${child}`}
                          checked={draft.sections[name]?.includes(child) ?? false}
                          onCheckedChange={(v) => toggleChild(name, child, !!v)}
                        />
                        <Label
                          htmlFor={`sec-${name}-${child}`}
                          className="font-normal cursor-pointer text-sm font-mono"
                        >
                          {child}
                        </Label>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </TabsContent>
          </fieldset>
        </Tabs>

        <FormErrorLine message={error} />

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
