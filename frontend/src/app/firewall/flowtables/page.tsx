"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  Zap,
  MoreHorizontal,
  Pencil,
  Trash2,
  Cpu,
  HardDrive,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  flowtablesService,
  type Flowtable,
  type FlowtablesConfigResponse,
  type FlowtablesCapabilities,
} from "@/lib/api/firewall-flowtables";
import { cn } from "@/lib/utils";
import { FlowtableModal } from "@/components/firewall/FlowtableModal";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredRun, caughtMessage } from "@/lib/api-error";

function FlowtablesScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("firewallFlowtables");
  const tc = useTranslations("common");
  // Data state
  const [config, setConfig] = useState<FlowtablesConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<FlowtablesCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** A failed first load replaces the list; a failed re-read is a line above it. */
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal states
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingFlowtable, setEditingFlowtable] = useState<Flowtable | null>(null);
  // The delete confirm; its action is built from the subject each render.
  const [confirmSubject, setConfirmSubject] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  /** Config and offload values load together; either failing shows the error. */
  const loadData = useCallback(async (refresh: boolean) => {
    try {
      const [data, caps] = await Promise.all([
        flowtablesService.getConfig(refresh),
        flowtablesService.getCapabilities(),
      ]);
      setConfig(data);
      setCapabilities(caps);
      setError(null);
    } catch (err) {
      setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  /** Re-read from the device without swapping the list for the spinner. */
  const reload = async () => {
    setRefreshing(true);
    await loadData(true);
    setRefreshing(false);
  };

  const flowtables = config?.flowtables || [];

  const openCreate = () => {
    if (!hasWrite) return;
    setCreateModalOpen(true);
  };

  const openEdit = (flowtable: Flowtable) => {
    if (!hasWrite) return;
    setEditingFlowtable(flowtable);
  };

  const openConfirm = (name: string) => {
    if (!hasWrite) return;
    setConfirmSubject(name);
    setConfirmOpen(true);
  };

  const pageConfirm = (name: string): PageConfirmAction => ({
    title: t("delete.title"),
    description: t("delete.question", { name }),
    confirmLabel: tc("delete"),
    failedMessage: t("delete.failed"),
    destructive: true,
    run: answeredRun(() => flowtablesService.deleteFlowtable(name), t("delete.failed")),
    onSuccess: () => void reload(),
  });

  // The page stays mounted across a reload: a flowtable the reload dropped closes the confirm.
  const subjectPresent = flowtables.some((ft) => ft.name === confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // Filter flowtables based on search
  const filteredFlowtables = flowtables.filter((ft) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      ft.name.toLowerCase().includes(query) ||
      ft.description?.toLowerCase().includes(query) ||
      ft.interfaces.some((iface) => iface.toLowerCase().includes(query)) ||
      ft.offload?.toLowerCase().includes(query)
    );
  });

  const getOffloadIcon = (offload: string | null | undefined) => {
    if (offload === "hardware") {
      return <Cpu className="h-4 w-4" />;
    }
    return <HardDrive className="h-4 w-4" />;
  };

  const getOffloadBadgeClass = (offload: string | null | undefined) => {
    if (offload === "hardware") {
      return "bg-purple-500/10 text-purple-500 border-purple-500/20";
    }
    return "bg-blue-500/10 text-blue-500 border-blue-500/20";
  };

  if (loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="border-b border-border bg-card/50 px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Zap className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-foreground">{t("page.title")}</h1>
                <p className="text-sm text-muted-foreground">
                  {t("page.subtitle")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                onClick={() => void reload()}
                disabled={refreshing}
                aria-label={tc("refresh")}
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              </Button>
              {hasWrite && (
                <Button onClick={openCreate} disabled={!config || refreshing}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("createFlowtable")}
                </Button>
              )}
            </div>
          </div>

          {/* Search and Stats */}
          <div className="flex items-center gap-4 mt-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t("page.searchPlaceholder")}
                aria-label={t("page.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <div className="text-sm text-muted-foreground">
              {t("page.count", {
                count: filteredFlowtables.length,
              })}
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6 space-y-4">
          {config && <FormErrorLine message={error} />}
          {!config ? (
            <div className="flex items-center justify-center h-full">
              <Card className="border-destructive max-w-md">
                <CardContent className="flex items-center gap-4 py-8">
                  <AlertCircle className="h-8 w-8 text-destructive" />
                  <div className="flex-1">
                    <h3 className="font-semibold text-destructive">{t("page.errorTitle")}</h3>
                    <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">{error}</p>
                  </div>
                  <Button onClick={() => void reload()} variant="outline" disabled={refreshing}>
                    {tc("retry")}
                  </Button>
                </CardContent>
              </Card>
            </div>
          ) : filteredFlowtables.length === 0 ? (
            <div className="flex items-center justify-center h-full">
              <Card className="max-w-md">
                <CardContent className="flex flex-col items-center text-center py-12 px-8">
                  <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center mb-4">
                    <Zap className="h-8 w-8 text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground">
                    {searchQuery ? t("page.noMatching") : t("page.noConfigured")}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-2 mb-6">
                    {searchQuery
                      ? t("page.adjustSearch")
                      : t("page.emptyDescription")}
                  </p>
                  {!searchQuery && hasWrite && (
                    <Button onClick={openCreate} disabled={refreshing}>
                      <Plus className="h-4 w-4 mr-2" />
                      {t("page.createFirst")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[200px]">{tc("name")}</TableHead>
                    <TableHead className="w-[300px]">{tc("description")}</TableHead>
                    <TableHead>{t("interfaces")}</TableHead>
                    <TableHead className="w-[150px]">{t("offloadType")}</TableHead>
                    {hasWrite && (
                      <TableHead className="w-[100px] text-right">{tc("actions")}</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredFlowtables.map((ft) => (
                    <TableRow key={ft.name}>
                      <TableCell>
                        <span className="font-mono font-semibold text-foreground">{ft.name}</span>
                      </TableCell>
                      <TableCell>
                        {ft.description ? (
                          <span className="text-muted-foreground">{ft.description}</span>
                        ) : (
                          <span className="text-muted-foreground/50 italic">{t("page.noDescription")}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {ft.interfaces.length > 0 ? (
                            ft.interfaces.map((iface) => (
                              <Badge key={iface} variant="secondary" className="font-mono">
                                {iface}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-muted-foreground/50 italic">{t("page.noInterfaces")}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn("gap-1 capitalize", getOffloadBadgeClass(ft.offload))}
                        >
                          {getOffloadIcon(ft.offload)}
                          {ft.offload || tc("default")}
                        </Badge>
                      </TableCell>
                      {hasWrite && (
                        <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                disabled={refreshing}
                                aria-label={t("page.actionsFor", { name: ft.name })}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => openEdit(ft)}>
                                <Pencil className="h-4 w-4 mr-2" />
                                {tc("edit")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => openConfirm(ft.name)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                {tc("delete")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {hasWrite && capabilities && (createModalOpen || editingFlowtable) && (
        <FlowtableModal
          key={editingFlowtable?.name ?? ""}
          onOpenChange={(open) => {
            if (!open) {
              setCreateModalOpen(false);
              setEditingFlowtable(null);
            }
          }}
          onSuccess={() => void reload()}
          existingFlowtables={flowtables}
          existing={editingFlowtable}
          offloadTypes={capabilities.offload_types}
        />
      )}

      {hasWrite && (
        <PageConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          action={confirmSubject === null ? null : pageConfirm(confirmSubject)}
        />
      )}
    </AppLayout>
  );
}

export default function FlowtablesPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FIREWALL_FLOWTABLES} page={navTitle("Flowtables")}>
      {({ hasWrite }) => <FlowtablesScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}
