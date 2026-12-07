"use client";

import { useState, useEffect, useCallback, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  Globe,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronRight,
  Map as MapIcon,
  Server,
  Radio,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  nhrpService,
  type NhrpConfig,
  type NhrpCapabilities,
  type NhrpTunnel,
  type NhrpMapEntry,
  type NhrpNhsEntry,
  type NhrpDynamicMap,
  type NhrpShortcutTarget,
} from "@/lib/api/nhrp";
import { NhrpTunnelModal } from "./NhrpTunnelModal";
import { NhrpMapModal } from "./NhrpMapModal";
import { NhrpNhsModal } from "./NhrpNhsModal";
import { NhrpDynamicMapModal } from "./NhrpDynamicMapModal";
import { NhrpShortcutTargetModal } from "./NhrpShortcutTargetModal";
import { NhrpDeleteDialog, type NhrpDeleteTarget } from "./NhrpDeleteDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import type { ApiError } from "@/lib/types/api";

type RowKind = "map" | "nhs" | "dynamicMap" | "shortcutTarget";

/** The form that is open: a tunnel, or one row of a tunnel (`row` null for an Add). */
type Editor =
  | { kind: "tunnel"; tunnel: NhrpTunnel | null }
  | { kind: "map"; tunnel: NhrpTunnel; row: NhrpMapEntry | null }
  | { kind: "nhs"; tunnel: NhrpTunnel; row: NhrpNhsEntry | null }
  | { kind: "dynamicMap"; tunnel: NhrpTunnel; row: NhrpDynamicMap | null }
  | { kind: "shortcutTarget"; tunnel: NhrpTunnel; row: NhrpShortcutTarget | null };

/** What the delete dialog was opened for, by name, so a refresh re-reads the stored row. */
type DeleteRequest = { kind: "tunnel"; tunnel: string } | { kind: RowKind; tunnel: string; id: string };

function rowIds(tunnel: NhrpTunnel, kind: RowKind): string[] {
  if (kind === "map") return tunnel.maps.map((row) => row.tunnel_ip);
  if (kind === "nhs") return tunnel.nhs_entries.map((row) => row.tunnel_ip);
  if (kind === "dynamicMap") return tunnel.dynamic_maps.map((row) => row.network);
  return tunnel.shortcut_targets.map((row) => row.target);
}

interface SectionProps {
  title: string;
  /** Opens the Add form; absent for a read-only user. */
  onAdd?: () => void;
  addDisabled: boolean;
  addLabel: string;
  children: ReactNode;
}

/** One list of a tunnel with its Add button. */
function Section({ title, onAdd, addDisabled, addLabel, children }: SectionProps) {
  return (
    <Card>
      <CardHeader className="py-3 px-4 flex flex-row items-center justify-between">
        <CardTitle className="text-sm">{title}</CardTitle>
        {onAdd && (
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onAdd} disabled={addDisabled}>
            <Plus className="h-3 w-3 mr-1" />
            {addLabel}
          </Button>
        )}
      </CardHeader>
      <CardContent className="px-4 pb-3">{children}</CardContent>
    </Card>
  );
}

