"use client";

import { useState, useEffect, useCallback, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Network,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  AlertCircle,
  AlertTriangle,
  Users,
  Layers,
  Eye,
  Send,
  Radio,
  Terminal,
  Globe,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  snmpService,
  SNMPConfig,
  SNMPCapabilities,
  SNMPListenAddress,
  SNMPCommunity,
  SNMPTrapTarget,
  SNMPScriptExtension,
  SNMPv3User,
  SNMPv3Group,
  SNMPv3View,
  SNMPv3TrapTarget,
  SNMPv3Credential,
} from "@/lib/api/snmp";
import { MASKED_SECRET, storedSecretMode } from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { SNMPGeneralSettingsModal } from "./SNMPGeneralSettingsModal";
import { SNMPListenAddressModal } from "./SNMPListenAddressModal";
import { SNMPCommunityModal } from "./SNMPCommunityModal";
import { SNMPTrapTargetModal } from "./SNMPTrapTargetModal";
import { SNMPScriptExtensionModal } from "./SNMPScriptExtensionModal";
import { SNMPv3UserModal } from "./SNMPv3UserModal";
import { SNMPv3GroupModal } from "./SNMPv3GroupModal";
import { SNMPv3ViewModal } from "./SNMPv3ViewModal";
import { SNMPv3TrapTargetModal } from "./SNMPv3TrapTargetModal";

type Tab = "general" | "communities" | "traps" | "v3" | "extensions";

/** The open modal and what it edits (null for Add); kept after close so the text does not flip while it animates out. */
type ModalState =
  | { kind: "none" }
  | { kind: "general" }
  | { kind: "listen"; entry: SNMPListenAddress | null }
  | { kind: "community"; entry: SNMPCommunity | null }
  | { kind: "trap"; entry: SNMPTrapTarget | null }
  | { kind: "extension"; entry: SNMPScriptExtension | null }
  | { kind: "user"; entry: SNMPv3User | null }
  | { kind: "group"; entry: SNMPv3Group | null }
  | { kind: "view"; entry: SNMPv3View | null }
  | { kind: "v3Trap"; entry: SNMPv3TrapTarget | null };

/** What the page-level confirm removes. */
type DeleteTarget =
  | { kind: "listen" | "community" | "trap" | "extension" | "user" | "group" | "view" | "v3Trap"; name: string }
  | { kind: "v3" }
  | { kind: "service" };

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

