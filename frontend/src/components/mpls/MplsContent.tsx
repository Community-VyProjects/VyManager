"use client";

import { useState, useEffect, useCallback, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  AlertTriangle,
  Box,
  Loader2,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Target,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  mplsService,
  type MplsCapabilities,
  type MplsConfig,
  type MplsLdpConfig,
  type MplsLdpInterface,
  type MplsLdpNeighbor,
} from "@/lib/api/mpls";
import { FAMILY_LABELS, MPLS_FAMILIES, mplsLdpInterfaceDeleteProblem } from "@/lib/api/mpls-save-ops";
import { accessListService } from "@/lib/api/access-list";
import { outOfRange } from "@/lib/api/ndp-proxy-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { showService, type InterfaceName } from "@/lib/api/show";
import { MplsErrorLine } from "./MplsFields";
import { MplsInterfaceModal } from "./MplsInterfaceModal";
import { MplsLdpFiltersSection, type MplsAccessListNames } from "./MplsLdpFiltersSection";
import { MplsLdpGeneralSection } from "./MplsLdpGeneralSection";
import { MplsLdpInterfaceModal } from "./MplsLdpInterfaceModal";
import { MplsLdpNeighborModal } from "./MplsLdpNeighborModal";
import { MplsLdpSetupModal } from "./MplsLdpSetupModal";
import { MplsLdpTargetedModal } from "./MplsLdpTargetedModal";
import { MplsParametersCard } from "./MplsParametersCard";

type Tab = "overview" | "ldp-interfaces" | "neighbors" | "ldp-general" | "filters" | "targeted";

/** The open modal and what it edits (null for Add); kept after close so the text does not flip while it animates out. */
type ModalState =
  | { kind: "none" }
  | { kind: "interface" }
  | { kind: "ldpInterface"; entry: MplsLdpInterface | null }
  | { kind: "neighbor"; entry: MplsLdpNeighbor | null }
  | { kind: "targeted" }
  | { kind: "setup" };

/** What the page-level confirm removes. */
type DeleteTarget =
  | { kind: "interface" | "ldpInterface" | "neighbor"; name: string }
  | { kind: "ldp" }
  | { kind: "mpls" };