interface RowActionsProps {
  editLabel: string;
  deleteLabel: string;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

/** Edit and Delete of one row; both open a dialog. */
function RowActions({ editLabel, deleteLabel, disabled, onEdit, onDelete }: RowActionsProps) {
  return (
    <div className="flex gap-1">
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={editLabel} disabled={disabled} onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-destructive hover:text-destructive"
        aria-label={deleteLabel}
        disabled={disabled}
        onClick={onDelete}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function NhrpContent() {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.NHRP);

  const [config, setConfig] = useState<NhrpConfig | null>(null);
  const [capabilities, setCapabilities] = useState<NhrpCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedTunnels, setExpandedTunnels] = useState<Set<string>>(new Set());

  // Forms mount on open with a fresh key (seeded from props) and unmount on close.
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Remove NHRP: the `configured` state the confirm was opened for; a refresh that changes it closes it.
  const [removeOpenFor, setRemoveOpenFor] = useState<boolean | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Load data
  // -------------------------------------------------------------------------

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          nhrpService.getConfig(refreshData),
          nhrpService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capsData);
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

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  // -------------------------------------------------------------------------
  // Render guards
  // -------------------------------------------------------------------------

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
        <FormErrorLine message={error ?? t("content.loadFailed")} />
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  if (removeOpenFor !== null && removeOpenFor !== config.configured && !removing) {
    setRemoveOpenFor(null);
  }
  const removeOpen = removeOpenFor !== null && removeOpenFor === config.configured;
  const writeBusy = refreshing || removing;
  const features = capabilities.features;

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  const toggleTunnel = (name: string) => {
    setExpandedTunnels((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const openEditor = (next: Editor) => {
    setEditor(next);
    setModalKey((k) => k + 1);
    setEditorOpen(true);
  };

  const openDelete = (request: DeleteRequest) => {
    setDeleteRequest(request);
    setModalKey((k) => k + 1);
    setDeleteOpen(true);
  };

  const openRemove = () => {
    setRemoveError(null);
    setRemoveOpenFor(config.configured);
  };

  const handleRemoveOpenChange = (next: boolean) => {
    if (!next && removing) return;
    if (!next) setRemoveOpenFor(null);
  };

  const handleRemove = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWritePermission) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      await nhrpService.removeNhrp();
      setRemoveOpenFor(null);
      void refresh();
    } catch (err) {
      setRemoveError((err as ApiError).message || t("content.removeFailed"));
    } finally {
      setRemoving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Derived data
  // -------------------------------------------------------------------------

  const tunnelCount = config.tunnels.length;
  const mapCount = config.tunnels.reduce((sum, tunnel) => sum + tunnel.maps.length, 0);
  const nhsCount = config.tunnels.reduce((sum, tunnel) => sum + tunnel.nhs_entries.length, 0);
  const dynamicMapCount = config.tunnels.reduce((sum, tunnel) => sum + tunnel.dynamic_maps.length, 0);
  const multicastCount = config.tunnels.reduce((sum, tunnel) => sum + tunnel.multicast.length, 0);

  const deleteTunnel = deleteRequest ? config.tunnels.find((tunnel) => tunnel.name === deleteRequest.tunnel) : undefined;
  const deleteTarget: NhrpDeleteTarget | null =
    deleteRequest && deleteTunnel
      ? deleteRequest.kind === "tunnel"
        ? { kind: "tunnel", tunnel: deleteTunnel }
        : rowIds(deleteTunnel, deleteRequest.kind).includes(deleteRequest.id)
          ? { kind: deleteRequest.kind, tunnel: deleteTunnel, id: deleteRequest.id }
          : null
      : null;
  // A refresh that dropped the tunnel or the row closes the confirm.
  if (deleteOpen && !deleteTarget) setDeleteOpen(false);

  const afterSave = () => void refresh();
  const none = <span className="text-muted-foreground">—</span>;
  const yesNo = (value: boolean) => (value ? t("content.yes") : t("content.no"));

  const rowActions = (tunnel: NhrpTunnel, kind: RowKind, id: string, onEdit: () => void) => (
    <RowActions
      editLabel={t("content.editItem", { name: id })}
      deleteLabel={t("content.deleteItem", { name: id })}
      disabled={writeBusy}
      onEdit={onEdit}
      onDelete={() => openDelete({ kind, tunnel: tunnel.name, id })}
    />
  );

  const actionsHead = hasWritePermission && <TableHead className="w-20">{tc("actions")}</TableHead>;

  const stats = [
    { label: t("shared.tunnels"), count: tunnelCount, icon: Globe, tone: "bg-primary/10 text-primary" },
    { label: t("shared.staticMaps"), count: mapCount, icon: MapIcon, tone: "bg-blue-500/10 text-blue-500" },
    features.nhs.supported
      ? { label: t("shared.nhsEntries"), count: nhsCount, icon: Server, tone: "bg-green-500/10 text-green-500" }
      : { label: t("shared.dynamicMaps"), count: dynamicMapCount, icon: Server, tone: "bg-green-500/10 text-green-500" },
    { label: t("shared.multicast"), count: multicastCount, icon: Radio, tone: "bg-orange-500/10 text-orange-500" },
  ];

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Globe className="h-6 w-6 text-primary" />
                <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                {!hasWritePermission && (
                  <Badge variant="secondary" className="text-xs">
                    {tc("readOnly")}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground mt-1">{t("content.subtitle")}</p>
            </div>
            <div className="flex gap-2">
              {hasWritePermission && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={openRemove}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("shared.removeNhrp")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
              {hasWritePermission && (
                <Button size="sm" onClick={() => openEditor({ kind: "tunnel", tunnel: null })} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("shared.addTunnel")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            {stats.map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className={`rounded-md p-2 ${stat.tone}`}>
                      <stat.icon className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{stat.count}</p>
                      <p className="text-xs text-muted-foreground">{stat.label}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        {/* Tunnels */}
        <div className="flex-1 overflow-auto p-6">
          {tunnelCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <Globe className="h-12 w-12 mb-4 opacity-50" />
              <p className="text-lg font-medium">{t("content.emptyTitle")}</p>
              {hasWritePermission && <p className="text-sm mt-1">{t("content.emptyHint")}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              {config.tunnels.map((tunnel) => {
                const isExpanded = expandedTunnels.has(tunnel.name);
                const flags = [
                  tunnel.redirect && t("shared.redirect"),
                  tunnel.shortcut && t("shared.shortcut"),
                  tunnel.non_caching && t("shared.nonCaching"),
                  tunnel.shortcut_destination && t("shared.shortcutDestination"),
                  tunnel.registration_no_unique && t("shared.registrationNoUnique"),
                ].filter((label): label is string => !!label);
                const onAdd = (kind: RowKind) =>
                  hasWritePermission ? () => openEditor({ kind, tunnel, row: null }) : undefined;

                return (
                  <Card key={tunnel.name}>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-accent/50 rounded-t-lg">
                      <div className="flex flex-1 items-center gap-3">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleTunnel(tunnel.name)}
                          className="flex items-center gap-3 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          )}
                          <span className="font-mono font-semibold">{tunnel.name}</span>
                        </button>
                        <div className="flex flex-wrap gap-1.5">
                          {flags.map((label) => (
                            <Badge key={label} variant="outline" className="text-xs">
                              {label}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span>{t("content.mapCount", { count: tunnel.maps.length })}</span>
                        {tunnel.authentication && (
                          <Badge variant="secondary" className="text-xs">
                            {t("shared.passPhrase")}
                          </Badge>
                        )}
                        {hasWritePermission && (
                          <RowActions
                            editLabel={t("content.editItem", { name: tunnel.name })}
                            deleteLabel={t("content.deleteItem", { name: tunnel.name })}
                            disabled={writeBusy}
                            onEdit={() => openEditor({ kind: "tunnel", tunnel })}
                            onDelete={() => openDelete({ kind: "tunnel", tunnel: tunnel.name })}
                          />
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 space-y-4 border-t border-border pt-4">
                        {/* General settings */}
                        <Card>
                          <CardHeader className="py-3 px-4">
                            <CardTitle className="text-sm">{t("content.generalSettings")}</CardTitle>
                          </CardHeader>
                          <CardContent className="px-4 pb-3">
                            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">{t("shared.passPhrase")}</span>
                                <span>{tunnel.authentication ? t("shared.set") : tc("notSet")}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">{t("shared.holdingTime")}</span>
                                <span className="font-mono">{tunnel.holding_time ?? none}</span>
                              </div>
                              {features.mtu.supported && (
                                <div className="flex justify-between">
                                  <span className="text-muted-foreground">{t("shared.mtu")}</span>
                                  <span className="font-mono">{tunnel.mtu ?? none}</span>
                                </div>
                              )}
                              {features.network_id.supported && (
                                <div className="flex justify-between">
                                  <span className="text-muted-foreground">{t("shared.networkId")}</span>
                                  <span className="font-mono">{tunnel.network_id ?? none}</span>
                                </div>
                              )}
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">{t("shared.multicast")}</span>
                                <span className="flex flex-wrap justify-end gap-1">
                                  {tunnel.multicast.length === 0
                                    ? none
                                    : tunnel.multicast.map((value) => (
                                        <Badge key={value} variant="secondary" className="font-mono text-xs">
                                          {value}
                                        </Badge>
                                      ))}
                                </span>
                              </div>
                            </div>
                          </CardContent>
                        </Card>

                        {/* Static maps */}
                        <Section
                          title={t("shared.staticMaps")}
                          onAdd={onAdd("map")}
                          addDisabled={writeBusy}
                          addLabel={tc("add")}
                        >
                          {tunnel.maps.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t("content.noStaticMaps")}</p>
                          ) : (
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>{t("shared.tunnelIp")}</TableHead>
                                  <TableHead>{t("shared.nbmaAddress")}</TableHead>
                                  {features.map_cisco.supported && <TableHead>{t("shared.cisco")}</TableHead>}
                                  {features.map_register.supported && <TableHead>{t("shared.register")}</TableHead>}
                                  {actionsHead}
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {tunnel.maps.map((row) => (
                                  <TableRow key={row.tunnel_ip}>
                                    <TableCell className="font-mono">{row.tunnel_ip}</TableCell>
                                    <TableCell className="font-mono">{row.nbma_address ?? none}</TableCell>
                                    {features.map_cisco.supported && <TableCell>{yesNo(row.cisco)}</TableCell>}
                                    {features.map_register.supported && <TableCell>{yesNo(row.register)}</TableCell>}
                                    {hasWritePermission && (
                                      <TableCell>
                                        {rowActions(tunnel, "map", row.tunnel_ip, () =>
                                          openEditor({ kind: "map", tunnel, row }),
                                        )}
                                      </TableCell>
                                    )}
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                        </Section>

                        {/* NHS entries */}
                        {features.nhs.supported && (
                          <Section
                            title={t("shared.nhsEntries")}
                            onAdd={onAdd("nhs")}
                            addDisabled={writeBusy}
                            addLabel={tc("add")}
                          >
                            {tunnel.nhs_entries.length === 0 ? (
                              <p className="text-sm text-muted-foreground">{t("content.noNhsEntries")}</p>
                            ) : (
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>{t("shared.tunnelIp")}</TableHead>
                                    <TableHead>{t("shared.nbmaAddresses")}</TableHead>
                                    {actionsHead}
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {tunnel.nhs_entries.map((row) => (
                                    <TableRow key={row.tunnel_ip}>
                                      <TableCell className="font-mono">{row.tunnel_ip}</TableCell>
                                      <TableCell>
                                        <div className="flex flex-wrap gap-1">
                                          {row.nbma_addresses.length === 0
                                            ? none
                                            : row.nbma_addresses.map((address) => (
                                                <Badge key={address} variant="secondary" className="font-mono text-xs">
                                                  {address}
                                                </Badge>
                                              ))}
                                        </div>
                                      </TableCell>
                                      {hasWritePermission && (
                                        <TableCell>
                                          {rowActions(tunnel, "nhs", row.tunnel_ip, () =>
                                            openEditor({ kind: "nhs", tunnel, row }),
                                          )}
                                        </TableCell>
                                      )}
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            )}
                          </Section>
                        )}

                        {/* Dynamic maps */}
                        {features.dynamic_map.supported && (
                          <Section
                            title={t("shared.dynamicMaps")}
                            onAdd={onAdd("dynamicMap")}
                            addDisabled={writeBusy}
                            addLabel={tc("add")}
                          >
                            {tunnel.dynamic_maps.length === 0 ? (
                              <p className="text-sm text-muted-foreground">{t("content.noDynamicMaps")}</p>
                            ) : (
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>{t("shared.network")}</TableHead>
                                    <TableHead>{t("shared.nbmaDomainName")}</TableHead>
                                    {actionsHead}
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {tunnel.dynamic_maps.map((row) => (
                                    <TableRow key={row.network}>
                                      <TableCell className="font-mono">{row.network}</TableCell>
                                      <TableCell className="font-mono">{row.nbma_domain_name ?? none}</TableCell>
                                      {hasWritePermission && (
                                        <TableCell>
                                          {rowActions(tunnel, "dynamicMap", row.network, () =>
                                            openEditor({ kind: "dynamicMap", tunnel, row }),
                                          )}
                                        </TableCell>
                                      )}
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            )}
                          </Section>
                        )}

                        {/* Shortcut targets */}
                        {features.shortcut_target.supported && (
                          <Section
                            title={t("shared.shortcutTargets")}
                            onAdd={onAdd("shortcutTarget")}
                            addDisabled={writeBusy}
                            addLabel={tc("add")}
                          >
                            {tunnel.shortcut_targets.length === 0 ? (
                              <p className="text-sm text-muted-foreground">{t("content.noShortcutTargets")}</p>
                            ) : (
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>{t("shared.target")}</TableHead>
                                    <TableHead>{t("shared.holdingTime")}</TableHead>
                                    {actionsHead}
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {tunnel.shortcut_targets.map((row) => (
                                    <TableRow key={row.target}>
                                      <TableCell className="font-mono">{row.target}</TableCell>
                                      <TableCell className="font-mono">{row.holding_time ?? none}</TableCell>
                                      {hasWritePermission && (
                                        <TableCell>
                                          {rowActions(tunnel, "shortcutTarget", row.target, () =>
                                            openEditor({ kind: "shortcutTarget", tunnel, row }),
                                          )}
                                        </TableCell>
                                      )}
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            )}
                          </Section>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {editorOpen && editor?.kind === "tunnel" && (
        <NhrpTunnelModal
          key={`tunnel-${modalKey}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          existing={editor.tunnel}
          config={config}
          capabilities={capabilities}
          onSuccess={afterSave}
        />
      )}

      {editorOpen && editor?.kind === "map" && (
        <NhrpMapModal
          key={`map-${modalKey}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          tunnel={editor.tunnel}
          existing={editor.row}
          capabilities={capabilities}
          onSuccess={afterSave}
        />
      )}

      {editorOpen && editor?.kind === "nhs" && (
        <NhrpNhsModal
          key={`nhs-${modalKey}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          tunnel={editor.tunnel}
          existing={editor.row}
          capabilities={capabilities}
          onSuccess={afterSave}
        />
      )}

      {editorOpen && editor?.kind === "dynamicMap" && (
        <NhrpDynamicMapModal
          key={`dynamic-map-${modalKey}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          tunnel={editor.tunnel}
          existing={editor.row}
          capabilities={capabilities}
          onSuccess={afterSave}
        />
      )}

      {editorOpen && editor?.kind === "shortcutTarget" && (
        <NhrpShortcutTargetModal
          key={`shortcut-target-${modalKey}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          tunnel={editor.tunnel}
          existing={editor.row}
          capabilities={capabilities}
          onSuccess={afterSave}
        />
      )}

      {deleteOpen && deleteTarget && (
        <NhrpDeleteDialog
          key={`delete-${modalKey}`}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          target={deleteTarget}
          config={config}
          onSuccess={afterSave}
        />
      )}

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("shared.removeNhrp")}</AlertDialogTitle>
            <AlertDialogDescription>{t("content.removeDescription")}</AlertDialogDescription>
          </AlertDialogHeader>

          <FormErrorLine message={removeError} />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemove}
              disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removing && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {tc("remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
