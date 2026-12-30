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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Loader2, Plus, X } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { EventHandlerEntry } from "@/lib/api/event-handler";
import {
  draftFromEvent,
  envVarProblem,
  eventProblem,
  normalizeEventDraft,
  type EventDraft,
} from "@/lib/api/event-handler-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored event to edit, or null to add one. */
  event: EventHandlerEntry | null;
  /** Configured event names; a new event may not reuse one. */
  existingNames: string[];
  /** Commits the save; throws on a rejected commit so the dialog stays open. */
  onSubmit: (event: EventHandlerEntry) => Promise<void>;
}

/** Seeded from props on mount; the page remounts it with a new `key` on every open. */
export function EventHandlerEventModal({ open, onOpenChange, event, existingNames, onSubmit }: Props) {
  const t = useTranslations("eventHandler");
  const tc = useTranslations("common");
  const isEdit = !!event;

  const [draft, setDraft] = useState<EventDraft>(() => draftFromEvent(event));
  const [envNameDraft, setEnvNameDraft] = useState("");
  const [envValueDraft, setEnvValueDraft] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<EventDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const addEnvVar = () => {
    const problem = envVarProblem(draft.environment, envNameDraft);
    if (problem) {
      setError(t(`modal.${problem.key}`, problem.values));
      return;
    }
    update({ environment: [...draft.environment, { name: envNameDraft.trim(), value: envValueDraft }] });
    setEnvNameDraft("");
    setEnvValueDraft("");
  };

  const removeEnvVar = (envName: string) => {
    update({ environment: draft.environment.filter((env) => env.name !== envName) });
  };

  const handleSubmit = async () => {
    if (envNameDraft.trim() || envValueDraft) {
      setError(t("modal.envDraft"));
      return;
    }
    const problem = eventProblem(draft, isEdit ? null : existingNames);
    if (problem) {
      setError(t(`modal.${problem.key}`, problem.values));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(normalizeEventDraft(draft));
      onOpenChange(false);
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("modal.editTitle") : t("content.addEvent")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="event-name">{tc("name")}</Label>
            <Input
              id="event-name"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={t("modal.namePlaceholder")}
              disabled={isEdit}
              className={isEdit ? "bg-muted font-mono" : "font-mono"}
            />
          </div>

          <Tabs defaultValue="filter">
            <TabsList className="w-full">
              <TabsTrigger value="filter" className="flex-1">{t("modal.tabFilter")}</TabsTrigger>
              <TabsTrigger value="script" className="flex-1">{t("modal.tabScript")}</TabsTrigger>
              <TabsTrigger value="environment" className="flex-1">{t("modal.tabEnvironment")}</TabsTrigger>
            </TabsList>

            <TabsContent value="filter">
              <ScrollArea className="h-64 pr-4">
                <div className="space-y-4 py-2">
                  <div className="space-y-2">
                    <Label htmlFor="filter-pattern">{t("modal.pattern")}</Label>
                    <Input
                      id="filter-pattern"
                      value={draft.pattern}
                      onChange={(e) => update({ pattern: e.target.value })}
                      placeholder={t("modal.patternPlaceholder")}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="filter-syslog-id">{t("modal.syslogId")}</Label>
                    <Input
                      id="filter-syslog-id"
                      value={draft.syslogIdentifier}
                      onChange={(e) => update({ syslogIdentifier: e.target.value })}
                      placeholder={t("modal.syslogIdPlaceholder")}
                      className="font-mono"
                    />
                  </div>
                </div>
              </ScrollArea>
            </TabsContent>

            <TabsContent value="script">
              <ScrollArea className="h-64 pr-4">
                <div className="space-y-4 py-2">
                  <div className="space-y-2">
                    <Label htmlFor="script-path">{t("modal.path")}</Label>
                    <Input
                      id="script-path"
                      value={draft.path}
                      onChange={(e) => update({ path: e.target.value })}
                      placeholder={t("modal.pathPlaceholder")}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="script-args">{t("modal.arguments")}</Label>
                    <Input
                      id="script-args"
                      value={draft.arguments}
                      onChange={(e) => update({ arguments: e.target.value })}
                      placeholder={t("modal.argumentsPlaceholder")}
                      className="font-mono"
                    />
                  </div>
                </div>
              </ScrollArea>
            </TabsContent>

            <TabsContent value="environment">
              <ScrollArea className="h-64 pr-4">
                <div className="space-y-4 py-2">
                  {draft.environment.length > 0 && (
                    <div className="space-y-2">
                      {draft.environment.map((env) => (
                        <div key={env.name} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                          <span className="font-mono font-medium flex-shrink-0">{env.name}</span>
                          <span className="text-muted-foreground">→</span>
                          <span className="font-mono flex-1 truncate">{env.value}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeEnvVar(env.name)}
                            aria-label={tc("delete")}
                            className="h-7 w-7 text-muted-foreground hover:text-destructive flex-shrink-0"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="space-y-2">
                    <p className="text-sm font-medium">{t("modal.addVariable")}</p>
                    <div className="flex gap-2">
                      <Input
                        aria-label={t("modal.variableName")}
                        value={envNameDraft}
                        onChange={(e) => {
                          setEnvNameDraft(e.target.value);
                          setError(null);
                        }}
                        placeholder={tc("shown.name")}
                        className="font-mono flex-1"
                        onKeyDown={(e) => e.key === "Enter" && addEnvVar()}
                      />
                      <Input
                        aria-label={t("modal.variableValue")}
                        value={envValueDraft}
                        onChange={(e) => {
                          setEnvValueDraft(e.target.value);
                          setError(null);
                        }}
                        placeholder={t("modal.valuePlaceholder")}
                        className="font-mono flex-1"
                        onKeyDown={(e) => e.key === "Enter" && addEnvVar()}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={addEnvVar}
                        disabled={!envNameDraft.trim()}
                        aria-label={t("modal.addVariable")}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : t("modal.adding")}
              </>
            ) : isEdit ? tc("saveChanges") : t("content.addEvent")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