export function MplsContent() {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.MPLS);

  const [config, setConfig] = useState<MplsConfig | null>(null);
  const [capabilities, setCapabilities] = useState<MplsCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("overview");

  const [interfaces, setInterfaces] = useState<InterfaceName[]>([]);
  const [interfacesLoading, setInterfacesLoading] = useState(true);
  const [interfacesError, setInterfacesError] = useState<string | null>(null);

  // Access-list names for the filter pickers, loaded once. A 403 stays silent
  // (the role may not read policy); any other failure is shown.
  const [accessListNames, setAccessListNames] = useState<MplsAccessListNames>({ ipv4: [], ipv6: [] });
  const [accessListsError, setAccessListsError] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState>({ kind: "none" });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>({ kind: "mpls" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Inline section saves running (parameters, LDP general, filters).
  const [sectionSaves, setSectionSaves] = useState(0);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([mplsService.getCapabilities(), mplsService.getConfig(refresh)]);
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        setError(thrownMessage(err, t("errors.loadConfig")));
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

  useEffect(() => {
    let active = true;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!active) return;
        setInterfaces([...res.interfaces].sort((a, b) => a.name.localeCompare(b.name)));
        setInterfacesError(null);
      })
      .catch((err) => {
        if (active) setInterfacesError(thrownMessage(err, t("errors.loadInterfaces")));
      })
      .finally(() => {
        if (active) setInterfacesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    let active = true;
    accessListService
      .getConfig()
      .then((res) => {
        if (!active) return;
        setAccessListNames({
          ipv4: res.ipv4_lists.map((list) => list.number),
          ipv6: res.ipv6_lists.map((list) => list.number),
        });
        setAccessListsError(null);
      })
      .catch((err) => {
        if (active && !isRefused(err)) setAccessListsError(thrownMessage(err, t("errors.loadAccessLists")));
      });
    return () => {
      active = false;
    };
  }, [t]);

  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const writeBusy = refreshing || deleteSaving || sectionSaves > 0;

  const onSectionSaving = (saving: boolean) => setSectionSaves((count) => count + (saving ? 1 : -1));

  const openModal = (next: ModalState) => {
    setModal(next);
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openDelete = (target: DeleteTarget) => {
    setDeleteTarget(target);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const handleDeleteOpenChange = (next: boolean) => {
    if (!next && deleteSaving) return;
    setDeleteOpen(next);
  };

  const deleteProblem =
    deleteTarget.kind === "ldpInterface" && config?.ldp
      ? mplsLdpInterfaceDeleteProblem(deleteTarget.name, config.ldp)
      : null;

  const runDelete = (target: DeleteTarget) => {
    switch (target.kind) {
      case "interface":
        return mplsService.deleteInterface(target.name);
      case "ldpInterface":
        return mplsService.deleteLdpInterface(target.name);
      case "neighbor":
        return mplsService.deleteLdpNeighbor(target.name);
      case "ldp":
        return mplsService.deleteLdp();
      case "mpls":
        return mplsService.deleteMpls();
    }
  };

  const deleteFailedKeys = {
    interface: "errors.removeInterface",
    ldpInterface: "errors.deleteLdpInterface",
    neighbor: "errors.deleteLdpNeighbor",
    ldp: "errors.removeLdp",
    mpls: "errors.deleteMpls",
  } as const;

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite || deleteProblem) return;
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      await runDelete(deleteTarget);
      setDeleteOpen(false);
      void reload();
    } catch (err) {
      setDeleteError(thrownMessage(err, t(deleteFailedKeys[deleteTarget.kind])));
    } finally {
      setDeleteSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const ranges = capabilities.ranges;
  // The LDP access-list6 leaves take a number in the served range, so only such lists are offered.
  const accessLists: MplsAccessListNames = {
    ipv4: accessListNames.ipv4,
    ipv6: accessListNames.ipv6.filter((name) => /^\d+$/.test(name) && !outOfRange(name, ranges.access_list)),
  };
  const ldp = config.ldp;
  const onSaved = () => void reload();

  const globalIfaceCount = config.interfaces.length;
  const ldpIfaceCount = ldp?.interfaces.length ?? 0;
  const neighborCount = ldp?.neighbors.length ?? 0;
  const targetedCount =
    (ldp?.targeted_neighbor_ipv4.addresses.length ?? 0) + (ldp?.targeted_neighbor_ipv6.addresses.length ?? 0);

  const deleteTitles: Record<DeleteTarget["kind"], string> = {
    interface: t("delete.interfaceTitle"),
    ldpInterface: t("delete.ldpInterfaceTitle"),
    neighbor: t("delete.neighborTitle"),
    ldp: t("header.removeLdp"),
    mpls: t("header.deleteMpls"),
  };

  /** The confirm button names the action: removing from MPLS/LDP, or deleting. */
  const deleteActions: Record<DeleteTarget["kind"], string> = {
    interface: tc("remove"),
    ldpInterface: tc("remove"),
    neighbor: tc("delete"),
    ldp: tc("remove"),
    mpls: tc("delete"),
  };

  const confirmItem = (chunks: ReactNode) => <span className="font-mono font-medium text-foreground">{chunks}</span>;
  const deleteText = (target: DeleteTarget): ReactNode => {
    switch (target.kind) {
      case "mpls":
        return t("delete.mplsConfirm");
      case "ldp":
        return t("delete.ldpConfirm");
      case "interface":
        return t.rich("delete.removeFromMpls", { name: target.name, item: confirmItem });
      case "ldpInterface":
        return t.rich("delete.removeFromLdp", { name: target.name, item: confirmItem });
      case "neighbor":
        return t.rich("delete.confirm", { name: target.name, item: confirmItem });
    }
  };

  const notSet = <span className="text-muted-foreground font-sans font-normal">{tc("notSet")}</span>;

  /** What every LDP tab shows while `protocols mpls ldp` is absent. */
  const ldpAbsent = (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
        <Network className="h-12 w-12 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">{t("overview.ldpNotConfigured")}</p>
        {hasWrite && (
          <Button size="sm" onClick={() => openModal({ kind: "setup" })} disabled={writeBusy}>
            <Plus className="h-4 w-4 mr-2" />
            {t("header.setupLdp")}
          </Button>
        )}
      </CardContent>
    </Card>
  );

  const rowActions = (label: string, onEdit: () => void, onDelete: () => void, deleteLabel: string) =>
    hasWrite ? (
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={label}
            title={label}
            onClick={onEdit}
            disabled={writeBusy}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive hover:text-destructive"
            aria-label={deleteLabel}
            title={deleteLabel}
            onClick={onDelete}
            disabled={writeBusy}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </TableCell>
    ) : null;

  const actionsHead = hasWrite ? <TableHead className="text-right">{tc("actions")}</TableHead> : null;

  const ldpInterfacesTab = (ldpConfig: MplsLdpConfig) => (
    <>
      {hasWrite && (
        <div className="flex justify-end mb-4">
          <Button size="sm" onClick={() => openModal({ kind: "ldpInterface", entry: null })} disabled={writeBusy}>
            <Plus className="h-4 w-4 mr-2" />
            {tc("addInterface")}
          </Button>
        </div>
      )}
      <Card>
        {ldpConfig.interfaces.length === 0 ? (
          <CardContent className="py-12 text-center text-sm text-muted-foreground">{t("ldpInterfaces.empty")}</CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("interface")}</TableHead>
                <TableHead>{t("ldpInterfaces.disableHello")}</TableHead>
                {actionsHead}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ldpConfig.interfaces.map((iface) => (
                <TableRow key={iface.name}>
                  <TableCell className="font-mono font-medium">{iface.name}</TableCell>
                  <TableCell>
                    {iface.disable_establish_hello ? (
                      <Badge variant="secondary" className="bg-yellow-500/10 text-yellow-600">
                        {t("overview.on")}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground text-sm">{t("overview.off")}</span>
                    )}
                  </TableCell>
                  {rowActions(
                    t("rowActions.edit", { name: iface.name }),
                    () => openModal({ kind: "ldpInterface", entry: iface }),
                    () => openDelete({ kind: "ldpInterface", name: iface.name }),
                    tc("removeValue", { value: iface.name }),
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );

  const neighborsTab = (ldpConfig: MplsLdpConfig) => (
    <>
      {hasWrite && (
        <div className="flex justify-end mb-4">
          <Button size="sm" onClick={() => openModal({ kind: "neighbor", entry: null })} disabled={writeBusy}>
            <Plus className="h-4 w-4 mr-2" />
            {t("neighbors.add")}
          </Button>
        </div>
      )}
      <Card>
        {ldpConfig.neighbors.length === 0 ? (
          <CardContent className="py-12 text-center text-sm text-muted-foreground">{t("neighbors.empty")}</CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("neighbors.peerAddress")}</TableHead>
                <TableHead>{t("neighbors.sessionHoldtime")}</TableHead>
                <TableHead>{t("neighbors.ttlSecurity")}</TableHead>
                <TableHead>{t("neighbors.password")}</TableHead>
                {actionsHead}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ldpConfig.neighbors.map((neighbor) => (
                <TableRow key={neighbor.address}>
                  <TableCell className="font-mono font-medium">{neighbor.address}</TableCell>
                  <TableCell className="font-mono text-sm">
                    {neighbor.session_holdtime ?? <span className="font-sans text-muted-foreground">{tc("default")}</span>}
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    {neighbor.ttl_security ?? <span className="font-sans text-muted-foreground">{tc("none")}</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {neighbor.password !== null ? (
                      <Badge variant="secondary">{t("neighbors.passwordSet")}</Badge>
                    ) : (
                      <span className="text-muted-foreground">{tc("none")}</span>
                    )}
                  </TableCell>
                  {rowActions(
                    t("rowActions.edit", { name: neighbor.address }),
                    () => openModal({ kind: "neighbor", entry: neighbor }),
                    () => openDelete({ kind: "neighbor", name: neighbor.address }),
                    t("rowActions.delete", { name: neighbor.address }),
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );

  const targetedTab = (ldpConfig: MplsLdpConfig) => (
    <>
      {hasWrite && (
        <div className="flex justify-end mb-4">
          <Button size="sm" variant="outline" onClick={() => openModal({ kind: "targeted" })} disabled={writeBusy}>
            <Settings2 className="h-4 w-4 mr-2" />
            {t("targeted.configure")}
          </Button>
        </div>
      )}
      <div className="space-y-4">
        {MPLS_FAMILIES.map((family) => {
          const entry = family === "ipv4" ? ldpConfig.targeted_neighbor_ipv4 : ldpConfig.targeted_neighbor_ipv6;
          const label = FAMILY_LABELS[family];
          return (
            <Card key={family}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{t("targeted.title", { family: label })}</CardTitle>
                  {entry.enable ? (
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">{tc("enabled")}</Badge>
                  ) : (
                    <Badge variant="secondary">{tc("disabled")}</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {entry.addresses.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {entry.addresses.map((addr) => (
                      <Badge key={addr} variant="outline" className="font-mono text-xs">{addr}</Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("targeted.noAddresses", { family: label })}</p>
                )}
                <dl className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{t("targeted.helloHoldtime")}</dt>
                  <dd className="font-mono">
                    {entry.hello_holdtime ?? <span className="font-sans text-muted-foreground">{tc("default")}</span>}
                  </dd>
                  <dt className="text-muted-foreground">{t("targeted.helloInterval")}</dt>
                  <dd className="font-mono">
                    {entry.hello_interval ?? <span className="font-sans text-muted-foreground">{tc("default")}</span>}
                  </dd>
                </dl>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );

  const stat = (icon: ReactNode, tone: string, value: number, label: string) => (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-md p-2 ${tone}`}>{icon}</div>
          <div>
            <p className="text-2xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-foreground">MPLS</h1>
                {!hasWrite && <Badge variant="secondary" className="text-xs">{tc("readOnly")}</Badge>}
              </div>
              <p className="text-sm text-muted-foreground mt-1">{t("header.subtitle")}</p>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && ldp === null && (
                <Button size="sm" onClick={() => openModal({ kind: "setup" })} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("header.setupLdp")}
                </Button>
              )}
              {hasWrite && ldp !== null && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete({ kind: "ldp" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("header.removeLdp")}
                </Button>
              )}
              {hasWrite && config.enabled && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete({ kind: "mpls" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("header.deleteMpls")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {[error, interfacesError, accessListsError].map(
            (message, index) =>
              message && (
                <div
                  key={index}
                  className="mb-4 flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
                >
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span className="whitespace-pre-wrap">{message}</span>
                </div>
              ),
          )}

          <div className="grid grid-cols-4 gap-4">
            {stat(<Box className="h-4 w-4 text-primary" />, "bg-primary/10", globalIfaceCount, t("stats.mplsInterfaces"))}
            {stat(<Network className="h-4 w-4 text-blue-500" />, "bg-blue-500/10", ldpIfaceCount, t("stats.ldpInterfaces"))}
            {stat(<Users className="h-4 w-4 text-green-500" />, "bg-green-500/10", neighborCount, t("stats.ldpNeighbors"))}
            {stat(<Target className="h-4 w-4 text-orange-500" />, "bg-orange-500/10", targetedCount, t("stats.targetedSessions"))}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as Tab)}>
            <TabsList className="mb-4">
              <TabsTrigger value="overview" disabled={sectionSaves > 0}>{t("tabs.overview")}</TabsTrigger>
              <TabsTrigger value="ldp-interfaces" disabled={sectionSaves > 0}>
                {t("stats.ldpInterfaces")}
                {ldpIfaceCount > 0 && <Badge variant="secondary" className="ml-2">{ldpIfaceCount}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="neighbors" disabled={sectionSaves > 0}>
                {t("tabs.neighbors")}
                {neighborCount > 0 && <Badge variant="secondary" className="ml-2">{neighborCount}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="ldp-general" disabled={sectionSaves > 0}>{t("tabs.ldpGeneral")}</TabsTrigger>
              <TabsTrigger value="filters" disabled={sectionSaves > 0}>{t("tabs.filters")}</TabsTrigger>
              <TabsTrigger value="targeted" disabled={sectionSaves > 0}>
                {t("tabs.targeted")}
                {targetedCount > 0 && <Badge variant="secondary" className="ml-2">{targetedCount}</Badge>}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" forceMount className="space-y-4 data-[state=inactive]:hidden">
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{t("overview.enabledInterfaces")}</CardTitle>
                    {hasWrite && (
                      <Button variant="ghost" size="sm" onClick={() => openModal({ kind: "interface" })} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-1" />
                        {tc("addInterface")}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2 min-h-[36px]">
                    {config.interfaces.map((iface) => (
                      <Badge key={iface} variant="secondary" className="gap-1 font-mono text-sm">
                        {iface}
                        {hasWrite && (
                          <button
                            type="button"
                            onClick={() => openDelete({ kind: "interface", name: iface })}
                            disabled={writeBusy}
                            className="ml-1 hover:text-destructive transition-colors disabled:opacity-50"
                            aria-label={tc("removeValue", { value: iface })}
                            title={tc("removeValue", { value: iface })}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </Badge>
                    ))}
                    {globalIfaceCount === 0 && (
                      <span className="text-sm text-muted-foreground">{t("overview.noInterfaces")}</span>
                    )}
                  </div>
                </CardContent>
              </Card>

              <MplsParametersCard
                parameters={config.parameters}
                ranges={ranges}
                hasWrite={hasWrite}
                busy={writeBusy}
                onSavingChange={onSectionSaving}
                onSaved={onSaved}
              />

              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{t("overview.ldpSummary")}</CardTitle>
                    {ldp && (
                      <Button variant="ghost" size="sm" onClick={() => setActiveTab("ldp-general")} disabled={sectionSaves > 0}>
                        {t("overview.configureLdp")}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  {ldp ? (
                    <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                      <dt className="text-muted-foreground">{t("general.routerId")}</dt>
                      <dd className="font-mono font-medium">{ldp.router_id ?? notSet}</dd>
                      <dt className="text-muted-foreground">{t("overview.transportIpv4")}</dt>
                      <dd className="font-mono font-medium">{ldp.discovery.transport_ipv4_address ?? notSet}</dd>
                      <dt className="text-muted-foreground">{t("overview.transportIpv6")}</dt>
                      <dd className="font-mono font-medium">{ldp.discovery.transport_ipv6_address ?? notSet}</dd>
                    </dl>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("overview.ldpNotConfigured")}</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="ldp-interfaces">{ldp ? ldpInterfacesTab(ldp) : ldpAbsent}</TabsContent>

            <TabsContent value="neighbors">{ldp ? neighborsTab(ldp) : ldpAbsent}</TabsContent>

            {/* Kept mounted while hidden, so an open edit and its device error survive a tab switch. */}
            <TabsContent value="ldp-general" forceMount className="data-[state=inactive]:hidden">
              {ldp ? (
                <MplsLdpGeneralSection
                  ldp={ldp}
                  ranges={ranges}
                  hasWrite={hasWrite}
                  busy={writeBusy}
                  onSavingChange={onSectionSaving}
                  onSaved={onSaved}
                />
              ) : (
                ldpAbsent
              )}
            </TabsContent>

            {/* Kept mounted while hidden, so an open edit and its device error survive a tab switch. */}
            <TabsContent value="filters" forceMount className="data-[state=inactive]:hidden">
              {ldp ? (
                <MplsLdpFiltersSection
                  ldp={ldp}
                  ranges={ranges}
                  accessLists={accessLists}
                  hasWrite={hasWrite}
                  busy={writeBusy}
                  onSavingChange={onSectionSaving}
                  onSaved={onSaved}
                />
              ) : (
                ldpAbsent
              )}
            </TabsContent>

            <TabsContent value="targeted">{ldp ? targetedTab(ldp) : ldpAbsent}</TabsContent>
          </Tabs>
        </div>
      </div>

      {modal.kind === "interface" && (
        <MplsInterfaceModal
          key={`interface-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          interfaces={interfaces}
          interfacesLoading={interfacesLoading}
          interfacesError={interfacesError}
          configured={config.interfaces}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "setup" && (
        <MplsLdpSetupModal
          key={`setup-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          interfaces={interfaces}
          interfacesLoading={interfacesLoading}
          interfacesError={interfacesError}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "ldpInterface" && ldp && (
        <MplsLdpInterfaceModal
          key={`ldp-interface-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          interfaces={interfaces}
          interfacesLoading={interfacesLoading}
          interfacesError={interfacesError}
          configured={ldp.interfaces.map((iface) => iface.name)}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "neighbor" && ldp && (
        <MplsLdpNeighborModal
          key={`neighbor-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingAddresses={ldp.neighbors.map((neighbor) => neighbor.address)}
          ranges={ranges}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "targeted" && ldp && (
        <MplsLdpTargetedModal
          key={`targeted-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          ldp={ldp}
          ranges={ranges}
          onSuccess={onSaved}
        />
      )}

      <AlertDialog open={deleteOpen} onOpenChange={handleDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTitles[deleteTarget.kind]}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteText(deleteTarget)}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <MplsErrorLine message={deleteProblem ? t(`problems.${deleteProblem.key}`, deleteProblem.values) : deleteError} />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteSaving || !!deleteProblem}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {deleteActions[deleteTarget.kind]}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
