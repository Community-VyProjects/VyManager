"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  collectorValues,
  faSflowServerRemovesSflow,
  flowAccountingOps,
  flowAccountingSflowOps,
  flowAccountingSflowValues,
  flowAccountingValues,
  netflowOps,
  netflowServerRemoval,
  netflowValues,
  sflowOps,
  sflowServerRemovesSflow,
  sflowValues,
  type CollectorValues,
  type NetflowServer,
  type SflowServer,
  type SystemCapabilities,
  type SystemConfig,
  type VyOSResponse,
} from "@/lib/api/system-settings";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import {
  EditableCard,
  FlagField,
  InterfaceField,
  InterfacesField,
  ListField,
  TextField,
  VrfField,
  useCardDraft,
  useSettingsSave,
  type SettingsRun,
} from "./EditableCard";
import {
  NETFLOW_FLOW_TIMEOUT_RANGE,
  NETFLOW_SERVER_PORT_RANGE,
  NETFLOW_U32_RANGE,
  collectorProblem,
  faSflowProblem,
  sflowProblem,
  validEngineId,
  validToken,
} from "./log-flow-form";
import { rangeProblem, type NumberBounds } from "./settings-ranges";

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
  send: () => Promise<VyOSResponse>;
  done: string;
}

/** NetFlow, `system sflow`, and the 1.4 `flow-accounting sflow` collectors. */
type CollectorKind = "netflow" | "sflow" | "faSflow";

/** The agent-address value that lets the router pick its own address. */
const AUTO_AGENT_ADDRESS = "auto";

interface CollectorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: CollectorKind;
  /** The collector edited, or null to add one. */
  loaded: CollectorValues | null;
  existing: string[];
  /** No flow accounting / sFlow yet: the first collector comes with the interfaces, in one commit. */
  create: boolean;
  /** Setting up flow accounting without a NetFlow collector is allowed (1.4). */
  serverOptional: boolean;
  /** NetFlow server source-address / source-interface (1.5). */
  serverSourceNode: boolean;
  /** Absent where the device lacks the leaf (the card is hidden there). */
  portRange: NumberBounds | undefined;
  /** Set when a new collector cannot be saved yet (its tree needs an interface first). */
  blocked: string | null;
  saving: boolean;
  run: SettingsRun;
}

