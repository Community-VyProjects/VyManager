"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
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
import { AlertTriangle, Filter, Gauge, Layers, Network, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  qosService,
  type QoSCapabilities,
  type QoSConfig,
  type QoSInterface,
  type QoSPolicy,
  type QoSTrafficMatchGroup,
} from "@/lib/api/qos";
import { qosPolicyBindings } from "@/lib/api/qos-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { QoSPolicyModal } from "./QoSPolicyModal";
import { QoSInterfaceModal } from "./QoSInterfaceModal";
import { QoSTrafficMatchGroupModal } from "./QoSTrafficMatchGroupModal";
import { QoSConfirmDeleteModal } from "./QoSConfirmDeleteModal";
import { useQoSText } from "./QoSFieldForm";

type Tab = "policies" | "interfaces" | "tmg";

/** The open modal and what it edits (null for Add); kept after close so the text does not flip while it animates out. */
type ModalState =
  | { kind: "none" }
  | { kind: "policy"; entry: QoSPolicy | null }
  | { kind: "binding"; entry: QoSInterface | null }
  | { kind: "tmg"; entry: QoSTrafficMatchGroup | null };

/** What the page-level confirm removes. */
type DeleteTarget =
  | { kind: "policy"; policy: QoSPolicy }
  | { kind: "binding"; name: string }
  | { kind: "tmg"; name: string }
  | { kind: "qos" };

const DELETE_FAILED = {
  policy: "errors.deletePolicy",
  binding: "errors.deleteBinding",
  tmg: "errors.deleteGroup",
  qos: "errors.deleteQos",
} as const;

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

