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
import { NumberField } from "@/components/ui/number-field";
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
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  type NetflowServer,
  type SflowServer,
  type SystemCapabilities,
  type SystemConfig,
  type VyOSResponse,
} from "@/lib/api/system-settings";
import {
  collectorValues,
  exportRemovalTurnsImtOn,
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
  type FlowAccountingNodes,
  type FlowExport,
  type NetflowNodes,
  type NetflowServerNodes,
  type SflowNodes,
} from "@/lib/api/system-save-ops";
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
  collectorProblem,
  configuredCollector,
  engineIdProblem,
  faSflowProblem,
  flowAccountingProblem,
  sflowProblem,
  validAddress,
} from "./log-flow-form";
import { firstRangeIssue, rangeIssue } from "@/lib/save-issue";
import type { NumberRange } from "@/lib/validators/number-range";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

/** A confirm before a change that removes something on the router. */
interface Pending {
  title: string;
  message: string;
  /** Sends the change against the config on screen when Apply is clicked. */
  send: (current: SystemConfig) => Promise<VyOSResponse>;
  done: string;
}

/** NetFlow, `system sflow`, and the 1.4 `flow-accounting sflow` collectors. */
type CollectorKind = "netflow" | "sflow" | "faSflow";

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
  /** NetFlow server source-address / source-interface leaves this device has (1.5). */
  serverNodes: NetflowServerNodes;
  /** The device has `sflow vpp` (1.5): sFlow can be set up with it instead of an interface. */
  vppNode: boolean;
  /** What 1.4 flow-accounting sFlow holds beside this collector; null for the other kinds. */
  faSflow: { servers: string[]; agentAddress: string } | null;
  /** Absent where the device lacks the leaf (the card is hidden there). */
  portRange: NumberRange | undefined;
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
  serverNodes,
  vppNode,
  faSflow,
  portRange,
  blocked,
  saving,
  run,
}: CollectorModalProps) {
  const t = useTranslations("systemFlowArchive");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<CollectorValues>(loaded ?? collectorValues(null));
  const [interfaces, setInterfaces] = useState<string[]>([]);
  const [vpp, setVpp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sourceAddressField = kind === "netflow" && serverNodes.sourceAddress;
  const sourceInterfaceField = kind === "netflow" && serverNodes.sourceInterface;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const submit = async () => {
    const server = draft.server.trim();
    const setup = create
      ? kind === "sflow"
        ? { kind: "sflow" as const, interfaces, serverOptional: false, vpp: vppNode ? vpp : undefined }
        : { kind: "netflow" as const, interfaces, serverOptional }
      : null;
    const problem = collectorProblem(draft, setup, faSflow);
    if (problem) {
      setError(t(`flow.${problem}`));
      return;
    }
    const configured = loaded ? undefined : configuredCollector(server, existing);
    if (configured !== undefined) {
      setError(tc("alreadyConfigured", { name: configured }));
      return;
    }
    if (!loaded && blocked) {
      setError(blocked);
      return;
    }
    const bad = rangeIssue("rangeError", draft.port, portRange);
    if (bad) {
      setError(tc("rangeError", { field: tc("port"), ...bad.params }));
      return;
    }
    setError(null);
    const after = { ...draft, server };
    const send = () => {
      if (create && kind === "sflow") return systemSettingsService.createSflow(interfaces, vpp, after);
      if (create) return systemSettingsService.createFlowAccounting(interfaces, server ? after : null, serverNodes);
      if (kind === "netflow") return systemSettingsService.saveNetflowServer(loaded, after, serverNodes);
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
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <fieldset disabled={saving} className="min-w-0 space-y-4 py-2">
          {create && (
            <div className="space-y-1">
              <Label htmlFor="collector-flow-interfaces" className="text-xs">{t("flow.interfaces")}</Label>
              <InterfaceMultiSelect id="collector-flow-interfaces" values={interfaces} onChange={setInterfaces} disabled={saving} />
            </div>
          )}
          {create && kind === "sflow" && vppNode && (
            <FlagField id="collector-sflow-vpp" label={t("flow.vpp")} checked={vpp} editing onChange={setVpp} />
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
            <NumberField
              id="collector-port"
              label={tc("port")}
              value={draft.port}
              onChange={(port) => setDraft({ ...draft, port })}
              range={portRange}
              className="space-y-1"
              labelClassName="text-xs"
            />
          </div>
          {(sourceAddressField || sourceInterfaceField) && (
            <div className="grid grid-cols-2 gap-3">
              {sourceAddressField && (
                <div className="space-y-1">
                  <Label htmlFor="collector-source-address" className="text-xs">{tc("sourceAddress")}</Label>
                  <Input
                    id="collector-source-address"
                    value={draft.sourceAddress}
                    onChange={(e) => setDraft({ ...draft, sourceAddress: e.target.value })}
                    className="font-mono text-sm"
                  />
                </div>
              )}
              {sourceInterfaceField && (
                <div className="space-y-1">
                  <Label htmlFor="collector-source-interface" className="text-xs">{tc("sourceInterface")}</Label>
                  <InterfaceSelect
                    id="collector-source-interface"
                    value={draft.sourceInterface}
                    onValueChange={(sourceInterface) => setDraft({ ...draft, sourceInterface })}
                    noneOption={{ label: tc("none"), value: "" }}
                    disabled={saving}
                    className="font-mono text-sm"
                  />
                </div>
              )}
            </div>
          )}
        </fieldset>
        <FormErrorLine message={error} />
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
  const netflowNodes: NetflowNodes = {
    sourceAddress: nodes["flow-accounting netflow source-address"] === true,
    activeTimeout: nodes["flow-accounting netflow active-timeout"] === true,
    inactiveTimeout: nodes["flow-accounting netflow inactive-timeout"] === true,
  };
  const serverNodes: NetflowServerNodes = {
    sourceAddress: nodes["flow-accounting netflow server source-address"] === true,
    sourceInterface: nodes["flow-accounting netflow server source-interface"] === true,
  };
  const faSflowNode = nodes["flow-accounting sflow"] === true;
  const flowNodes: FlowAccountingNodes = {
    bufferSize: nodes["flow-accounting buffer-size"] === true,
    disableImt: nodes["flow-accounting disable-imt"] === true,
    packetLength: nodes["flow-accounting packet-length"] === true,
    syslogFacility: nodes["flow-accounting syslog-facility"] === true,
  };
  const sflowNodes: SflowNodes = {
    enableEgress: nodes["sflow enable-egress"] === true,
    vpp: nodes["sflow vpp"] === true,
  };
  /** The `netflow timeout` leaves (1.4). */
  const timers = capabilities.values.netflow_timeouts;
  const netflowOptional = capabilities.netflow_optional === true;

  const { busy, run, confirmRun } = useSettingsSave(onRefresh);

  // Confirm before removing; the pending change outlives close so the text does not flip during the animation.
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ask = (next: Pending) => {
    setPending(next);
    setConfirmOpen(true);
  };
  // Built on every render, so Apply sends against the config shown now.
  const confirm: PageConfirmAction | null = pending && {
    title: pending.title,
    description: pending.message,
    confirmLabel: tc("apply"),
    failedMessage: tc("deleteFailed"),
    destructive: true,
    run: () => confirmRun(() => pending.send(config), pending.done, tc("deleteFailed")),
  };

  // Flow accounting itself. A new one is set up with its first NetFlow collector.
  const flowConfigured = config.flow_accounting !== null;
  const loadedFlow = flowAccountingValues(config);
  /** The NetFlow and 1.4 flow-accounting sFlow trees sit below flow accounting, which needs an interface. */
  const needsFlowInterface = loadedFlow.interfaces.length === 0 ? t("flow.exportNeedsFlowInterface") : null;
  const flow = useCardDraft({
    loaded: loadedFlow,
    opsOf: (before, after) => flowAccountingOps(before, after, flowNodes),
    save: (before, after) => systemSettingsService.saveFlowAccounting(before, after, flowNodes),
    check: (draft) => {
      const exporting = !!config.flow_accounting?.netflow || !!config.flow_accounting?.sflow;
      const problem = flowAccountingProblem(draft, exporting);
      if (problem) return t(`flow.${problem}`);
      const bad = firstRangeIssue(
        { bufferSize: draft.bufferSize, packetLength: draft.packetLength },
        { bufferSize: ranges.flow_accounting_buffer_size, packetLength: ranges.flow_accounting_packet_length },
      );
      if (!bad) return null;
      const labels = { bufferSize: t("flow.bufferSize"), packetLength: t("flow.packetLength") };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("flow.flowSaved"),
    onRefresh,
  });

  // NetFlow settings
  const netflowServers = config.flow_accounting?.netflow?.servers ?? [];
  const netflow = useCardDraft({
    loaded: netflowValues(config, timers),
    opsOf: (before, after) => netflowOps(before, after, netflowNodes),
    save: (before, after) => systemSettingsService.saveNetflow(before, after, netflowNodes),
    check: (draft) => {
      if (needsFlowInterface) return needsFlowInterface;
      if (netflowServers.length === 0) return t("flow.netflowNeedsCollector");
      const engineId = engineIdProblem(draft, { whole: ranges.netflow_engine_id, part: ranges.netflow_engine_id_part });
      if (engineId) return t(`flow.${engineId}`);
      if (netflowNodes.sourceAddress && !validAddress(draft.sourceAddress)) return t("flow.sourceAddressInvalid");
      const bad = firstRangeIssue(
        {
          maxFlows: draft.maxFlows,
          samplingRate: draft.samplingRate,
          activeTimeout: draft.activeTimeout,
          inactiveTimeout: draft.inactiveTimeout,
        },
        {
          maxFlows: ranges.netflow_max_flows,
          samplingRate: ranges.netflow_sampling_rate,
          activeTimeout: netflowNodes.activeTimeout ? ranges.netflow_active_timeout : undefined,
          inactiveTimeout: netflowNodes.inactiveTimeout ? ranges.netflow_inactive_timeout : undefined,
        },
      );
      if (bad) {
        const labels = {
          maxFlows: t("flow.maxFlows"),
          samplingRate: t("flow.samplingRate"),
          activeTimeout: t("flow.activeTimeout"),
          inactiveTimeout: t("flow.inactiveTimeout"),
        };
        return tc("rangeError", { field: labels[bad.field], ...bad.params });
      }
      const badTimer = firstRangeIssue(draft.timeouts, Object.fromEntries(timers.map((timer) => [timer, ranges.netflow_timeout])));
      return badTimer && tc("rangeError", { field: t("flow.timeout", { timer: badTimer.field }), ...badTimer.params });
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
      const problem = faSflowProblem(draft, faSflowServers.map((server) => server.server));
      if (problem) return t(`flow.${problem}`);
      const bad = rangeIssue("rangeError", draft.samplingRate, faSflowRateRange);
      return bad ? tc("rangeError", { field: t("flow.samplingRate"), ...bad.params }) : null;
    },
    savedToast: t("flow.faSflowSaved"),
    onRefresh,
  });

  // sFlow (`system sflow`). A new one is set up with its interfaces and first collector.
  const sflowConfigured = config.sflow !== null;
  const sflowServers = config.sflow?.servers ?? [];
  const sflow = useCardDraft({
    loaded: sflowValues(config),
    opsOf: (before, after) => sflowOps(before, after, sflowNodes),
    save: (before, after) => systemSettingsService.saveSflow(before, after, sflowNodes),
    check: (draft) => {
      const problem = sflowProblem(draft, sflowServers.length, sflowNodes.vpp);
      if (problem) return t(`flow.${problem}`);
      if (!validAddress(draft.agentAddress)) return t("flow.agentAddressInvalid");
      const bad = firstRangeIssue(
        { dropMonitorLimit: draft.dropMonitorLimit, polling: draft.polling, samplingRate: draft.samplingRate },
        {
          dropMonitorLimit: ranges.sflow_drop_monitor_limit,
          polling: ranges.sflow_polling,
          samplingRate: ranges.sflow_sampling_rate,
        },
      );
      if (!bad) return null;
      const labels = {
        dropMonitorLimit: t("flow.dropMonitorLimit"),
        polling: t("flow.polling"),
        samplingRate: t("flow.samplingRate"),
      };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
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
  const portRangeOf = (kind: CollectorKind): NumberRange | undefined =>
    ({
      netflow: ranges.netflow_server_port,
      sflow: ranges.sflow_server_port,
      faSflow: ranges.flow_accounting_sflow_server_port,
    })[kind];
  /** The confirm text of a last collector, naming the in-memory table where its removal turns that back on. */
  const withImt = (message: string, removed: FlowExport) =>
    exportRemovalTurnsImtOn(config, removed) ? t("flow.imtTurnedOn", { message }) : message;
  const askRemoveCollector = (kind: CollectorKind, server: string) => {
    if (kind === "netflow") {
      const removal = netflowServerRemoval(config, server, netflowOptional);
      ask({
        title: { server: t("flow.removeNetflowTitle"), netflow: t("flow.removeNetflow"), flowAccounting: t("flow.removeFlow") }[removal],
        message: {
          server: t("flow.removeCollectorConfirm", { server }),
          netflow: withImt(t("flow.lastNetflowServerConfirm", { server }), "netflow"),
          flowAccounting: t("flow.lastServerConfirm", { server }),
        }[removal],
        send: (current) => systemSettingsService.deleteNetflowServer(current, server, netflowOptional),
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
        send: (current) => systemSettingsService.deleteSflowServer(current, server),
        done: last ? t("flow.sflowRemoved") : t("flow.serverRemoved", { server }),
      });
      return;
    }
    const last = faSflowServerRemovesSflow(config, server);
    ask({
      title: last ? t("flow.removeFaSflow") : t("flow.removeFaSflowTitle"),
      message: last ? withImt(t("flow.lastFaSflowServerConfirm", { server }), "sflow") : t("flow.removeCollectorConfirm", { server }),
      send: (current) => systemSettingsService.deleteFlowAccountingSflowServer(current, server),
      done: last ? t("flow.faSflowRemoved") : t("flow.serverRemoved", { server }),
    });
  };

  const collectorCard = (kind: CollectorKind, title: string, empty: string) => {
    const servers = serversOf(kind);
    const sourceAddresses = kind === "netflow" && serverNodes.sourceAddress;
    const sourceInterfaces = kind === "netflow" && serverNodes.sourceInterface;
    const columns = 2 + Number(sourceAddresses) + Number(sourceInterfaces) + (isReadOnly ? 0 : 1);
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
                {sourceAddresses && <TableHead>{tc("sourceAddress")}</TableHead>}
                {sourceInterfaces && <TableHead>{tc("sourceInterface")}</TableHead>}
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
                      {sourceAddresses && <TableCell className="font-mono">{row.sourceAddress || "—"}</TableCell>}
                      {sourceInterfaces && <TableCell className="font-mono">{row.sourceInterface || "—"}</TableCell>}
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
          {flowNodes.disableImt && (
            <FlagField
              id="flow-disable-imt"
              label={t("flow.disableImt")}
              checked={flow.shown.disableImt}
              editing={flow.editing}
              onChange={(disableImt) => flow.update({ disableImt })}
            />
          )}
          {flowNodes.syslogFacility && (
            <ListField
              id="flow-syslog-facility"
              label={t("flow.syslogFacility")}
              value={flow.shown.syslogFacility}
              names={capabilities.values.flow_syslog_facilities}
              editing={flow.editing}
              onChange={(syslogFacility) => flow.update({ syslogFacility })}
            />
          )}
          {flowNodes.bufferSize && (
            <TextField
              id="flow-buffer-size"
              label={t("flow.bufferSize")}
              value={flow.shown.bufferSize}
              editing={flow.editing}
              bounds={ranges.flow_accounting_buffer_size}
              onChange={(bufferSize) => flow.update({ bufferSize })}
            />
          )}
          {flowNodes.packetLength && (
            <TextField
              id="flow-packet-length"
              label={t("flow.packetLength")}
              value={flow.shown.packetLength}
              editing={flow.editing}
              bounds={ranges.flow_accounting_packet_length}
              onChange={(packetLength) => flow.update({ packetLength })}
            />
          )}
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
            bounds={ranges.netflow_max_flows}
            onChange={(maxFlows) => netflow.update({ maxFlows })}
          />
          <TextField
            id="netflow-sampling-rate"
            label={t("flow.samplingRate")}
            value={netflow.shown.samplingRate}
            editing={netflow.editing}
            bounds={ranges.netflow_sampling_rate}
            onChange={(samplingRate) => netflow.update({ samplingRate })}
          />
          {netflowNodes.sourceAddress && (
            <TextField
              id="netflow-source-address"
              label={tc("sourceAddress")}
              value={netflow.shown.sourceAddress}
              editing={netflow.editing}
              onChange={(sourceAddress) => netflow.update({ sourceAddress })}
            />
          )}
          {netflowNodes.activeTimeout && (
            <TextField
              id="netflow-active-timeout"
              label={t("flow.activeTimeout")}
              value={netflow.shown.activeTimeout}
              editing={netflow.editing}
              bounds={ranges.netflow_active_timeout}
              onChange={(activeTimeout) => netflow.update({ activeTimeout })}
            />
          )}
          {netflowNodes.inactiveTimeout && (
            <TextField
              id="netflow-inactive-timeout"
              label={t("flow.inactiveTimeout")}
              value={netflow.shown.inactiveTimeout}
              editing={netflow.editing}
              bounds={ranges.netflow_inactive_timeout}
              onChange={(inactiveTimeout) => netflow.update({ inactiveTimeout })}
            />
          )}
          {timers.map((timer) => (
            <TextField
              key={timer}
              id={`netflow-timeout-${timer}`}
              label={t("flow.timeout", { timer })}
              value={netflow.shown.timeouts[timer] ?? ""}
              editing={netflow.editing}
              bounds={ranges.netflow_timeout}
              onChange={(value) => netflow.update({ timeouts: { ...netflow.shown.timeouts, [timer]: value } })}
            />
          ))}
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
                onChange={(agentAddress) => faSflow.update({ agentAddress })}
              />
              <TextField
                id="fa-sflow-source-address"
                label={tc("sourceAddress")}
                value={faSflow.shown.sourceAddress}
                editing={faSflow.editing}
                onChange={(sourceAddress) => faSflow.update({ sourceAddress })}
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
          {sflowNodes.enableEgress && (
            <FlagField
              id="sflow-enable-egress"
              label={t("flow.enableEgress")}
              checked={sflow.shown.enableEgress}
              editing={sflow.editing}
              onChange={(enableEgress) => sflow.update({ enableEgress })}
            />
          )}
          {sflowNodes.vpp && (
            <FlagField
              id="sflow-vpp"
              label={t("flow.vpp")}
              checked={sflow.shown.vpp}
              editing={sflow.editing}
              onChange={(vpp) => sflow.update({ vpp })}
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
        serverNodes={serverNodes}
        vppNode={sflowNodes.vpp}
        faSflow={
          collectorKind === "faSflow"
            ? {
                servers: faSflowServers.map((server) => server.server).filter((server) => server !== collectorLoaded?.server),
                agentAddress: config.flow_accounting?.sflow?.agent_address ?? "",
              }
            : null
        }
        portRange={portRangeOf(collectorKind)}
        blocked={collectorKind === "faSflow" ? needsFlowInterface : null}
        saving={busy}
        run={run}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
