"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  flowAccountingBatch,
  flowAccountingDeleteBatch,
  flowAccountingDraft,
  netflowBatch,
  netflowDraft,
  netflowServerBatch,
  netflowServerDeleteBatch,
  netflowServerDraft,
  sflowBatch,
  sflowDeleteBatch,
  sflowDraft,
  sflowExport,
  sflowServerBatch,
  sflowServerDeleteBatch,
  type NetflowServer,
  type NetflowServerDraft,
  type SflowDraft,
  type SystemBatch,
  type SystemCapabilities,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { failedSaveMessage } from "./save-results";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import {
  NETFLOW_FLOW_TIMEOUT_RANGE,
  NETFLOW_SERVER_PORT_RANGE,
  NETFLOW_U32_RANGE,
  SFLOW_DROP_MONITOR_LIMIT_RANGE,
  SFLOW_POLLING_RANGE,
  SFLOW_SAMPLING_RATE_RANGE,
  SFLOW_SERVER_PORT_RANGE,
  validEngineId,
  validName,
  validToken,
  type SaveBatches,
} from "./log-flow-form";
import { rangeProblem } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

/** A confirm before a change that removes something on the router. */
interface Pending {
  title: string;
  message: string;
  batch: SystemBatch;
  done: string;
}

type CollectorKind = "netflow" | "sflow";

/** A label and either an input (editing) or the loaded value. */
function ValueField({
  id,
  label,
  editing,
  value,
  loaded,
  numeric = false,
  onChange,
}: {
  id: string;
  label: string;
  editing: boolean;
  value: string;
  loaded: string;
  numeric?: boolean;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      {editing ? (
        <Input
          id={id}
          inputMode={numeric ? "numeric" : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-sm"
        />
      ) : (
        <p id={id} className="text-sm font-medium font-mono">
          {loaded || <span className="text-muted-foreground font-sans">{tc("notSet")}</span>}
        </p>
      )}
    </div>
  );
}

interface CollectorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: CollectorKind;
  /** The collector edited, or null to add one. */
  loaded: NetflowServerDraft | null;
  existing: string[];
  /** NetFlow server source-address / source-interface (1.5). */
  serverSourceNode: boolean;
  /** Set when a new collector cannot be saved yet (1.4 sFlow export needs a flow accounting interface). */
  blocked: string | null;
  saving: boolean;
  save: SaveBatches;
}