export function QoSContent() {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { typeLabel } = useQoSText();
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.QOS);

  const [config, setConfig] = useState<QoSConfig | null>(null);
  const [capabilities, setCapabilities] = useState<QoSCapabilities | null>(null);
  // Capabilities depend only on the device version: fetched once, reused by every reload.
  const capabilitiesRef = useRef<QoSCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("policies");

  const [modal, setModal] = useState<ModalState>({ kind: "none" });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>({ kind: "qos" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refresh: boolean) => {
      try {
        const [caps, cfg] = await Promise.all([
          capabilitiesRef.current ?? qosService.getCapabilities(),
          qosService.getConfig(refresh),
        ]);
        capabilitiesRef.current = caps;
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        setError(thrownMessage(err, t("errors.load")));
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

  const runDelete = (target: DeleteTarget, interfaces: QoSInterface[]) => {
    switch (target.kind) {
      case "policy":
        return qosService.deletePolicy(target.policy, interfaces);
      case "binding":
        return qosService.deleteBinding(target.name);
      case "tmg":
        return qosService.deleteTmg(target.name);
      case "qos":
        return qosService.deleteQos();
    }
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite || !config) return;
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      await runDelete(deleteTarget, config.interfaces);
      setDeleteOpen(false);
      void reload();
    } catch (err) {
      setDeleteError(thrownMessage(err, t(DELETE_FAILED[deleteTarget.kind])));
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

  const tmgSupported = capabilities.features.traffic_match_group;
  const activeTab: Tab = tab === "tmg" && !tmgSupported ? "policies" : tab;
  const onSaved = () => void reload();
  const groupNames = config.traffic_match_groups.map((g) => g.name);

  const item = (chunks: ReactNode) => <span className="font-mono font-medium text-foreground">{chunks}</span>;
  const deleteTitles: Record<DeleteTarget["kind"], string> = {
    policy: t("delete.policyTitle"),
    binding: t("delete.bindingTitle"),
    tmg: t("delete.groupTitle"),
    qos: t("delete.qosTitle"),
  };
  const deleteText = (target: DeleteTarget): ReactNode => {
    switch (target.kind) {
      case "policy": {
        const bound = qosPolicyBindings(target.policy.name, config.interfaces).map((i) => i.name);
        return (
          <>
            <span className="block">{t.rich("delete.policyConfirm", { name: target.policy.name, item })}</span>
            {bound.length > 0 && (
              <span className="block mt-2">{t("delete.policyBound", { interfaces: bound.join(", ") })}</span>
            )}
          </>
        );
      }
      case "binding":
        return t.rich("delete.bindingConfirm", { name: target.name, item });
      case "tmg":
        return t.rich("delete.groupConfirm", { name: target.name, item });
      case "qos":
        return t("delete.qosConfirm");
    }
  };

  const rowActions = (name: string, onEdit: () => void, onDelete: () => void) =>
    hasWrite ? (
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={t("rowActions.edit", { name })}
            title={t("rowActions.edit", { name })}
            onClick={onEdit}
            disabled={writeBusy}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-destructive hover:text-destructive"
            aria-label={t("rowActions.delete", { name })}
            title={t("rowActions.delete", { name })}
            onClick={onDelete}
            disabled={writeBusy}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </TableCell>
    ) : null;

  const actionsHead = hasWrite ? <TableHead className="w-[90px] text-right">{tc("actions")}</TableHead> : null;

  const sectionHeader = (icon: ReactNode, title: string, addLabel: string, onAdd: () => void) => (
    <CardHeader className="pb-2 pt-4 px-4">
      <div className="flex items-center justify-between">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
          {icon}
          {title}
        </CardTitle>
        {hasWrite && (
          <Button size="sm" variant="outline" onClick={onAdd} disabled={writeBusy}>
            <Plus className="h-4 w-4 mr-1" />
            {addLabel}
          </Button>
        )}
      </div>
    </CardHeader>
  );

  return (
    <>
      <div className="flex flex-col h-full">
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Gauge className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete({ kind: "qos" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("deleteQos")}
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

        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={(value) => setTab(value as Tab)} className="w-full">
            <TabsList>
              <TabsTrigger value="policies">
                {t("policies")}
                {config.policies.length > 0 && <Badge variant="secondary" className="ml-2">{config.policies.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="interfaces">
                {t("interfaces")}
                {config.interfaces.length > 0 && <Badge variant="secondary" className="ml-2">{config.interfaces.length}</Badge>}
              </TabsTrigger>
              {tmgSupported && (
                <TabsTrigger value="tmg">
                  {t("matchGroups")}
                  {config.traffic_match_groups.length > 0 && (
                    <Badge variant="secondary" className="ml-2">{config.traffic_match_groups.length}</Badge>
                  )}
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="policies" className="mt-4">
              <Card>
                {sectionHeader(<Layers className="h-4 w-4" />, t("policies"), t("addPolicy"), () =>
                  openModal({ kind: "policy", entry: null }),
                )}
                <CardContent className="px-4 pb-4">
                  {config.policies.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">{t("content.noPolicies")}</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("type")}</TableHead>
                          <TableHead>{t("content.bandwidth")}</TableHead>
                          <TableHead>{t("classes")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          {actionsHead}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.policies.map((p) => (
                          <TableRow key={`${p.type}/${p.name}`}>
                            <TableCell className="font-mono font-medium">{p.name}</TableCell>
                            <TableCell>
                              <Badge variant="secondary">{typeLabel(p.type)}</Badge>
                            </TableCell>
                            <TableCell className="font-mono">{p.bandwidth ?? <Dash />}</TableCell>
                            <TableCell>{p.classes.length > 0 ? p.classes.length : <Dash />}</TableCell>
                            <TableCell className="max-w-[200px] truncate">{p.description ?? <Dash />}</TableCell>
                            {rowActions(
                              p.name,
                              () => openModal({ kind: "policy", entry: p }),
                              () => openDelete({ kind: "policy", policy: p }),
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="interfaces" className="mt-4">
              <Card>
                {sectionHeader(<Network className="h-4 w-4" />, t("content.interfaceBindings"), t("content.addBinding"), () =>
                  openModal({ kind: "binding", entry: null }),
                )}
                <CardContent className="px-4 pb-4">
                  {config.interfaces.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">{t("content.noInterfaces")}</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("interface")}</TableHead>
                          <TableHead>{t("content.egress")}</TableHead>
                          <TableHead>{t("content.ingress")}</TableHead>
                          {actionsHead}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.interfaces.map((i) => (
                          <TableRow key={i.name}>
                            <TableCell className="font-mono font-medium">{i.name}</TableCell>
                            <TableCell className="font-mono">{i.egress ?? <Dash />}</TableCell>
                            <TableCell className="font-mono">{i.ingress ?? <Dash />}</TableCell>
                            {rowActions(
                              i.name,
                              () => openModal({ kind: "binding", entry: i }),
                              () => openDelete({ kind: "binding", name: i.name }),
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {tmgSupported && (
              <TabsContent value="tmg" className="mt-4">
                <Card>
                  {sectionHeader(<Filter className="h-4 w-4" />, t("content.trafficMatchGroups"), t("content.addGroup"), () =>
                    openModal({ kind: "tmg", entry: null }),
                  )}
                  <CardContent className="px-4 pb-4">
                    {config.traffic_match_groups.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-4 text-center">{t("content.noTmgs")}</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{tc("name")}</TableHead>
                            <TableHead>{t("matchRules")}</TableHead>
                            <TableHead>{tc("description")}</TableHead>
                            {actionsHead}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {config.traffic_match_groups.map((g) => (
                            <TableRow key={g.name}>
                              <TableCell className="font-mono font-medium">{g.name}</TableCell>
                              <TableCell>{g.matches.length > 0 ? g.matches.length : <Dash />}</TableCell>
                              <TableCell className="max-w-[200px] truncate">{g.description ?? <Dash />}</TableCell>
                              {rowActions(
                                g.name,
                                () => openModal({ kind: "tmg", entry: g }),
                                () => openDelete({ kind: "tmg", name: g.name }),
                              )}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            )}
          </Tabs>
        </div>
      </div>

      {modal.kind === "policy" && (
        <QoSPolicyModal
          key={`policy-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          capabilities={capabilities}
          existing={modal.entry}
          policies={config.policies}
          groupNames={groupNames}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "binding" && (
        <QoSInterfaceModal
          key={`binding-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          capabilities={capabilities}
          existing={modal.entry}
          boundNames={config.interfaces.map((i) => i.name)}
          policies={config.policies}
          onSuccess={onSaved}
        />
      )}
      {modal.kind === "tmg" && (
        <QoSTrafficMatchGroupModal
          key={`tmg-${modalKey}`}
          open={modalOpen}
          onOpenChange={setModalOpen}
          capabilities={capabilities}
          existing={modal.entry}
          groups={config.traffic_match_groups}
          onSuccess={onSaved}
        />
      )}
      <QoSConfirmDeleteModal
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={deleteTitles[deleteTarget.kind]}
        actionLabel={deleteTarget.kind === "binding" ? tc("remove") : tc("delete")}
        saving={deleteSaving}
        error={deleteError}
        onConfirm={handleDelete}
      >
        {deleteText(deleteTarget)}
      </QoSConfirmDeleteModal>
    </>
  );
}
