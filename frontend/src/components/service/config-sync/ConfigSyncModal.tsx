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
import { ScrollArea } from "@/components/ui/scroll-area";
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
  type ConfigSyncDraft,
  type ConfigSyncRanges,
} from "@/lib/api/config-sync-save-ops";
import type { ApiError } from "@/lib/types/api";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ConfigSyncConfig;
  capabilities: ConfigSyncCapabilities;
  ranges: ConfigSyncRanges;
  onSuccess: () => void;
}

export function ConfigSyncModal({ open, onOpenChange, config, capabilities, ranges, onSuccess }: Props) {
  const t = useTranslations("configSync");
  const tc = useTranslations("common");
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

  const setSections = (change: (sections: Record<string, string[]>) => void) => {
    setDraft((prev) => {
      const sections = { ...prev.sections };
      change(sections);
      return { ...prev, sections };
    });
    setError(null);
  };

  /** A whole section, or "all" of a section with children: on syncs every child. */
  const toggleWhole = (name: string, on: boolean) =>
    setSections((sections) => {
      if (on) sections[name] = [];
      else delete sections[name];
    });

  /** One child narrows its section; unticking the last child stops syncing the section. */
  const toggleChild = (name: string, child: string, on: boolean) =>
    setSections((sections) => {
      const children = (sections[name] ?? []).filter((c) => c !== child);
      if (on) sections[name] = [...children, child];
      else if (children.length > 0) sections[name] = children;
      else delete sections[name];
    });

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = configSyncProblem(config, draft, ranges);
    if (problem) {
      setError("values" in problem ? t(`problem.${problem.key}`, problem.values) : t(`problem.${problem.key}`));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await configSyncService.saveConfig(config, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{config.configured ? t("modal.editTitle") : t("modal.configureTitle")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "connection" | "sections")}
          className="flex-1 flex flex-col min-h-0"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="connection">{t("modal.tabConnection")}</TabsTrigger>
            <TabsTrigger value="sections">{t("modal.tabSections")}</TabsTrigger>
          </TabsList>

          <TabsContent value="connection" className="flex-1 overflow-auto mt-4 space-y-5">
            {/* Sync Mode */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">{t("modal.syncMode")}</Label>
              <RadioGroup value={draft.mode} onValueChange={(v) => update({ mode: v })} className="flex gap-6">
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
              <Label className="text-sm font-medium">{t("modal.secondaryRouter")}</Label>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2">
                  <Label htmlFor="address" className="text-xs text-muted-foreground">{t("modal.address")}</Label>
                  <Input
                    id="address"
                    value={draft.address}
                    onChange={(e) => update({ address: e.target.value })}
                    placeholder="192.168.1.2"
                  />
                </div>

                <div className="space-y-1.5 col-span-2">
                  <Label htmlFor="apiKey" className="text-xs text-muted-foreground">{t("modal.apiKey")}</Label>
                  <div className="relative">
                    <Input
                      id="apiKey"
                      type={showKey ? "text" : "password"}
                      autoComplete="new-password"
                      value={draft.key}
                      onChange={(e) => update({ key: e.target.value })}
                      placeholder={keyStored ? t("modal.apiKeyKeep") : t("modal.apiKeyPlaceholder")}
                      className="pr-10"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-0 top-0 h-full w-10"
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="port" className="text-xs text-muted-foreground">{t("modal.port")}</Label>
                  <Input
                    id="port"
                    type="number"
                    value={draft.port}
                    onChange={(e) => update({ port: e.target.value })}
                    placeholder={t("modal.defaultValue", {
                      value: String(capabilities.features.secondary.port.default),
                    })}
                    min={ranges.port.min}
                    max={ranges.port.max}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="timeout" className="text-xs text-muted-foreground">{t("modal.timeout")}</Label>
                  <Input
                    id="timeout"
                    type="number"
                    value={draft.timeout}
                    onChange={(e) => update({ timeout: e.target.value })}
                    placeholder={t("modal.defaultValue", {
                      value: String(capabilities.features.secondary.timeout.default),
                    })}
                    min={ranges.timeout.min}
                    max={ranges.timeout.max}
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="sections" className="flex-1 min-h-0 mt-4">
            <ScrollArea className="h-[420px] pr-3">
              <div className="space-y-5">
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
                  <div key={name} className="space-y-2">
                    <Separator className="mb-5" />
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide font-mono">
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
              </div>
            </ScrollArea>
          </TabsContent>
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