export function SNMPContent() {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SNMP);

  const [config, setConfig] = useState<SNMPConfig | null>(null);
  const [capabilities, setCapabilities] = useState<SNMPCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("general");

  const [modal, setModal] = useState<ModalState>({ kind: "none" });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>({ kind: "service" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([snmpService.getCapabilities(), snmpService.getConfig(refresh)]);
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        setError(thrownMessage(err, t("content.loadFailed")));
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

  const writeBusy = refreshing || deleteSaving;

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

  const runDelete = (target: DeleteTarget, cfg: SNMPConfig) => {
    switch (target.kind) {
      case "listen":
        return snmpService.deleteListenAddress(target.name);
      case "community":
        return snmpService.deleteCommunity(target.name);
      case "trap":
        return snmpService.deleteTrapTarget(target.name);
      case "extension":
        return snmpService.deleteScriptExtension(target.name, cfg.script_extensions);
      case "user":
        return snmpService.deleteV3User(target.name);
      case "group":
        return snmpService.deleteV3Group(target.name);
      case "view":
        return snmpService.deleteV3View(target.name);
      case "v3Trap":
        return snmpService.deleteV3TrapTarget(target.name);
      case "v3":
        return snmpService.deleteV3();
      case "service":
        return snmpService.deleteService();
    }
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite || !config) return;
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      await runDelete(deleteTarget, config);
      setDeleteOpen(false);
      void reload();
    } catch (err) {
      setDeleteError(thrownMessage(err, t("delete.failed")));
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

  const v3 = config.v3;
  const v3Caps = capabilities.features.v3;
  const groupNames = v3.groups.map((g) => g.name);
  const viewNames = v3.views.map((v) => v.name);
  const userNames = v3.users.map((u) => u.name);
  const onSaved = () => void reload();
  const accessLabels: Record<string, string> = { ro: t("values.ro"), rw: t("values.rw") };
  const seclevelLabels: Record<string, string> = {
    noauth: t("values.noauth"),
    auth: t("values.auth"),
    priv: t("values.priv"),
  };
  const typeLabels: Record<string, string> = { inform: t("values.inform"), trap: t("values.trap") };

  const deleteTitles: Record<DeleteTarget["kind"], string> = {
    listen: t("delete.listenTitle"),
    community: t("delete.communityTitle"),
    trap: t("delete.trapTitle"),
    extension: t("delete.extensionTitle"),
    user: t("delete.userTitle"),
    group: t("delete.groupTitle"),
    view: t("delete.viewTitle"),
    v3Trap: t("delete.v3TrapTitle"),
    v3: t("delete.v3Title"),
    service: t("delete.serviceTitle"),
  };

  const rowActions = (onEdit: () => void, onDelete: () => void) =>
    hasWrite ? (
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={tc("edit")}
            title={tc("edit")}
            onClick={onEdit}
            disabled={writeBusy}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-destructive hover:text-destructive"
            aria-label={tc("delete")}
            title={tc("delete")}
            onClick={onDelete}
            disabled={writeBusy}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </TableCell>
    ) : null;

  const actionsHead = hasWrite ? <TableHead className="w-[90px] text-right">{tc("actions")}</TableHead> : null;

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Network className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">SNMP</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                  <Badge
                    variant={config.configured ? "default" : "secondary"}
                    className={config.configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}
                  >
                    {config.configured ? t("content.configured") : t("content.unconfigured")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => openModal({ kind: "general" })} disabled={writeBusy}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("content.generalSettings")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete({ kind: "service" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.deleteService")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as Tab)} className="w-full">
            <TabsList>
              <TabsTrigger value="general">{t("content.tabs.general")}</TabsTrigger>
              <TabsTrigger value="communities">
                {t("content.tabs.communities")}
                {config.communities.length > 0 && (
                  <Badge variant="secondary" className="ml-2">{config.communities.length}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="traps">
                {t("content.tabs.trapTargets")}
                {config.trap_targets.length > 0 && (
                  <Badge variant="secondary" className="ml-2">{config.trap_targets.length}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="v3">
                SNMPv3
                {v3.configured && <Badge variant="secondary" className="ml-2">{t("content.active")}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="extensions">
                {t("content.tabs.extensions")}
                {config.script_extensions.length > 0 && (
                  <Badge variant="secondary" className="ml-2">{config.script_extensions.length}</Badge>
                )}
              </TabsTrigger>
            </TabsList>

            {/* ---------------------------------------------------- General */}
            <TabsContent value="general" className="space-y-6 mt-4">
              <Card>
                <CardHeader className="pb-2 pt-4 px-4">
                  <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                    <Globe className="h-4 w-4" />
                    {t("content.systemInformation")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                    <Field label={t("content.contact")} value={config.contact} />
                    <Field label={t("content.location")} value={config.location} />
                    <Field label={tc("description")} value={config.description} />
                    <Field
                      label={t("content.protocol")}
                      value={(config.protocol ?? capabilities.features.protocol.default).toUpperCase()}
                    />
                    <Field label={t("content.trapSource")} value={config.trap_source} mono />
                    <Field label="VRF" value={config.vrf} mono />
                    <Field label={t("content.engineId")} value={v3.engineid} mono />
                    <Field label={t("content.maxIfMibInterfaces")} value={config.mib_interface_max} />
                  </dl>

                  <div className="mt-4 space-y-3">
                    <BadgeRow label={t("content.enabledOids")} values={config.oid_enable} empty={tc("none")} />
                    <BadgeRow
                      label={t("content.ifMibPrefixes")}
                      values={config.mib_interfaces}
                      empty={t("content.allInterfaces")}
                    />
                    <BadgeRow label={t("content.smuxPeers")} values={config.smux_peers} empty={tc("none")} />
                  </div>
                </CardContent>
              </Card>

              <SectionCard
                icon={<Radio className="h-4 w-4" />}
                title={t("content.listenAddresses")}
                count={config.listen_addresses.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "listen", entry: null })}
                emptyText={t("content.listenAddressesEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("content.address")}</TableHead>
                      <TableHead>{t("content.port")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.listen_addresses.map((a) => (
                      <TableRow key={a.address}>
                        <TableCell className="font-mono font-medium">{a.address}</TableCell>
                        <TableCell>{a.port ?? capabilities.features.listen_address.default_port}</TableCell>
                        {rowActions(
                          () => openModal({ kind: "listen", entry: a }),
                          () => openDelete({ kind: "listen", name: a.address }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>
            </TabsContent>

            {/* ------------------------------------------------ Communities */}
            <TabsContent value="communities" className="mt-4">
              <SectionCard
                icon={<Users className="h-4 w-4" />}
                title={t("content.communitiesTitle")}
                count={config.communities.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "community", entry: null })}
                emptyText={t("content.communitiesEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("content.authorization")}</TableHead>
                      <TableHead>{t("content.clients")}</TableHead>
                      <TableHead>{t("content.networks")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.communities.map((c) => {
                      const authorization = c.authorization ?? capabilities.features.community.default_authorization;
                      return (
                        <TableRow key={c.name}>
                          <TableCell className="font-mono font-medium">{c.name}</TableCell>
                          <TableCell>
                            <Badge variant="secondary">{accessLabels[authorization] ?? authorization}</Badge>
                          </TableCell>
                          <TableCell>{c.clients.length > 0 ? c.clients.length : <Dash />}</TableCell>
                          <TableCell>{c.networks.length > 0 ? c.networks.length : <Dash />}</TableCell>
                          {rowActions(
                            () => openModal({ kind: "community", entry: c }),
                            () => openDelete({ kind: "community", name: c.name }),
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </SectionCard>
            </TabsContent>

            {/* ----------------------------------------------- Trap targets */}
            <TabsContent value="traps" className="mt-4">
              <SectionCard
                icon={<Send className="h-4 w-4" />}
                title={t("content.trapTargetsV2Title")}
                count={config.trap_targets.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "trap", entry: null })}
                emptyText={t("content.trapTargetsEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("content.address")}</TableHead>
                      <TableHead>{t("content.community")}</TableHead>
                      <TableHead>{t("content.port")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.trap_targets.map((tt) => (
                      <TableRow key={tt.address}>
                        <TableCell className="font-mono font-medium">{tt.address}</TableCell>
                        <TableCell>
                          {tt.community === MASKED_SECRET ? (
                            <Badge variant="secondary">{t("content.secretStored")}</Badge>
                          ) : (
                            <Dash />
                          )}
                        </TableCell>
                        <TableCell>{tt.port ?? capabilities.features.trap_target.default_port}</TableCell>
                        {rowActions(
                          () => openModal({ kind: "trap", entry: tt }),
                          () => openDelete({ kind: "trap", name: tt.address }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>
            </TabsContent>

            {/* ---------------------------------------------------- SNMPv3 */}
            <TabsContent value="v3" className="space-y-6 mt-4">
              {hasWrite && v3.configured && (
                <div className="flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => openDelete({ kind: "v3" })}
                    disabled={writeBusy}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    {t("content.removeV3")}
                  </Button>
                </div>
              )}

              <SectionCard
                icon={<Users className="h-4 w-4" />}
                title={t("content.users")}
                count={v3.users.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "user", entry: null })}
                emptyText={t("content.usersEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("content.username")}</TableHead>
                      <TableHead>{t("content.group")}</TableHead>
                      <TableHead>{t("content.mode")}</TableHead>
                      <TableHead>{t("content.auth")}</TableHead>
                      <TableHead>{t("content.privacy")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {v3.users.map((u) => (
                      <TableRow key={u.name}>
                        <TableCell className="font-mono font-medium">{u.name}</TableCell>
                        <TableCell className="font-mono">{u.group ?? <Dash />}</TableCell>
                        <TableCell>{accessLabels[u.mode ?? v3Caps.default_mode] ?? u.mode ?? v3Caps.default_mode}</TableCell>
                        <TableCell>
                          <CredBadge credential={u.auth} defaultType={v3Caps.default_auth_type} />
                        </TableCell>
                        <TableCell>
                          <CredBadge credential={u.privacy} defaultType={v3Caps.default_privacy_type} />
                        </TableCell>
                        {rowActions(
                          () => openModal({ kind: "user", entry: u }),
                          () => openDelete({ kind: "user", name: u.name }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>

              <SectionCard
                icon={<Layers className="h-4 w-4" />}
                title={t("content.groups")}
                count={v3.groups.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "group", entry: null })}
                emptyText={t("content.groupsEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("content.mode")}</TableHead>
                      <TableHead>{t("content.securityLevel")}</TableHead>
                      <TableHead>{t("content.view")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {v3.groups.map((g) => (
                      <TableRow key={g.name}>
                        <TableCell className="font-mono font-medium">{g.name}</TableCell>
                        <TableCell>{accessLabels[g.mode ?? v3Caps.default_mode] ?? g.mode ?? v3Caps.default_mode}</TableCell>
                        <TableCell>
                          {seclevelLabels[g.seclevel ?? v3Caps.default_seclevel] ?? g.seclevel ?? v3Caps.default_seclevel}
                        </TableCell>
                        <TableCell className="font-mono">{g.view ?? <Dash />}</TableCell>
                        {rowActions(
                          () => openModal({ kind: "group", entry: g }),
                          () => openDelete({ kind: "group", name: g.name }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>

              <SectionCard
                icon={<Eye className="h-4 w-4" />}
                title={t("content.views")}
                count={v3.views.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "view", entry: null })}
                emptyText={t("content.viewsEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("content.oidSubtrees")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {v3.views.map((v) => (
                      <TableRow key={v.name}>
                        <TableCell className="font-mono font-medium">{v.name}</TableCell>
                        <TableCell>
                          {v.oids.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {v.oids.map((o) => (
                                <Badge key={o.oid} variant="secondary" className="font-mono text-xs">
                                  {o.oid}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <Dash />
                          )}
                        </TableCell>
                        {rowActions(
                          () => openModal({ kind: "view", entry: v }),
                          () => openDelete({ kind: "view", name: v.name }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>

              <SectionCard
                icon={<Send className="h-4 w-4" />}
                title={t("content.tabs.trapTargets")}
                count={v3.trap_targets.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "v3Trap", entry: null })}
                emptyText={t("content.v3TrapTargetsEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("content.address")}</TableHead>
                      <TableHead>{t("content.user")}</TableHead>
                      <TableHead>{t("content.type")}</TableHead>
                      <TableHead>{t("content.protocol")}</TableHead>
                      <TableHead>{t("content.port")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {v3.trap_targets.map((tt) => (
                      <TableRow key={tt.address}>
                        <TableCell className="font-mono font-medium">{tt.address}</TableCell>
                        <TableCell className="font-mono">{tt.user ?? <Dash />}</TableCell>
                        <TableCell>{typeLabels[tt.type ?? v3Caps.default_trap_type] ?? tt.type ?? v3Caps.default_trap_type}</TableCell>
                        <TableCell>{(tt.protocol ?? v3Caps.default_trap_protocol).toUpperCase()}</TableCell>
                        <TableCell>{tt.port ?? v3Caps.default_trap_port}</TableCell>
                        {rowActions(
                          () => openModal({ kind: "v3Trap", entry: tt }),
                          () => openDelete({ kind: "v3Trap", name: tt.address }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>
            </TabsContent>

            {/* ------------------------------------------------- Extensions */}
            <TabsContent value="extensions" className="mt-4">
              <SectionCard
                icon={<Terminal className="h-4 w-4" />}
                title={t("content.scriptExtensions")}
                count={config.script_extensions.length}
                hasWrite={hasWrite}
                busy={writeBusy}
                onAdd={() => openModal({ kind: "extension", entry: null })}
                emptyText={t("content.scriptExtensionsEmpty")}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("content.script")}</TableHead>
                      {actionsHead}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.script_extensions.map((e) => (
                      <TableRow key={e.name}>
                        <TableCell className="font-mono font-medium">{e.name}</TableCell>
                        <TableCell className="font-mono">{e.script ?? <Dash />}</TableCell>
                        {rowActions(
                          () => openModal({ kind: "extension", entry: e }),
                          () => openDelete({ kind: "extension", name: e.name }),
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionCard>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      {modal.kind === "general" && (
        <SNMPGeneralSettingsModal
          key={`general-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          config={config}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "listen" && (
        <SNMPListenAddressModal
          key={`listen-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingAddresses={config.listen_addresses.map((a) => a.address)}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "community" && (
        <SNMPCommunityModal
          key={`community-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingNames={config.communities.map((c) => c.name)}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "trap" && (
        <SNMPTrapTargetModal
          key={`trap-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingAddresses={config.trap_targets.map((tt) => tt.address)}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "extension" && (
        <SNMPScriptExtensionModal
          key={`extension-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingNames={config.script_extensions.map((e) => e.name)}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "user" && (
        <SNMPv3UserModal
          key={`user-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingNames={userNames}
          groupNames={groupNames}
          engineid={v3.engineid}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "group" && (
        <SNMPv3GroupModal
          key={`group-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingNames={groupNames}
          viewNames={viewNames}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "view" && (
        <SNMPv3ViewModal
          key={`view-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingNames={viewNames}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "v3Trap" && (
        <SNMPv3TrapTargetModal
          key={`v3trap-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          entry={modal.entry}
          existingAddresses={v3.trap_targets.map((tt) => tt.address)}
          userNames={userNames}
          capabilities={capabilities}
          onSuccess={onSaved}
        />
      )}

      <AlertDialog open={deleteOpen} onOpenChange={handleDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTitles[deleteTarget.kind]}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget.kind === "service"
                ? t("delete.serviceConfirm")
                : deleteTarget.kind === "v3"
                  ? t("delete.v3Confirm")
                  : t.rich("delete.confirm", {
                      name: deleteTarget.name,
                      item: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
                    })}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{deleteError}</p>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteSaving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("delete.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---------------------------------------------------------------- helpers

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`text-sm ${mono ? "font-mono" : ""}`}>{value ? value : <Dash />}</dd>
    </div>
  );
}

function BadgeRow({ label, values, empty }: { label: string; values: string[]; empty: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-1.5">{label}</p>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {values.map((v) => (
            <Badge key={v} variant="secondary" className="font-mono text-xs">
              {v}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

function CredBadge({ credential, defaultType }: { credential?: SNMPv3Credential | null; defaultType: string }) {
  // An unset type with a stored key is the lab default.
  const type = credential?.type ?? (storedSecretMode(credential) !== null ? defaultType : null);
  if (!type) return <Dash />;
  return (
    <Badge variant="secondary" className="uppercase text-xs">
      {type}
    </Badge>
  );
}

interface SectionCardProps {
  icon: ReactNode;
  title: string;
  count: number;
  hasWrite: boolean;
  busy: boolean;
  onAdd: () => void;
  emptyText: string;
  children: ReactNode;
}

function SectionCard({ icon, title, count, hasWrite, busy, onAdd, emptyText, children }: SectionCardProps) {
  const tc = useTranslations("common");
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
            {icon}
            {title}
            {count > 0 && <Badge variant="secondary">{count}</Badge>}
          </CardTitle>
          {hasWrite && (
            <Button size="sm" variant="outline" onClick={onAdd} disabled={busy}>
              <Plus className="h-4 w-4 mr-1" />
              {tc("add")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        {count === 0 ? <p className="text-sm text-muted-foreground py-4 text-center">{emptyText}</p> : children}
      </CardContent>
    </Card>
  );
}