/** Add or edit a NetFlow or sFlow collector; only changed leaves are sent. */
function CollectorModal({ open, onOpenChange, kind, loaded, existing, serverSourceNode, blocked, saving, save }: CollectorModalProps) {
  const t = useTranslations("systemFlowArchive");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<NetflowServerDraft>(loaded ?? netflowServerDraft(null));
  const [error, setError] = useState<string | null>(null);
  const portRange = kind === "netflow" ? NETFLOW_SERVER_PORT_RANGE : SFLOW_SERVER_PORT_RANGE;
  const sourceFields = kind === "netflow" && serverSourceNode;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const submit = async () => {
    const server = draft.server.trim();
    if (!validName(server)) {
      setError(t("flow.serverRequired"));
      return;
    }
    if (!loaded && existing.includes(server)) {
      setError(t("flow.serverExists", { server }));
      return;
    }
    if (!loaded && blocked) {
      setError(blocked);
      return;
    }
    const problem = rangeProblem([[tc("port"), draft.port, portRange]]);
    if (problem) {
      setError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    if (sourceFields && !validToken(draft.sourceAddress)) {
      setError(tc("noSpacesOrCommas", { field: tc("sourceAddress") }));
      return;
    }
    setError(null);
    const after = { ...draft, server };
    const batch = kind === "netflow"
      ? netflowServerBatch(loaded, after, serverSourceNode)
      : sflowServerBatch(loaded, after);
    if (await save([batch], t("flow.serverSaved", { server }), setError)) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {kind === "netflow"
              ? (loaded ? t("flow.editNetflowServer") : t("flow.addNetflowServer"))
              : (loaded ? t("flow.editSflowServer") : t("flow.addSflowServer"))}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <FormErrorLine message={error} />
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1">
              <Label htmlFor="collector-server" className="text-xs">{tc("server")}</Label>
              <Input
                id="collector-server"
                value={draft.server}
                disabled={!!loaded}
                onChange={(e) => setDraft({ ...draft, server: e.target.value })}
                className="font-mono text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="collector-port" className="text-xs">{tc("port")}</Label>
              <Input
                id="collector-port"
                inputMode="numeric"
                value={draft.port}
                onChange={(e) => setDraft({ ...draft, port: e.target.value })}
              />
            </div>
          </div>
          {sourceFields && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="collector-source-address" className="text-xs">{tc("sourceAddress")}</Label>
                <Input
                  id="collector-source-address"
                  value={draft.sourceAddress}
                  onChange={(e) => setDraft({ ...draft, sourceAddress: e.target.value })}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="collector-source-interface" className="text-xs">{t("flow.sourceInterface")}</Label>
                <InterfaceSelect
                  id="collector-source-interface"
                  value={draft.sourceInterface}
                  onValueChange={(sourceInterface) => setDraft({ ...draft, sourceInterface })}
                  noneOption={{ label: tc("none"), value: "" }}
                  className="font-mono text-sm"
                />
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={submit} disabled={saving}>{saving ? tc("saving") : tc("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FlowAccountingPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemFlowArchive");
  const tc = useTranslations("common");
  const tg = useTranslations("systemGeneral");
  const { toast } = useToast();
  const nodes = capabilities.versioned_nodes;
  const standalone = capabilities.features.standalone_sflow.supported;
  const netflowSourceNode = nodes["flow-accounting netflow source-address"] === true;
  const netflowTimeoutNode = nodes["flow-accounting netflow active-timeout"] === true;
  const serverSourceNode = nodes["flow-accounting netflow server source-address"] === true;
  const sflowEgressNode = nodes["sflow enable-egress"] === true;

  const [busy, setBusy] = useState(false);

  const save = async (batches: SystemBatch[], done: string, fail: (message: string) => void) => {
    const staged = beginSave();
    setBusy(true);
    try {
      const failed = failedSaveMessage(await systemSettingsService.applyBatches(batches), tc("saveFailed"));
      if (failed) {
        fail(failed);
        return false;
      }
      if (staged()) toast.staged(done);
      onRefresh();
      return true;
    } catch (err) {
      fail(thrownMessage(err, tc("unexpectedError")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Confirm before removing.
  const [pending, setPending] = useState<Pending | null>(null);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const ask = (next: Pending) => {
    setPending(next);
    setPendingError(null);
    setPendingOpen(true);
  };
  const confirmPending = async () => {
    if (!pending) return;
    if (await save([pending.batch], pending.done, setPendingError)) setPendingOpen(false);
  };

  const askRemoveFlowAccounting = () =>
    ask({
      title: t("flow.removeFlow"),
      message: t("flow.removeFlowConfirm"),
      batch: flowAccountingDeleteBatch(),
      done: t("flow.flowRemoved"),
    });

  // Flow accounting: interfaces, egress, VRF
  const flowConfigured = config.flow_accounting !== null;
  const loadedFlow = flowAccountingDraft(config);
  const [editingFlow, setEditingFlow] = useState(false);
  const [flow, setFlow] = useState(loadedFlow);
  const [flowError, setFlowError] = useState<string | null>(null);

  const saveFlow = async () => {
    const used = flowConfigured || flow.enableEgress || flow.vrf.trim() !== "";
    if (used && flow.interfaces.length === 0) {
      setFlowError(flowConfigured ? t("flow.lastInterface") : t("flow.interfaceRequired"));
      return;
    }
    setFlowError(null);
    if (await save([flowAccountingBatch(loadedFlow, flow)], t("flow.flowSaved"), setFlowError)) setEditingFlow(false);
  };

  // NetFlow settings
  const netflow = config.flow_accounting?.netflow ?? null;
  const loadedNetflow = netflowDraft(config);
  const [editingNetflow, setEditingNetflow] = useState(false);
  const [nf, setNf] = useState(loadedNetflow);
  const [netflowError, setNetflowError] = useState<string | null>(null);

  const saveNetflow = async () => {
    if (!validEngineId(nf.engineId)) {
      setNetflowError(t("flow.engineIdInvalid"));
      return;
    }
    if (netflowSourceNode && !validToken(nf.sourceAddress)) {
      setNetflowError(tc("noSpacesOrCommas", { field: tc("sourceAddress") }));
      return;
    }
    const problem = rangeProblem([
      [t("flow.maxFlows"), nf.maxFlows, NETFLOW_U32_RANGE],
      [t("flow.samplingRate"), nf.samplingRate, NETFLOW_U32_RANGE],
      ...(netflowTimeoutNode
        ? ([
            [t("flow.activeTimeout"), nf.activeTimeout, NETFLOW_FLOW_TIMEOUT_RANGE],
            [t("flow.inactiveTimeout"), nf.inactiveTimeout, NETFLOW_FLOW_TIMEOUT_RANGE],
          ] as [string, string, typeof NETFLOW_FLOW_TIMEOUT_RANGE][])
        : []),
    ]);
    if (problem) {
      setNetflowError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setNetflowError(null);
    const batch = netflowBatch(loadedNetflow, nf, { sourceAddress: netflowSourceNode, timeouts: netflowTimeoutNode });
    if (await save([batch], t("flow.netflowSaved"), setNetflowError)) setEditingNetflow(false);
  };

  // sFlow settings
  const sflowExported = sflowExport(config, standalone);
  const loadedSflow = sflowDraft(config, standalone);
  const [editingSflow, setEditingSflow] = useState(false);
  const [sf, setSf] = useState<SflowDraft>(loadedSflow);
  const [sflowError, setSflowError] = useState<string | null>(null);
  /** 1.4: the sFlow export leaves sit under flow-accounting, which needs an interface. */
  const exportNeedsFlow = !standalone && loadedFlow.interfaces.length === 0 ? t("flow.exportNeedsFlowInterface") : null;

  const saveSflow = async () => {
    const systemLeaves = [sf.agentInterface, sf.dropMonitorLimit, sf.polling, sf.vrf, ...(standalone ? [sf.agentAddress, sf.samplingRate] : [])];
    const systemUsed = config.sflow !== null || sf.enableEgress || systemLeaves.some((value) => value.trim() !== "");
    if (systemUsed && sf.interfaces.length === 0) {
      setSflowError(config.sflow !== null ? t("flow.lastSflowInterface") : t("flow.sflowInterfaceRequired"));
      return;
    }
    const exportChanged = sf.agentAddress.trim() !== loadedSflow.agentAddress || sf.samplingRate.trim() !== loadedSflow.samplingRate;
    if (exportNeedsFlow && exportChanged && (sf.agentAddress.trim() || sf.samplingRate.trim())) {
      setSflowError(exportNeedsFlow);
      return;
    }
    if (!validToken(sf.agentAddress)) {
      setSflowError(tc("noSpacesOrCommas", { field: t("flow.agentAddress") }));
      return;
    }
    const problem = rangeProblem([
      [t("flow.dropMonitorLimit"), sf.dropMonitorLimit, SFLOW_DROP_MONITOR_LIMIT_RANGE],
      [t("flow.polling"), sf.polling, SFLOW_POLLING_RANGE],
      [t("flow.samplingRate"), sf.samplingRate, SFLOW_SAMPLING_RATE_RANGE],
    ]);
    if (problem) {
      setSflowError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setSflowError(null);
    if (await save([sflowBatch(loadedSflow, sf, sflowEgressNode)], t("flow.sflowSaved"), setSflowError)) setEditingSflow(false);
  };

  // Collector modal
  const [collectorKind, setCollectorKind] = useState<CollectorKind>("netflow");
  const [collectorLoaded, setCollectorLoaded] = useState<NetflowServerDraft | null>(null);
  const [collectorOpen, setCollectorOpen] = useState(false);
  const [collectorKey, setCollectorKey] = useState(0);
  const openCollector = (kind: CollectorKind, loaded: NetflowServerDraft | null) => {
    setCollectorKind(kind);
    setCollectorLoaded(loaded);
    setCollectorKey((key) => key + 1);
    setCollectorOpen(true);
  };
  const netflowServers = netflow?.servers ?? [];
  const sflowServers = sflowExported?.servers ?? [];

  const askRemoveCollector = (kind: CollectorKind, server: string) => {
    if (kind === "sflow") {
      ask({
        title: t("flow.removeSflowTitle"),
        message: t("flow.removeCollectorConfirm", { server }),
        batch: sflowServerDeleteBatch(server),
        done: t("flow.serverRemoved", { server }),
      });
      return;
    }
    const batch = netflowServerDeleteBatch(config, server);
    const removesAll = batch.ops.some((op) => op.op === "delete_flow_accounting");
    ask({
      title: removesAll ? t("flow.removeFlow") : t("flow.removeNetflowTitle"),
      message: removesAll ? t("flow.lastServerConfirm", { server }) : t("flow.removeCollectorConfirm", { server }),
      batch,
      done: removesAll ? t("flow.flowRemoved") : t("flow.serverRemoved", { server }),
    });
  };

  const editButtons = (editing: boolean, start: () => void, cancel: () => void, submit: () => void) =>
    !isReadOnly && (
      editing ? (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={cancel} disabled={busy}>{tc("cancel")}</Button>
          <Button size="sm" onClick={submit} disabled={busy}>{busy ? tc("saving") : tc("save")}</Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={start} disabled={busy}>
          <Edit2 className="h-4 w-4 mr-2" />{tc("edit")}
        </Button>
      )
    );

  const collectorTable = (kind: CollectorKind) => {
    const servers: NetflowServer[] = kind === "netflow"
      ? netflowServers
      : sflowServers.map((server) => ({ source_address: null, source_interface: null, ...server }));
    const sources = kind === "netflow" && serverSourceNode;
    const columns = 2 + (sources ? 2 : 0) + (isReadOnly ? 0 : 1);
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tc("server")}</TableHead>
            <TableHead>{tc("port")}</TableHead>
            {sources && <TableHead>{tc("sourceAddress")}</TableHead>}
            {sources && <TableHead>{t("flow.sourceInterface")}</TableHead>}
            {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {servers.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="text-center text-muted-foreground py-6">
                {kind === "netflow" ? t("flow.noNetflowCollectors") : t("flow.noSflowCollectors")}
              </TableCell>
            </TableRow>
          ) : (
            servers.map((server) => (
              <TableRow key={server.server}>
                <TableCell className="font-mono">{server.server}</TableCell>
                <TableCell>{server.port ?? <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                {sources && (
                  <TableCell className="font-mono">{server.source_address ?? "—"}</TableCell>
                )}
                {sources && (
                  <TableCell className="font-mono">{server.source_interface ?? "—"}</TableCell>
                )}
                {!isReadOnly && (
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={tc("edit")}
                      onClick={() =>
                        openCollector(kind, netflowServerDraft(server))
                      }
                    >
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={tc("removeValue", { value: server.server })}
                      className="text-destructive hover:text-destructive"
                      onClick={() => askRemoveCollector(kind, server.server)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    );
  };

  return (
    <div className="space-y-6">
      {/* Flow accounting */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{tg("page.tabs.flowAccounting")}</CardTitle>
              <CardDescription>{t("flow.interfacesDescription")}</CardDescription>
            </div>
            <div className="flex gap-2">
              {!isReadOnly && flowConfigured && !editingFlow && (
                <Button variant="outline" size="sm" disabled={busy} className="text-destructive" onClick={askRemoveFlowAccounting}>
                  <Trash2 className="h-4 w-4 mr-2" />{t("flow.removeFlow")}
                </Button>
              )}
              {editButtons(
                editingFlow,
                () => { setFlow(loadedFlow); setFlowError(null); setEditingFlow(true); },
                () => { setEditingFlow(false); setFlowError(null); },
                saveFlow,
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={flowError} />
          <div className="space-y-2">
            <Label htmlFor="flow-interfaces" className="text-xs">{t("flow.interfaces")}</Label>
            {editingFlow ? (
              <InterfaceMultiSelect
                id="flow-interfaces"
                values={flow.interfaces}
                onChange={(interfaces) => setFlow({ ...flow, interfaces })}
              />
            ) : loadedFlow.interfaces.length === 0 ? (
              <p id="flow-interfaces" className="text-sm text-muted-foreground">{t("flow.noInterfaces")}</p>
            ) : (
              <div id="flow-interfaces" className="flex flex-wrap gap-2">
                {loadedFlow.interfaces.map((name) => <Badge key={name} variant="secondary" className="font-mono">{name}</Badge>)}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center gap-2">
              <Checkbox
                id="flow-enable-egress"
                checked={editingFlow ? flow.enableEgress : loadedFlow.enableEgress}
                disabled={!editingFlow}
                onCheckedChange={(value) => setFlow({ ...flow, enableEgress: value === true })}
              />
              <Label htmlFor="flow-enable-egress">{t("flow.enableEgress")}</Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="flow-vrf" className="text-xs">{tc("vrf")}</Label>
              {editingFlow ? (
                <VrfSelect id="flow-vrf" value={flow.vrf} onValueChange={(vrf) => setFlow({ ...flow, vrf })} />
              ) : (
                <p id="flow-vrf" className="text-sm font-medium font-mono">
                  {loadedFlow.vrf || <span className="text-muted-foreground font-sans">{tc("none")}</span>}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* NetFlow settings */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("flow.netflowTitle")}</CardTitle>
              <CardDescription>{t("flow.netflowDescription")}</CardDescription>
            </div>
            {editButtons(
              editingNetflow,
              () => { setNf(loadedNetflow); setNetflowError(null); setEditingNetflow(true); },
              () => { setEditingNetflow(false); setNetflowError(null); },
              saveNetflow,
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={netflowError} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="netflow-version" className="text-xs">{t("flow.version")}</Label>
              {editingNetflow ? (
                <NamedListSelect
                  id="netflow-version"
                  value={nf.version}
                  names={capabilities.values.netflow_versions}
                  onValueChange={(version) => setNf({ ...nf, version })}
                  noneLabel={tc("default")}
                />
              ) : (
                <p id="netflow-version" className="text-sm font-medium font-mono">
                  {loadedNetflow.version || <span className="text-muted-foreground font-sans">{tc("default")}</span>}
                </p>
              )}
            </div>
            <ValueField
              id="netflow-engine-id"
              label={t("flow.engineId")}
              editing={editingNetflow}
              value={nf.engineId}
              loaded={loadedNetflow.engineId}
              onChange={(engineId) => setNf({ ...nf, engineId })}
            />
            <ValueField
              id="netflow-max-flows"
              label={t("flow.maxFlows")}
              editing={editingNetflow}
              numeric
              value={nf.maxFlows}
              loaded={loadedNetflow.maxFlows}
              onChange={(maxFlows) => setNf({ ...nf, maxFlows })}
            />
            <ValueField
              id="netflow-sampling-rate"
              label={t("flow.samplingRate")}
              editing={editingNetflow}
              numeric
              value={nf.samplingRate}
              loaded={loadedNetflow.samplingRate}
              onChange={(samplingRate) => setNf({ ...nf, samplingRate })}
            />
            {netflowSourceNode && (
              <ValueField
                id="netflow-source-address"
                label={tc("sourceAddress")}
                editing={editingNetflow}
                value={nf.sourceAddress}
                loaded={loadedNetflow.sourceAddress}
                onChange={(sourceAddress) => setNf({ ...nf, sourceAddress })}
              />
            )}
            {netflowTimeoutNode && (
              <>
                <ValueField
                  id="netflow-active-timeout"
                  label={t("flow.activeTimeout")}
                  editing={editingNetflow}
                  numeric
                  value={nf.activeTimeout}
                  loaded={loadedNetflow.activeTimeout}
                  onChange={(activeTimeout) => setNf({ ...nf, activeTimeout })}
                />
                <ValueField
                  id="netflow-inactive-timeout"
                  label={t("flow.inactiveTimeout")}
                  editing={editingNetflow}
                  numeric
                  value={nf.inactiveTimeout}
                  loaded={loadedNetflow.inactiveTimeout}
                  onChange={(inactiveTimeout) => setNf({ ...nf, inactiveTimeout })}
                />
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* NetFlow collectors */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("flow.netflowCollectors")}</CardTitle>
              <CardDescription>{t("flow.netflowCollectorsDescription")}</CardDescription>
            </div>
            {!isReadOnly && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => openCollector("netflow", null)}>
                <Plus className="h-4 w-4 mr-2" />{tc("addServer")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>{collectorTable("netflow")}</CardContent>
      </Card>

      {/* sFlow settings */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("flow.sflowTitle")}</CardTitle>
              <CardDescription>{t("flow.sflowDescription")}</CardDescription>
            </div>
            <div className="flex gap-2">
              {!isReadOnly && config.sflow !== null && !editingSflow && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  className="text-destructive"
                  onClick={() =>
                    ask({
                      title: t("flow.removeSflow"),
                      message: t("flow.removeSflowConfirm"),
                      batch: sflowDeleteBatch(),
                      done: t("flow.sflowRemoved"),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4 mr-2" />{t("flow.removeSflow")}
                </Button>
              )}
              {editButtons(
                editingSflow,
                () => { setSf(loadedSflow); setSflowError(null); setEditingSflow(true); },
                () => { setEditingSflow(false); setSflowError(null); },
                saveSflow,
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={sflowError} />
          <div className="space-y-2">
            <Label htmlFor="sflow-interfaces" className="text-xs">{t("flow.interfaces")}</Label>
            {editingSflow ? (
              <InterfaceMultiSelect
                id="sflow-interfaces"
                values={sf.interfaces}
                onChange={(interfaces) => setSf({ ...sf, interfaces })}
              />
            ) : loadedSflow.interfaces.length === 0 ? (
              <p id="sflow-interfaces" className="text-sm text-muted-foreground">{t("flow.noInterfaces")}</p>
            ) : (
              <div id="sflow-interfaces" className="flex flex-wrap gap-2">
                {loadedSflow.interfaces.map((name) => <Badge key={name} variant="secondary" className="font-mono">{name}</Badge>)}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <ValueField
              id="sflow-agent-address"
              label={t("flow.agentAddress")}
              editing={editingSflow}
              value={sf.agentAddress}
              loaded={loadedSflow.agentAddress}
              onChange={(agentAddress) => setSf({ ...sf, agentAddress })}
            />
            <div className="space-y-2">
              <Label htmlFor="sflow-agent-interface" className="text-xs">{t("flow.agentInterface")}</Label>
              {editingSflow ? (
                <InterfaceSelect
                  id="sflow-agent-interface"
                  value={sf.agentInterface}
                  onValueChange={(agentInterface) => setSf({ ...sf, agentInterface })}
                  noneOption={{ label: tc("none"), value: "" }}
                  className="font-mono text-sm"
                />
              ) : (
                <p id="sflow-agent-interface" className="text-sm font-medium font-mono">
                  {loadedSflow.agentInterface || <span className="text-muted-foreground font-sans">{tc("notSet")}</span>}
                </p>
              )}
            </div>
            <ValueField
              id="sflow-sampling-rate"
              label={t("flow.samplingRate")}
              editing={editingSflow}
              numeric
              value={sf.samplingRate}
              loaded={loadedSflow.samplingRate}
              onChange={(samplingRate) => setSf({ ...sf, samplingRate })}
            />
            <ValueField
              id="sflow-polling"
              label={t("flow.polling")}
              editing={editingSflow}
              numeric
              value={sf.polling}
              loaded={loadedSflow.polling}
              onChange={(polling) => setSf({ ...sf, polling })}
            />
            <ValueField
              id="sflow-drop-monitor-limit"
              label={t("flow.dropMonitorLimit")}
              editing={editingSflow}
              numeric
              value={sf.dropMonitorLimit}
              loaded={loadedSflow.dropMonitorLimit}
              onChange={(dropMonitorLimit) => setSf({ ...sf, dropMonitorLimit })}
            />
            <div className="space-y-2">
              <Label htmlFor="sflow-vrf" className="text-xs">{tc("vrf")}</Label>
              {editingSflow ? (
                <VrfSelect id="sflow-vrf" value={sf.vrf} onValueChange={(vrf) => setSf({ ...sf, vrf })} />
              ) : (
                <p id="sflow-vrf" className="text-sm font-medium font-mono">
                  {loadedSflow.vrf || <span className="text-muted-foreground font-sans">{tc("none")}</span>}
                </p>
              )}
            </div>
            {sflowEgressNode && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="sflow-enable-egress"
                  checked={editingSflow ? sf.enableEgress : loadedSflow.enableEgress}
                  disabled={!editingSflow}
                  onCheckedChange={(value) => setSf({ ...sf, enableEgress: value === true })}
                />
                <Label htmlFor="sflow-enable-egress">{t("flow.enableEgress")}</Label>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* sFlow collectors */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("flow.sflowCollectors")}</CardTitle>
              <CardDescription>{t("flow.sflowCollectorsDescription")}</CardDescription>
            </div>
            {!isReadOnly && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => openCollector("sflow", null)}>
                <Plus className="h-4 w-4 mr-2" />{tc("addServer")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>{collectorTable("sflow")}</CardContent>
      </Card>

      <CollectorModal
        key={collectorKey}
        open={collectorOpen}
        onOpenChange={setCollectorOpen}
        kind={collectorKind}
        loaded={collectorLoaded}
        existing={(collectorKind === "netflow" ? netflowServers : sflowServers).map((server) => server.server)}
        serverSourceNode={serverSourceNode}
        blocked={collectorKind === "sflow" ? exportNeedsFlow : null}
        saving={busy}
        save={save}
      />

      <SettingsConfirmDialog
        open={pendingOpen}
        title={pending?.title ?? ""}
        description={pending?.message ?? ""}
        actionLabel={tc("apply")}
        busyLabel={tc("removing")}
        busy={busy}
        error={pendingError}
        onCancel={() => setPendingOpen(false)}
        onConfirm={() => void confirmPending()}
      />
    </div>
  );
}
