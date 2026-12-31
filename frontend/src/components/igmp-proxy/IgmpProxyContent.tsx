"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Wifi,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Search,
  ArrowUpFromLine,
  ArrowDownToLine,
  Network,
} from "lucide-react";
import {
  igmpProxyService,
  type IgmpProxyCapabilities,
  IgmpProxyConfig,
  IgmpProxyInterface,
} from "@/lib/api/igmp-proxy";
import { IgmpProxySetupModal } from "./IgmpProxySetupModal";
import { IgmpProxyInterfaceModal } from "./IgmpProxyInterfaceModal";
import { igmpEffectiveRole } from "./igmp-proxy-form";
import type { IgmpToggle } from "@/lib/api/igmp-proxy-save-ops";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { caughtMessage } from "@/lib/api-error";
import { Loads } from "@/lib/overlapping-reads";

/**
 * A page action waiting for Cancel / Apply. For a toggle, `value` is the state it turns the
 * flag to; `remove` deletes all of `protocols igmp-proxy`; `deleteInterface` removes one interface.
 */
type PendingAction =
  | { kind: IgmpToggle; value: boolean }
  | { kind: "remove" }
  | { kind: "deleteInterface"; name: string };

export function IgmpProxyContent() {
  const t = useTranslations("igmpProxy");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.IGMP_PROXY);

  const [config, setConfig] = useState<IgmpProxyConfig | null>(null);
  const [capabilities, setCapabilities] = useState<IgmpProxyCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Page confirm dialog. The action stays set after close so the text does not change while it animates out.
  const [action, setAction] = useState<PendingAction | null>(null);
  const [actionOpen, setActionOpen] = useState(false);

  // Modal state. Each open bumps the modal's key so it mounts with fresh fields; the subject
  // (edited row) stays set after close so the dialog does not change while it animates out.
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupModalKey, setSetupModalKey] = useState(0);
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [interfaceModalKey, setInterfaceModalKey] = useState(0);
  const [editingInterface, setEditingInterface] = useState<IgmpProxyInterface | null>(null);

  const [loads] = useState(() => new Loads());
  // Every state update comes after the request, so the mount effect sets no state synchronously.
  const loadData = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    try {
      const [configData, capabilitiesData] = await Promise.all([
        igmpProxyService.getConfig(refresh),
        igmpProxyService.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(configData);
      setCapabilities(capabilitiesData);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("content.loadFailed")));
    } finally {
      if (!overtaken()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t, loads]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  /** Re-reads the device config without swapping the page (and any open dialog) for the spinner. */
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retryLoad = () => {
    setLoading(true);
    loadData();
  };

  // Stats
  const configured = !!config?.configured;
  const totalInterfaces = config?.interfaces.length ?? 0;
  // An interface with no role leaf is downstream on the router, so count it as one.
  const roles = (config?.interfaces ?? []).map((i) => igmpEffectiveRole(i.role));
  const upstreamCount = roles.filter((r) => r === "upstream").length;
  const downstreamCount = roles.filter((r) => r === "downstream").length;

  /** The label the table shows for a role; the search matches it as well as the CLI value. */
  const roleLabel = (role: string) => {
    if (role === "upstream") return t("upstream");
    if (role === "downstream") return t("downstream");
    if (role === "disabled") return tc("disabled");
    return role;
  };

  // Filtered interfaces. Write controls stay disabled while `refreshing`, so nothing acts on the stale rows.
  const query = searchQuery.trim().toLowerCase();
  const filteredInterfaces = (config?.interfaces ?? []).filter(
    (iface) =>
      !query ||
      iface.name.toLowerCase().includes(query) ||
      igmpEffectiveRole(iface.role).includes(query) ||
      roleLabel(igmpEffectiveRole(iface.role)).toLowerCase().includes(query) ||
      iface.alt_subnets.some((s) => s.includes(query)) ||
      iface.whitelists.some((w) => w.includes(query))
  );

  // ==========================================================================
  // Page action handlers
  // ==========================================================================

  const openToggle = (kind: IgmpToggle) => {
    if (!config?.configured || !hasWritePermission) return;
    const value = kind === "disable" ? !config.disabled : !config.disable_quickleave;
    setAction({ kind, value });
    setActionOpen(true);
  };

  const openRemove = () => {
    if (!config?.configured || !hasWritePermission) return;
    setAction({ kind: "remove" });
    setActionOpen(true);
  };

  const openDelete = (name: string) => {
    if (!hasWritePermission) return;
    setAction({ kind: "deleteInterface", name });
    setActionOpen(true);
  };

  const runAction = async (pending: PendingAction) => {
    if (pending.kind === "disable") {
      await igmpProxyService.setDisabled(pending.value);
    } else if (pending.kind === "quickleave") {
      await igmpProxyService.setDisableQuickleave(pending.value);
    } else if (pending.kind === "deleteInterface") {
      await igmpProxyService.deleteInterface(pending.name);
    } else {
      await igmpProxyService.deleteProxy();
    }
  };

  /** The dialog for a pending action; a failed commit keeps it open with the device error. */
  const actionDialog = (pending: PendingAction): PageConfirmAction => {
    const base = { run: () => runAction(pending), onSuccess: () => void reload() };
    if (pending.kind === "deleteInterface") {
      return {
        ...base,
        title: t("deleteModal.title"),
        description: t.rich("deleteModal.description", {
          name: pending.name,
          mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
        }),
        confirmLabel: t("deleteModal.title"),
        failedMessage: t("deleteModal.failed"),
        destructive: true,
      };
    }
    if (pending.kind === "remove") {
      return {
        ...base,
        title: t("confirm.title"),
        description: t("confirm.removeProxy"),
        confirmLabel: tc("apply"),
        failedMessage: t("content.removeFailed"),
        destructive: true,
      };
    }
    if (pending.kind === "disable") {
      return {
        ...base,
        title: t("confirm.title"),
        description: pending.value ? t("confirm.disableProxy") : t("confirm.enableProxy"),
        confirmLabel: tc("apply"),
        failedMessage: t("content.updateStatusFailed"),
      };
    }
    return {
      ...base,
      title: t("confirm.title"),
      description: pending.value ? t("confirm.disableQuickleave") : t("confirm.enableQuickleave"),
      confirmLabel: tc("apply"),
      failedMessage: t("content.updateQuickleaveFailed"),
    };
  };

  // ==========================================================================
  // Interface handlers
  // ==========================================================================

  const openSetup = () => {
    setSetupModalKey((k) => k + 1);
    setSetupModalOpen(true);
  };

  const openInterfaceModal = (iface: IgmpProxyInterface | null) => {
    setEditingInterface(iface);
    setInterfaceModalKey((k) => k + 1);
    setInterfaceModalOpen(true);
  };

  // Each handler resolves once the commit succeeds, so the dialog closes on the commit and the
  // refresh runs after it (write controls stay disabled while `refreshing`).
  const handleSetup = async (interfaces: IgmpProxyInterface[]) => {
    await igmpProxyService.setupInterfaces(interfaces);
    void reload();
  };

  const handleCreateInterface = async (iface: IgmpProxyInterface) => {
    await igmpProxyService.createInterface(iface);
    void reload();
  };

  const handleUpdateInterface = async (iface: IgmpProxyInterface) => {
    if (!editingInterface) return;
    await igmpProxyService.updateInterface(editingInterface, iface);
    void reload();
  };

  // ==========================================================================
  // Role badge helper
  // ==========================================================================

  const getRoleBadge = (role: string) => {
    switch (role) {
      case "upstream":
        return (
          <Badge variant="secondary" className="bg-blue-500/10 text-blue-600">
            <ArrowUpFromLine className="h-3 w-3 mr-1" />
            {roleLabel(role)}
          </Badge>
        );
      case "downstream":
        return (
          <Badge variant="secondary" className="bg-green-500/10 text-green-600">
            <ArrowDownToLine className="h-3 w-3 mr-1" />
            {roleLabel(role)}
          </Badge>
        );
      case "disabled":
        return (
          <Badge variant="secondary" className="bg-red-500/10 text-red-600">
            {roleLabel(role)}
          </Badge>
        );
      default:
        return <Badge variant="secondary">{roleLabel(role)}</Badge>;
    }
  };

  // ==========================================================================
  // Render
  // ==========================================================================

  if (loading) {
    return <PaneLoading />;
  }

  if (error && !config) {
    return <PaneLoadFailed message={error} onRetry={retryLoad} />;
  }

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
              <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {t("content.subtitle")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasWritePermission && config?.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={openRemove}
                  disabled={refreshing}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.removeProxy")}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={reload}
                disabled={refreshing}
              >
                <RefreshCw className={`h-4 w-4 mr-2${refreshing ? " animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Global Settings + Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {/* Proxy Status Toggle */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Checkbox
                      id="igmp-proxy-enabled"
                      checked={configured && !config?.disabled}
                      onCheckedChange={() => openToggle("disable")}
                      disabled={!hasWritePermission || refreshing || !configured}
                    />
                    <div className="min-w-0">
                      <label
                        htmlFor="igmp-proxy-enabled"
                        className="text-sm font-medium cursor-pointer"
                      >
                        {t("content.proxyEnabled")}
                      </label>
                      <p className="text-xs text-muted-foreground">
                        {!configured ? tc("notConfigured") : config?.disabled ? tc("disabled") : t("content.active")}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Quickleave Toggle */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Checkbox
                      id="igmp-quickleave"
                      checked={configured && !config?.disable_quickleave}
                      onCheckedChange={() => openToggle("quickleave")}
                      disabled={!hasWritePermission || refreshing || !configured}
                    />
                    <div className="min-w-0">
                      <label
                        htmlFor="igmp-quickleave"
                        className="text-sm font-medium cursor-pointer"
                      >
                        {t("content.quickleave")}
                      </label>
                      <p className="text-xs text-muted-foreground">
                        {!configured ? tc("notConfigured") : config?.disable_quickleave ? tc("disabled") : tc("enabled")}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Stats: Total Interfaces */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Network className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{totalInterfaces}</p>
                    <p className="text-xs text-muted-foreground">{t("content.statInterfaces")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Stats: Upstream */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <ArrowUpFromLine className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{upstreamCount}</p>
                    <p className="text-xs text-muted-foreground">{t("upstream")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Stats: Downstream */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <ArrowDownToLine className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{downstreamCount}</p>
                    <p className="text-xs text-muted-foreground">{t("downstream")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Interface List */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          {totalInterfaces > 0 && (
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3 flex-1 max-w-sm">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t("content.searchInterfaces")}
                    aria-label={t("content.searchInterfaces")}
                    className="pl-9"
                  />
                </div>
              </div>
              {hasWritePermission && (
                <Button
                  size="sm"
                  onClick={() => openInterfaceModal(null)}
                  disabled={refreshing}
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {tc("addInterface")}
                </Button>
              )}
            </div>
          )}

          {totalInterfaces === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Wifi className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground mb-2">
                  {t("content.noInterfaces")}
                </p>
                <p className="text-xs text-muted-foreground mb-4 text-center max-w-sm">
                  {t("content.noInterfacesHint")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={openSetup} disabled={refreshing}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("setupProxy")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : filteredInterfaces.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Search className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm text-muted-foreground">
                  {t("content.noMatch", { query: searchQuery })}
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <ScrollArea>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("interface")}</TableHead>
                      <TableHead>{tc("role")}</TableHead>
                      <TableHead>{t("content.colThreshold")}</TableHead>
                      <TableHead>{t("content.colAltSubnets")}</TableHead>
                      <TableHead>{t("content.colWhitelist")}</TableHead>
                      {hasWritePermission && (
                        <TableHead className="text-right">{tc("actions")}</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredInterfaces.map((iface) => (
                      <TableRow key={iface.name}>
                        <TableCell className="font-medium font-mono">
                          {iface.name}
                        </TableCell>
                        <TableCell>{getRoleBadge(igmpEffectiveRole(iface.role))}</TableCell>
                        <TableCell>
                          {iface.threshold != null ? (
                            <span className="font-mono">{iface.threshold}</span>
                          ) : (
                            <span className="text-muted-foreground">1</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {iface.alt_subnets.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {iface.alt_subnets.map((subnet) => (
                                <Badge
                                  key={subnet}
                                  variant="outline"
                                  className="text-xs font-mono"
                                >
                                  {subnet}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {iface.whitelists.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {iface.whitelists.map((wl) => (
                                <Badge
                                  key={wl}
                                  variant="outline"
                                  className="text-xs font-mono"
                                >
                                  {wl}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        {hasWritePermission && (
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                aria-label={tc("edit")}
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => openInterfaceModal(iface)}
                                disabled={refreshing}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                aria-label={tc("delete")}
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:text-destructive"
                                onClick={() => openDelete(iface.name)}
                                disabled={refreshing}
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

      {/* Modals */}
      {capabilities && (
        <IgmpProxySetupModal
          key={`setup-${setupModalKey}`}
          open={setupModalOpen}
          onOpenChange={setSetupModalOpen}
          onSubmit={handleSetup}
          ranges={capabilities.ranges}
        />
      )}

      {capabilities && (
        <IgmpProxyInterfaceModal
          key={`interface-${interfaceModalKey}`}
          open={interfaceModalOpen}
          onOpenChange={setInterfaceModalOpen}
          existingInterface={editingInterface}
          configuredInterfaces={config?.interfaces ?? []}
          onSubmit={editingInterface ? handleUpdateInterface : handleCreateInterface}
          roles={capabilities.values.role}
          ranges={capabilities.ranges}
        />
      )}

      <PageConfirmDialog
        open={actionOpen}
        onOpenChange={setActionOpen}
        action={action && actionDialog(action)}
      />
    </>
  );
}