/** Add or edit a collector; only changed leaves are sent. */
function CollectorModal({
  open,
  onOpenChange,
  kind,
  loaded,
  existing,
  create,
  serverOptional,
  serverSourceNode,
  portRange,
  blocked,
  saving,
  run,
}: CollectorModalProps) {
  const t = useTranslations("systemFlowArchive");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<CollectorValues>(loaded ?? collectorValues(null));
  const [interfaces, setInterfaces] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const sourceFields = kind === "netflow" && serverSourceNode;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const submit = async () => {
    const server = draft.server.trim();
    const setup = create
      ? kind === "sflow"
        ? { kind: "sflow" as const, interfaces, serverOptional: false }
        : { kind: "netflow" as const, interfaces, serverOptional }
      : null;
    const problem = collectorProblem(draft, setup);
    if (problem) {
      setError(t(`flow.${problem}`));
      return;
    }
    if (!loaded && existing.includes(server)) {
      setError(tc("alreadyConfigured", { name: server }));
      return;
    }
    if (!loaded && blocked) {
      setError(blocked);
      return;
    }
    const range = portRange ? rangeProblem([[tc("port"), draft.port, portRange]]) : null;
    if (range) {
      setError(tc("rangeError", { ...range }));
      return;
    }
    if (sourceFields && !validToken(draft.sourceAddress)) {
      setError(tc("noSpacesOrCommas", { field: tc("sourceAddress") }));
      return;
    }
    setError(null);
    const after = { ...draft, server };
    const send = () => {
      if (create && kind === "sflow") return systemSettingsService.createSflow(interfaces, after);
      if (create) return systemSettingsService.createFlowAccounting(interfaces, server ? after : null, serverSourceNode);
      if (kind === "netflow") return systemSettingsService.saveNetflowServer(loaded, after, serverSourceNode);
      if (kind === "sflow") return systemSettingsService.saveSflowServer(loaded, after);
      return systemSettingsService.saveFlowAccountingSflowServer(loaded, after);
    };
    const done = !create ? t("flow.serverSaved", { server }) : kind === "sflow" ? t("flow.sflowSaved") : t("flow.flowSaved");
    if (await run(send, done, setError)) onOpenChange(false);
  };

  const title = create
    ? kind === "sflow"
      ? t("flow.setupSflow")
      : t("flow.setup")
    : {
        netflow: loaded ? t("flow.editNetflowServer") : t("flow.addNetflowServer"),
        sflow: loaded ? t("flow.editSflowServer") : t("flow.addSflowServer"),
        faSflow: loaded ? t("flow.editFaSflowServer") : t("flow.addFaSflowServer"),
      }[kind];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <FormErrorLine message={error} />
          {create && (
            <div className="space-y-1">
              <Label htmlFor="collector-flow-interfaces" className="text-xs">{t("flow.interfaces")}</Label>
              <InterfaceMultiSelect id="collector-flow-interfaces" values={interfaces} onChange={setInterfaces} />
            </div>
          )}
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
                placeholder={portRange ? tc("rangePlaceholder", { ...portRange }) : undefined}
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
                <Label htmlFor="collector-source-interface" className="text-xs">{tc("sourceInterface")}</Label>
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
  const { versioned_nodes: nodes, ranges } = capabilities;
  const netflowSourceNode = nodes["flow-accounting netflow source-address"] === true;
  const netflowTimeoutNode = nodes["flow-accounting netflow active-timeout"] === true;
  const serverSourceNode = nodes["flow-accounting netflow server source-address"] === true;
  const faSflowNode = nodes["flow-accounting sflow"] === true;
  const sflowEgressNode = nodes["sflow enable-egress"] === true;
  const netflowOptional = capabilities.netflow_optional === true;

  const { busy, run } = useSettingsSave(onRefresh);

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
    if (await run(pending.send, pending.done, setPendingError, tc("deleteFailed"))) setPendingOpen(false);
  };

  // Flow accounting: interfaces, egress, VRF. A new one is set up with its first NetFlow collector.
  const flowConfigured = config.flow_accounting !== null;
  const loadedFlow = flowAccountingValues(config);
  /** The NetFlow and 1.4 flow-accounting sFlow trees sit below flow accounting, which needs an interface. */
  const needsFlowInterface = loadedFlow.interfaces.length === 0 ? t("flow.exportNeedsFlowInterface") : null;
  const flow = useCardDraft({
    loaded: loadedFlow,
    opsOf: flowAccountingOps,
    save: (before, after) => systemSettingsService.saveFlowAccounting(before, after),
    check: (draft) => (draft.interfaces.length === 0 ? t("flow.lastInterface") : null),
    savedToast: t("flow.flowSaved"),
    onRefresh,
  });

  // NetFlow settings
  const netflowServers = config.flow_accounting?.netflow?.servers ?? [];
  const netflow = useCardDraft({
    loaded: netflowValues(config),
    opsOf: (before, after) => netflowOps(before, after, { sourceAddress: netflowSourceNode, timeouts: netflowTimeoutNode }),
    save: (before, after) =>
      systemSettingsService.saveNetflow(before, after, { sourceAddress: netflowSourceNode, timeouts: netflowTimeoutNode }),
    check: (draft) => {
      if (needsFlowInterface) return needsFlowInterface;
      if (netflowServers.length === 0) return t("flow.netflowNeedsCollector");
      if (!validEngineId(draft.engineId)) return t("flow.engineIdInvalid");
      if (netflowSourceNode && !validToken(draft.sourceAddress)) return tc("noSpacesOrCommas", { field: tc("sourceAddress") });
      const range = rangeProblem([
        [t("flow.maxFlows"), draft.maxFlows, NETFLOW_U32_RANGE],
        [t("flow.samplingRate"), draft.samplingRate, NETFLOW_U32_RANGE],
        ...(netflowTimeoutNode
          ? ([
              [t("flow.activeTimeout"), draft.activeTimeout, NETFLOW_FLOW_TIMEOUT_RANGE],
              [t("flow.inactiveTimeout"), draft.inactiveTimeout, NETFLOW_FLOW_TIMEOUT_RANGE],
            ] as [string, string, NumberBounds][])
          : []),
      ]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("flow.netflowSaved"),
    onRefresh,
  });

  // 1.4 flow-accounting sFlow
  const faSflowRateRange = ranges.flow_accounting_sflow_sampling_rate;
  const faSflowServers = config.flow_accounting?.sflow?.servers ?? [];
  const faSflow = useCardDraft({
    loaded: flowAccountingSflowValues(config),
    opsOf: flowAccountingSflowOps,
    save: (before, after) => systemSettingsService.saveFlowAccountingSflow(before, after),
    check: (draft) => {
      if (needsFlowInterface) return needsFlowInterface;
      const problem = faSflowProblem(draft, faSflowServers.length);
      if (problem) return t(`flow.${problem}`);
      if (!validToken(draft.agentAddress)) return tc("noSpacesOrCommas", { field: t("flow.agentAddress") });
      const range = faSflowRateRange ? rangeProblem([[t("flow.samplingRate"), draft.samplingRate, faSflowRateRange]]) : null;
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("flow.faSflowSaved"),
    onRefresh,
  });

  // sFlow (`system sflow`). A new one is set up with its interfaces and first collector.
  const sflowConfigured = config.sflow !== null;
  const sflowServers = config.sflow?.servers ?? [];
  const sflow = useCardDraft({
    loaded: sflowValues(config),
    opsOf: (before, after) => sflowOps(before, after, sflowEgressNode),
    save: (before, after) => systemSettingsService.saveSflow(before, after, sflowEgressNode),
    check: (draft) => {
      const problem = sflowProblem(draft, sflowServers.length);
      if (problem) return t(`flow.${problem}`);
      if (!validToken(draft.agentAddress)) return tc("noSpacesOrCommas", { field: t("flow.agentAddress") });
      const range = rangeProblem([
        [t("flow.dropMonitorLimit"), draft.dropMonitorLimit, ranges.sflow_drop_monitor_limit],
        [t("flow.polling"), draft.polling, ranges.sflow_polling],
        [t("flow.samplingRate"), draft.samplingRate, ranges.sflow_sampling_rate],
      ]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("flow.sflowSaved"),
    onRefresh,
  });

  // Collector modal
  const [collectorKind, setCollectorKind] = useState<CollectorKind>("netflow");
  const [collectorLoaded, setCollectorLoaded] = useState<CollectorValues | null>(null);
  const [collectorOpen, setCollectorOpen] = useState(false);
  const [collectorKey, setCollectorKey] = useState(0);
  const openCollector = (kind: CollectorKind, loaded: CollectorValues | null) => {
    setCollectorKind(kind);
    setCollectorLoaded(loaded);
    setCollectorKey((key) => key + 1);
    setCollectorOpen(true);
  };
  const serversOf = (kind: CollectorKind): (NetflowServer | SflowServer)[] =>
    ({ netflow: netflowServers, sflow: sflowServers, faSflow: faSflowServers })[kind];
  const portRangeOf = (kind: CollectorKind): NumberBounds | undefined =>
    ({
      netflow: NETFLOW_SERVER_PORT_RANGE,
      sflow: ranges.sflow_server_port,
      faSflow: ranges.flow_accounting_sflow_server_port,
    })[kind];
  const askRemoveCollector = (kind: CollectorKind, server: string) => {
    if (kind === "netflow") {
      const removal = netflowServerRemoval(config, server, netflowOptional);
      ask({
        title: { server: t("flow.removeNetflowTitle"), netflow: t("flow.removeNetflow"), flowAccounting: t("flow.removeFlow") }[removal],
        message: {
          server: t("flow.removeCollectorConfirm", { server }),
          netflow: t("flow.lastNetflowServerConfirm", { server }),
          flowAccounting: t("flow.lastServerConfirm", { server }),
        }[removal],
        send: () => systemSettingsService.deleteNetflowServer(config, server, netflowOptional),
        done: { server: t("flow.serverRemoved", { server }), netflow: t("flow.netflowRemoved"), flowAccounting: t("flow.flowRemoved") }[
          removal
        ],
      });
      return;
    }
    if (kind === "sflow") {
      const last = sflowServerRemovesSflow(config, server);
      ask({
        title: last ? t("flow.removeSflow") : t("flow.removeSflowTitle"),
        message: last ? t("flow.lastSflowServerConfirm", { server }) : t("flow.removeCollectorConfirm", { server }),
        send: () => systemSettingsService.deleteSflowServer(config, server),
        done: last ? t("flow.sflowRemoved") : t("flow.serverRemoved", { server }),
      });
      return;
    }
    const last = faSflowServerRemovesSflow(config, server);
    ask({
      title: last ? t("flow.removeFaSflow") : t("flow.removeFaSflowTitle"),
      message: last ? t("flow.lastFaSflowServerConfirm", { server }) : t("flow.removeCollectorConfirm", { server }),
      send: () => systemSettingsService.deleteFlowAccountingSflowServer(config, server),
      done: last ? t("flow.faSflowRemoved") : t("flow.serverRemoved", { server }),
    });
  };

  const collectorCard = (kind: CollectorKind, title: string, empty: string) => {
    const servers = serversOf(kind);
    const sources = kind === "netflow" && serverSourceNode;
    const columns = 2 + (sources ? 2 : 0) + (isReadOnly ? 0 : 1);
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{title}</CardTitle>
            {!isReadOnly && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => openCollector(kind, null)}>
                <Plus className="h-4 w-4 mr-2" />{tc("addServer")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("server")}</TableHead>
                <TableHead>{tc("port")}</TableHead>
                {sources && <TableHead>{tc("sourceAddress")}</TableHead>}
                {sources && <TableHead>{tc("sourceInterface")}</TableHead>}
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {servers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={columns} className="text-center text-muted-foreground py-6">
                    {empty}
                  </TableCell>
                </TableRow>
              ) : (
                servers.map((server) => {
                  const row = collectorValues(server);
                  return (
                    <TableRow key={row.server}>
                      <TableCell className="font-mono">{row.server}</TableCell>
                      <TableCell>{row.port || <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                      {sources && <TableCell className="font-mono">{row.sourceAddress || "—"}</TableCell>}
                      {sources && <TableCell className="font-mono">{row.sourceInterface || "—"}</TableCell>}
                      {!isReadOnly && (
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={tc("edit")}
                            onClick={() => openCollector(kind, row)}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={tc("removeValue", { value: row.server })}
                            className="text-destructive hover:text-destructive"
                            onClick={() => askRemoveCollector(kind, row.server)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  };

  const removeButton = (label: string, onClick: () => void) => (
    <Button variant="outline" size="sm" disabled={busy} className="text-destructive" onClick={onClick}>
      <Trash2 className="h-4 w-4 mr-2" />{label}
    </Button>
  );

  return (
    <div className="space-y-6">
      {/* Flow accounting */}
      <EditableCard
        title={tg("page.tabs.flowAccounting")}
        card={flow}
        canEdit={!isReadOnly && flowConfigured}
        actions={
          isReadOnly ? null : flowConfigured ? (
            removeButton(t("flow.removeFlow"), () =>
              ask({
                title: t("flow.removeFlow"),
                message: t("flow.removeFlowConfirm"),
                send: () => systemSettingsService.deleteFlowAccounting(),
                done: t("flow.flowRemoved"),
              }),
            )
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => openCollector("netflow", null)}>
              <Plus className="h-4 w-4 mr-2" />{t("flow.setup")}
            </Button>
          )
        }
      >
        <InterfacesField
          id="flow-interfaces"
          label={t("flow.interfaces")}
          values={flow.shown.interfaces}
          editing={flow.editing}
          onChange={(interfaces) => flow.update({ interfaces })}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FlagField
            id="flow-enable-egress"
            label={t("flow.enableEgress")}
            checked={flow.shown.enableEgress}
            editing={flow.editing}
            onChange={(enableEgress) => flow.update({ enableEgress })}
          />
          <VrfField
            id="flow-vrf"
            label={tc("vrf")}
            value={flow.shown.vrf}
            editing={flow.editing}
            onChange={(vrf) => flow.update({ vrf })}
          />
        </div>
      </EditableCard>

      {/* NetFlow settings */}
      <EditableCard title={t("flow.netflowTitle")} card={netflow} canEdit={!isReadOnly && flowConfigured}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <ListField
            id="netflow-version"
            label={t("flow.version")}
            value={netflow.shown.version}
            names={capabilities.values.netflow_versions}
            editing={netflow.editing}
            onChange={(version) => netflow.update({ version })}
          />
          <TextField
            id="netflow-engine-id"
            label={t("flow.engineId")}
            value={netflow.shown.engineId}
            editing={netflow.editing}
            onChange={(engineId) => netflow.update({ engineId })}
          />
          <TextField
            id="netflow-max-flows"
            label={t("flow.maxFlows")}
            value={netflow.shown.maxFlows}
            editing={netflow.editing}
            bounds={NETFLOW_U32_RANGE}
            onChange={(maxFlows) => netflow.update({ maxFlows })}
          />
          <TextField
            id="netflow-sampling-rate"
            label={t("flow.samplingRate")}
            value={netflow.shown.samplingRate}
            editing={netflow.editing}
            bounds={NETFLOW_U32_RANGE}
            onChange={(samplingRate) => netflow.update({ samplingRate })}
          />
          {netflowSourceNode && (
            <TextField
              id="netflow-source-address"
              label={tc("sourceAddress")}
              value={netflow.shown.sourceAddress}
              editing={netflow.editing}
              onChange={(sourceAddress) => netflow.update({ sourceAddress })}
            />
          )}
          {netflowTimeoutNode && (
            <>
              <TextField
                id="netflow-active-timeout"
                label={t("flow.activeTimeout")}
                value={netflow.shown.activeTimeout}
                editing={netflow.editing}
                bounds={NETFLOW_FLOW_TIMEOUT_RANGE}
                onChange={(activeTimeout) => netflow.update({ activeTimeout })}
              />
              <TextField
                id="netflow-inactive-timeout"
                label={t("flow.inactiveTimeout")}
                value={netflow.shown.inactiveTimeout}
                editing={netflow.editing}
                bounds={NETFLOW_FLOW_TIMEOUT_RANGE}
                onChange={(inactiveTimeout) => netflow.update({ inactiveTimeout })}
              />
            </>
          )}
        </div>
      </EditableCard>

      {collectorCard("netflow", t("flow.netflowCollectors"), t("flow.noNetflowCollectors"))}

      {/* 1.4 flow-accounting sFlow */}
      {faSflowNode && (
        <>
          <EditableCard title={t("flow.faSflowTitle")} card={faSflow} canEdit={!isReadOnly && flowConfigured}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                id="fa-sflow-agent-address"
                label={t("flow.agentAddress")}
                value={faSflow.shown.agentAddress}
                editing={faSflow.editing}
                placeholder={AUTO_AGENT_ADDRESS}
                onChange={(agentAddress) => faSflow.update({ agentAddress })}
              />
              <TextField
                id="fa-sflow-sampling-rate"
                label={t("flow.samplingRate")}
                value={faSflow.shown.samplingRate}
                editing={faSflow.editing}
                bounds={faSflowRateRange}
                onChange={(samplingRate) => faSflow.update({ samplingRate })}
              />
            </div>
          </EditableCard>
          {collectorCard("faSflow", t("flow.faSflowCollectors"), t("flow.noSflowCollectors"))}
        </>
      )}

      {/* sFlow settings */}
      <EditableCard
        title={t("flow.sflowTitle")}
        card={sflow}
        canEdit={!isReadOnly && sflowConfigured}
        actions={
          isReadOnly ? null : sflowConfigured ? (
            removeButton(t("flow.removeSflow"), () =>
              ask({
                title: t("flow.removeSflow"),
                message: t("flow.removeSflowConfirm"),
                send: () => systemSettingsService.deleteSflow(),
                done: t("flow.sflowRemoved"),
              }),
            )
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => openCollector("sflow", null)}>
              <Plus className="h-4 w-4 mr-2" />{t("flow.setupSflow")}
            </Button>
          )
        }
      >
        <InterfacesField
          id="sflow-interfaces"
          label={t("flow.interfaces")}
          values={sflow.shown.interfaces}
          editing={sflow.editing}
          onChange={(interfaces) => sflow.update({ interfaces })}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <TextField
            id="sflow-agent-address"
            label={t("flow.agentAddress")}
            value={sflow.shown.agentAddress}
            editing={sflow.editing}
            placeholder={AUTO_AGENT_ADDRESS}
            onChange={(agentAddress) => sflow.update({ agentAddress })}
          />
          <InterfaceField
            id="sflow-agent-interface"
            label={t("flow.agentInterface")}
            value={sflow.shown.agentInterface}
            editing={sflow.editing}
            onChange={(agentInterface) => sflow.update({ agentInterface })}
          />
          <TextField
            id="sflow-sampling-rate"
            label={t("flow.samplingRate")}
            value={sflow.shown.samplingRate}
            editing={sflow.editing}
            bounds={ranges.sflow_sampling_rate}
            onChange={(samplingRate) => sflow.update({ samplingRate })}
          />
          <TextField
            id="sflow-polling"
            label={t("flow.polling")}
            value={sflow.shown.polling}
            editing={sflow.editing}
            bounds={ranges.sflow_polling}
            onChange={(polling) => sflow.update({ polling })}
          />
          <TextField
            id="sflow-drop-monitor-limit"
            label={t("flow.dropMonitorLimit")}
            value={sflow.shown.dropMonitorLimit}
            editing={sflow.editing}
            bounds={ranges.sflow_drop_monitor_limit}
            onChange={(dropMonitorLimit) => sflow.update({ dropMonitorLimit })}
          />
          <VrfField
            id="sflow-vrf"
            label={tc("vrf")}
            value={sflow.shown.vrf}
            editing={sflow.editing}
            onChange={(vrf) => sflow.update({ vrf })}
          />
          {sflowEgressNode && (
            <FlagField
              id="sflow-enable-egress"
              label={t("flow.enableEgress")}
              checked={sflow.shown.enableEgress}
              editing={sflow.editing}
              onChange={(enableEgress) => sflow.update({ enableEgress })}
            />
          )}
        </div>
      </EditableCard>

      {collectorCard("sflow", t("flow.sflowCollectors"), t("flow.noSflowCollectors"))}

      <CollectorModal
        key={collectorKey}
        open={collectorOpen}
        onOpenChange={setCollectorOpen}
        kind={collectorKind}
        loaded={collectorLoaded}
        existing={serversOf(collectorKind).map((server) => server.server)}
        create={(collectorKind === "netflow" && !flowConfigured) || (collectorKind === "sflow" && !sflowConfigured)}
        serverOptional={netflowOptional}
        serverSourceNode={serverSourceNode}
        portRange={portRangeOf(collectorKind)}
        blocked={collectorKind === "faSflow" ? needsFlowInterface : null}
        saving={busy}
        run={run}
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
