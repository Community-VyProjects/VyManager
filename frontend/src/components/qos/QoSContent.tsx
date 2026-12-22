"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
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
import { Filter, Gauge, Layers, Network, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  qosService,
  type QoSCapabilities,
  type QoSConfig,
  type QoSInterface,
  type QoSPolicy,
  type QoSTrafficMatchGroup,
} from "@/lib/api/qos";
import {
  qosDeleteSubjectPresent,
  qosPolicyBindings,
  type QoSDeleteSubject,
} from "@/lib/api/qos-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { QoSPolicyModal } from "./QoSPolicyModal";
import { QoSInterfaceModal } from "./QoSInterfaceModal";
import { QoSTrafficMatchGroupModal } from "./QoSTrafficMatchGroupModal";
import { useQoSText } from "./QoSFieldForm";

type Tab = "policies" | "interfaces" | "tmg";

/** The open modal and what it edits (null for Add); kept after close so the text does not flip while it animates out. */
type ModalState =
  | { kind: "none" }
  | { kind: "policy"; entry: QoSPolicy | null }
  | { kind: "binding"; entry: QoSInterface | null }
  | { kind: "tmg"; entry: QoSTrafficMatchGroup | null };

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

export function QoSContent() {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const locale = useLocale();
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

  // The subject stays set after close, so the text does not change while the dialog animates out.
  const [confirmSubject, setConfirmSubject] = useState<QoSDeleteSubject | null>(null);
  // The interfaces a policy was bound to when its confirm opened: the reload after the delete must not reword it.
  const [confirmBound, setConfirmBound] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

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
        setError(caughtMessage(err, t("errors.load")));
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

  const openModal = (next: ModalState) => {
    setModal(next);
    setModalKey((key) => key + 1);
    setModalOpen(true);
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
        <FormErrorLine message={error} />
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
  const openDelete = (subject: QoSDeleteSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmBound(
      subject.kind === "policy" ? qosPolicyBindings(subject.name, config.interfaces).map((i) => i.name) : [],
    );
    setConfirmOpen(true);
  };
  // Built each render: the policy delete sends the bindings on screen.
  const pageConfirm = (subject: QoSDeleteSubject): PageConfirmAction => {
    const shared = { destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "policy":
        return {
          ...shared,
          title: t("delete.policyTitle"),
          description:
            confirmBound.length > 0
              ? t.rich("delete.policyBoundConfirm", {
                  name: subject.name,
                  interfaces: new Intl.ListFormat(locale, { type: "conjunction" }).format(confirmBound),
                  item,
                })
              : t.rich("delete.policyConfirm", { name: subject.name, item }),
          confirmLabel: tc("delete"),
          failedMessage: t("errors.deletePolicy"),
          run: () => qosService.deletePolicy(subject, config.interfaces),
        };
      case "binding":
        return {
          ...shared,
          title: t("delete.bindingTitle"),
          description: t.rich("delete.bindingConfirm", { name: subject.name, item }),
          confirmLabel: tc("remove"),
          failedMessage: t("errors.deleteBinding"),
          run: () => qosService.deleteBinding(subject.name),
        };
      case "tmg":
        return {
          ...shared,
          title: t("delete.groupTitle"),
          description: t.rich("delete.groupConfirm", { name: subject.name, item }),
          confirmLabel: tc("delete"),
          failedMessage: t("errors.deleteGroup"),
          run: () => qosService.deleteTmg(subject.name),
        };
      case "qos":
        return {
          ...shared,
          title: t("deleteQos"),
          description: t("delete.qosConfirm"),
          confirmLabel: tc("delete"),
          failedMessage: t("errors.deleteQos"),
          run: () => qosService.deleteQos(),
        };
    }
  };
  // The page stays mounted across a reload: a subject the reload dropped closes the confirm.
  const subjectPresent = !!confirmSubject && qosDeleteSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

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
            disabled={refreshing}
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
            disabled={refreshing}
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
          <Button size="sm" variant="outline" onClick={onAdd} disabled={refreshing}>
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
                  disabled={refreshing}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("deleteQos")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3">
              <FormErrorLine message={error} />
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
                          <TableHead>{t("fields.bandwidth")}</TableHead>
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
                              () => openDelete({ kind: "policy", type: p.type, name: p.name }),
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
                          <TableHead>{t("fields.interface")}</TableHead>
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
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
