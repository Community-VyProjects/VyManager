"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { RefreshCw, Plus, Pencil, Trash2, Zap } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  eventHandlerService,
  EventHandlerConfig,
  EventHandlerEntry,
} from "@/lib/api/event-handler";
import { caughtMessage } from "@/lib/api-error";
import { EventHandlerEventModal } from "./EventHandlerEventModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "deleteEvent"; name: string } | { kind: "removeService" };

export function EventHandlerContent() {
  const t = useTranslations("eventHandler");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.EVENT_HANDLER);

  const [config, setConfig] = useState<EventHandlerConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventModalKey, setEventModalKey] = useState(0);
  const [editingEvent, setEditingEvent] = useState<EventHandlerEntry | null>(null);

  // The action stays set after close so the dialog text does not change while it animates out.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const data = await eventHandlerService.getConfig(refresh);
        setConfig(data);
        setError(null);
      } catch (err) {
        setError(caughtMessage(err, t("content.loadFailed")));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const writeBusy = refreshing;

  const openEventModal = (event: EventHandlerEntry | null) => {
    setEditingEvent(event);
    setEventModalKey((key) => key + 1);
    setEventModalOpen(true);
  };

  const handleSubmitEvent = async (event: EventHandlerEntry) => {
    if (editingEvent) await eventHandlerService.updateEvent(editingEvent, event);
    else await eventHandlerService.createEvent(event);
    void reload();
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWritePermission) return;
    setConfirmSubject(subject);
    setConfirm(
      subject.kind === "deleteEvent"
        ? {
            title: t("delete.title"),
            description: t.rich("delete.description", {
              name: subject.name,
              mono: (chunks) => <span className="font-mono">{chunks}</span>,
            }),
            confirmLabel: tc("delete"),
            failedMessage: t("delete.failed"),
            destructive: true,
            run: () => eventHandlerService.deleteEvent(subject.name),
            onSuccess: () => void reload(),
          }
        : {
            title: t("remove.title"),
            description: t("remove.description"),
            confirmLabel: tc("apply"),
            failedMessage: t("remove.failed"),
            destructive: true,
            run: () => eventHandlerService.deleteService(),
            onSuccess: () => void reload(),
          },
    );
    setConfirmOpen(true);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <FormErrorLine message={error ?? t("content.loadFailed")} />
        <Button variant="outline" onClick={retry}>{tc("retry")}</Button>
      </div>
    );
  }

  const events = config.events;
  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "deleteEvent"
      ? events.some((ev) => ev.name === confirmSubject.name)
      : config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Zap className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {!hasWritePermission && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                  <Badge
                    variant={config.configured ? "default" : "secondary"}
                    className={config.configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}
                  >
                    {config.configured ? t("content.configured") : t("content.unconfigured")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWritePermission && (
                <Button size="sm" onClick={() => openEventModal(null)} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("content.addEvent")}
                </Button>
              )}
              {hasWritePermission && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "removeService" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.removeService")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Events table */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          {events.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Zap className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-2">{t("content.emptyTitle")}</p>
                <p className="text-xs text-muted-foreground mb-4">
                  {t("content.emptyHint")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openEventModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.addEvent")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <ScrollArea>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("content.colPattern")}</TableHead>
                      <TableHead>{t("content.colSyslogId")}</TableHead>
                      <TableHead>{t("content.colScriptPath")}</TableHead>
                      <TableHead>{t("content.colEnvVars")}</TableHead>
                      {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.map((ev) => (
                      <TableRow key={ev.name}>
                        <TableCell className="font-mono font-medium">{ev.name}</TableCell>
                        <TableCell>
                          {ev.filter.pattern ? (
                            <Badge variant="secondary" className="font-mono text-xs">{ev.filter.pattern}</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono">
                          {ev.filter.syslog_identifier ?? <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell className="font-mono max-w-[200px] truncate">
                          {ev.script.path ?? <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell>
                          {ev.script.environment.length > 0 ? (
                            <Badge variant="outline" className="text-xs">
                              {t("content.varCount", { count: ev.script.environment.length })}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        {hasWritePermission && (
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label={tc("edit")}
                                onClick={() => openEventModal(ev)}
                                disabled={writeBusy}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:text-destructive"
                                aria-label={tc("delete")}
                                onClick={() => openConfirm({ kind: "deleteEvent", name: ev.name })}
                                disabled={writeBusy}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            </Card>
          )}
        </div>
      </div>

      <EventHandlerEventModal
        key={eventModalKey}
        open={eventModalOpen}
        onOpenChange={setEventModalOpen}
        event={editingEvent}
        existingNames={events.map((ev) => ev.name)}
        onSubmit={handleSubmitEvent}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </>
  );
}
