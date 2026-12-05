"use client";

import { useState, useEffect, useCallback, type MouseEvent } from "react";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { RefreshCw, Plus, Pencil, Trash2, Loader2, Zap, AlertCircle } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  eventHandlerService,
  EventHandlerConfig,
  EventHandlerEntry,
} from "@/lib/api/event-handler";
import type { ApiError } from "@/lib/types/api";
import { EventHandlerEventModal } from "./EventHandlerEventModal";
import { DeleteEventModal } from "./DeleteEventModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingName, setDeletingName] = useState("");

  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const data = await eventHandlerService.getConfig(refresh);
        setConfig(data);
        setError(null);
      } catch (err) {
        setError((err as ApiError).message || t("content.loadFailed"));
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

  const writeBusy = refreshing || removeSaving;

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

  const handleDeleteEvent = async () => {
    await eventHandlerService.deleteEvent(deletingName);
    void reload();
  };

  const openRemove = () => {
    setRemoveError(null);
    setRemoveOpen(true);
  };

  const handleRemoveOpenChange = (next: boolean) => {
    if (!next && removeSaving) return;
    setRemoveOpen(next);
  };

  const handleRemove = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWritePermission) return;
    setRemoveSaving(true);
    setRemoveError(null);
    try {
      await eventHandlerService.deleteService();
      setRemoveOpen(false);
      void reload();
    } catch (err) {
      setRemoveError((err as ApiError).message || t("remove.failed"));
    } finally {
      setRemoveSaving(false);
    }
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
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>{tc("retry")}</Button>
      </div>
    );
  }

  const events = config.events;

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
                  onClick={openRemove}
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
            <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm whitespace-pre-wrap">
              {error}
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
                                onClick={() => {
                                  setDeletingName(ev.name);
                                  setDeleteOpen(true);
                                }}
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

      <DeleteEventModal
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        name={deletingName}
        onConfirm={handleDeleteEvent}
      />

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("remove.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("remove.description")}</AlertDialogDescription>
          </AlertDialogHeader>

          {removeError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{removeError}</p>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemove}
              disabled={removeSaving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("remove.apply")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
