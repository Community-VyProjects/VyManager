"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { conntrackSectionFromSearch } from "@/lib/query-tabs";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { Edit2, GripVertical, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  conntrackLogBatch,
  conntrackLogDraft,
  conntrackLogEventBatch,
  conntrackModuleBatch,
  conntrackRuleBatch,
  conntrackRuleDeleteBatch,
  conntrackRuleDraft,
  conntrackRuleReorderBatch,
  conntrackSettingsBatch,
  conntrackSettingsDraft,
  conntrackTimeoutsBatch,
  conntrackTimeoutsDraft,
  type ConntrackIgnoreRule,
  type ConntrackRuleDraft,
  type ConntrackRuleKind,
  type ConntrackTimeoutCustomRule,
  type SystemBatch,
  type SystemCapabilities,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { FirewallReorderBanner } from "@/components/firewall/FirewallReorderBanner";
import { beginSave } from "@/lib/pending-signal";
import { failedSaveMessage } from "./save-results";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import {
  CONNTRACK_EXPECT_TABLE_SIZE_RANGE,
  CONNTRACK_HASH_SIZE_RANGE,
  CONNTRACK_LOG_QUEUE_SIZE_RANGE,
  CONNTRACK_TABLE_SIZE_RANGE,
  CONNTRACK_TCP_HALF_OPEN_RANGE,
  CONNTRACK_TCP_MAX_RETRANS_RANGE,
  CONNTRACK_TIMEOUT_RANGE,
  nextRuleNumber,
  validToken,
  type SaveBatches,
} from "./log-flow-form";
import { rangeProblem, type NumberBounds } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

type AnyRule = ConntrackIgnoreRule | ConntrackTimeoutCustomRule;

/** A confirm before a change that removes or turns off something on the router. */
interface Pending {
  title: string;
  message: string;
  batch: SystemBatch;
  done: string;
}

/** Description: `.{0,255}` on both labs. */
const DESCRIPTION_MAX = 255;

const ruleKey = (rule: AnyRule) => `${rule.ip_version}-${rule.rule_id}`;

/** `tcp established:30, close:10` for a custom timeout rule (CLI names and values). */
function timeoutSummary(rule: AnyRule): string {
  if (!("tcp" in rule)) return "";
  const protocol = rule.tcp ? "tcp" : rule.udp ? "udp" : "";
  const states = Object.entries((rule.tcp ?? rule.udp ?? {}) as Record<string, number | null>)
    .filter(([, value]) => value != null)
    .map(([state, value]) => `${state.replace(/_/g, "-")}:${value}`)
    .join(", ");
  return [protocol, states].filter(Boolean).join(" ") || "—";
}

function RuleSortableRow({
  kind,
  rule,
  isReadOnly,
  busy,
  onEdit,
  onDelete,
}: {
  kind: ConntrackRuleKind;
  rule: AnyRule;
  isReadOnly: boolean;
  busy: boolean;
  onEdit: (rule: AnyRule) => void;
  onDelete: (rule: AnyRule) => void;
}) {
  const tc = useTranslations("common");
  const { attributes, listeners, setNodeRef, transform, transition, isOver } = useSortable({ id: ruleKey(rule) });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const anyLabel = <span className="text-muted-foreground">{tc("shown.any")}</span>;
  const endpoint = (address: string | null, port: string | null) =>
    [address, port ? `:${port}` : ""].filter(Boolean).join("") || anyLabel;
  return (
    <TableRow ref={setNodeRef} style={style} className={isOver ? "border-t-4 border-t-primary" : undefined}>
      {!isReadOnly && (
        <TableCell className="w-8 text-muted-foreground cursor-grab active:cursor-grabbing" {...attributes} {...listeners}>
          <GripVertical className="h-4 w-4" />
        </TableCell>
      )}
      <TableCell className="font-mono">{rule.rule_id}</TableCell>
      <TableCell><Badge variant="outline" className="text-xs">{rule.ip_version}</Badge></TableCell>
      <TableCell className="text-xs">{rule.description ?? <span className="text-muted-foreground">—</span>}</TableCell>
      {kind === "ignore" && (
        <TableCell className="font-mono text-xs">{("protocol" in rule && rule.protocol) || anyLabel}</TableCell>
      )}
      <TableCell className="font-mono text-xs">{endpoint(rule.source_address, rule.source_port)}</TableCell>
      <TableCell className="font-mono text-xs">{endpoint(rule.destination_address, rule.destination_port)}</TableCell>
      <TableCell className="font-mono text-xs">{rule.inbound_interface ?? <span className="text-muted-foreground">—</span>}</TableCell>
      {kind === "timeout" && (
        <TableCell className="font-mono text-xs">{timeoutSummary(rule)}</TableCell>
      )}
      {!isReadOnly && (
        <TableCell className="text-right">
          <Button variant="ghost" size="sm" disabled={busy} aria-label={tc("edit")} onClick={() => onEdit(rule)}>
            <Edit2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={tc("delete")}
            className="text-destructive hover:text-destructive"
            onClick={() => onDelete(rule)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}

interface RuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: ConntrackRuleKind;
  /** The rule edited, or null to add one. */
  rule: AnyRule | null;
  rules: AnyRule[];
  families: string[];
  tcpStates: string[];
  udpStates: string[];
  saving: boolean;
  save: SaveBatches;
}

/** Add or edit an ignore rule or a custom timeout rule. Only changed leaves are sent. */
function ConntrackRuleModal({ open, onOpenChange, kind, rule, rules, families, tcpStates, udpStates, saving, save }: RuleModalProps) {
  const t = useTranslations("systemConntrack");
  const tc = useTranslations("common");
  const firstFamily = families[0] ?? "";
  const loaded = rule ? conntrackRuleDraft(rule, rule.ip_version, rule.rule_id) : null;
  const [draft, setDraft] = useState<ConntrackRuleDraft>(
    loaded ?? conntrackRuleDraft(null, firstFamily, nextRuleNumber(rules, firstFamily)),
  );
  const [error, setError] = useState<string | null>(null);
  const states = draft.timeoutProtocol === "udp" ? udpStates : tcpStates;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const field = (key: "sourceAddress" | "sourcePort" | "destinationAddress" | "destinationPort", label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`ct-rule-${key}`} className="text-xs">{label}</Label>
      <Input
        id={`ct-rule-${key}`}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className="font-mono text-sm"
      />
    </div>
  );

  const submit = async () => {
    if ([...draft.description].length > DESCRIPTION_MAX) {
      setError(t("rule.descriptionTooLong", { max: DESCRIPTION_MAX }));
      return;
    }
    const tokens: [string, string][] = [
      [t("protocol"), draft.protocol],
      [tc("sourceAddress"), draft.sourceAddress],
      [t("sourcePort"), draft.sourcePort],
      [t("destinationAddress"), draft.destinationAddress],
      [t("destinationPort"), draft.destinationPort],
    ];
    const badToken = tokens.find(([, value]) => !validToken(value));
    if (badToken) {
      setError(tc("noSpacesOrCommas", { field: badToken[0] }));
      return;
    }
    if (kind === "timeout") {
      const filled = states.filter((state) => (draft.states[state] ?? "").trim());
      if (filled.length === 0) {
        setError(t("rule.stateRequired"));
        return;
      }
      const problem = rangeProblem(states.map((state): [string, string, NumberBounds] => [state, draft.states[state] ?? "", CONNTRACK_TIMEOUT_RANGE]));
      if (problem) {
        setError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
        return;
      }
    }
    setError(null);
    const after = kind === "timeout"
      ? { ...draft, states: Object.fromEntries(states.map((state) => [state, draft.states[state] ?? ""])) }
      : draft;
    const batch = conntrackRuleBatch(kind, loaded, after);
    const done = t("rule.saved", { family: draft.family, id: draft.rule });
    if (await save([batch], done, setError)) onOpenChange(false);
  };

  const title = kind === "ignore"
    ? (loaded ? t("ignore.editTitle") : t("ignore.addTitle"))
    : (loaded ? t("custom.editTitle") : t("custom.addTitle"));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <FormErrorLine message={error} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ct-rule-number" className="text-xs">{t("ruleId")}</Label>
              <Input id="ct-rule-number" value={draft.rule} disabled className="bg-muted text-muted-foreground font-mono" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ct-rule-family" className="text-xs">{t("ipVersion")}</Label>
              <Select
                value={draft.family}
                disabled={!!loaded}
                onValueChange={(family) => setDraft({ ...draft, family, rule: String(nextRuleNumber(rules, family)) })}
              >
                <SelectTrigger id="ct-rule-family"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {families.map((family) => <SelectItem key={family} value={family}>{family}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-rule-description" className="text-xs">{tc("description")}</Label>
            <Input
              id="ct-rule-description"
              value={draft.description}
              maxLength={DESCRIPTION_MAX}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          {kind === "ignore" && (
            <div className="space-y-1">
              <Label htmlFor="ct-rule-protocol" className="text-xs">{t("protocol")}</Label>
              <Input
                id="ct-rule-protocol"
                value={draft.protocol}
                onChange={(e) => setDraft({ ...draft, protocol: e.target.value })}
                className="font-mono text-sm"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {field("sourceAddress", tc("sourceAddress"))}
            {field("sourcePort", t("sourcePort"))}
            {field("destinationAddress", t("destinationAddress"))}
            {field("destinationPort", t("destinationPort"))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-rule-inbound" className="text-xs">{t("inboundInterface")}</Label>
            <InterfaceSelect
              id="ct-rule-inbound"
              value={draft.inboundInterface}
              onValueChange={(inboundInterface) => setDraft({ ...draft, inboundInterface })}
              noneOption={{ label: tc("none"), value: "" }}
              className="font-mono text-sm"
            />
          </div>
          {kind === "timeout" && (
            <div className="space-y-3">
              <RadioGroup
                value={draft.timeoutProtocol}
                onValueChange={(value) => {
                  const timeoutProtocol = value === "udp" ? "udp" : "tcp";
                  // Back on the loaded protocol, its stored states come back; the other one starts empty.
                  const states = loaded && loaded.timeoutProtocol === timeoutProtocol ? loaded.states : {};
                  setDraft({ ...draft, timeoutProtocol, states });
                }}
                className="flex gap-6"
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem id="ct-rule-proto-tcp" value="tcp" />
                  <Label htmlFor="ct-rule-proto-tcp">{t("custom.tcpTimeouts")}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem id="ct-rule-proto-udp" value="udp" />
                  <Label htmlFor="ct-rule-proto-udp">{t("custom.udpTimeouts")}</Label>
                </div>
              </RadioGroup>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {states.map((state) => (
                  <div key={state} className="space-y-1">
                    <Label htmlFor={`ct-rule-state-${state}`} className="text-xs font-mono">{state}</Label>
                    <Input
                      id={`ct-rule-state-${state}`}
                      inputMode="numeric"
                      value={draft.states[state] ?? ""}
                      onChange={(e) => setDraft({ ...draft, states: { ...draft.states, [state]: e.target.value } })}
                    />
                  </div>
                ))}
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

/** A label and either a numeric input (editing) or the loaded value. */
function NumberField({
  id,
  label,
  editing,
  value,
  loaded,
  onChange,
}: {
  id: string;
  label: string;
  editing: boolean;
  value: string;
  loaded: string;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {editing ? (
        <Input id={id} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <p id={id} className="text-sm font-medium">
          {loaded || <span className="text-muted-foreground">{tc("default")}</span>}
        </p>
      )}
    </div>
  );
}

export function ConntrackPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemConntrack");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const values = capabilities.values;
  const availableModules = capabilities.conntrack.available_modules;

  useEffect(() => {
    const section = conntrackSectionFromSearch((key) => searchParams.get(key));
    if (!section) return;
    requestAnimationFrame(() => {
      document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [searchParams]);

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

  // Confirm before removing or turning off.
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

  // Modules
  const [moduleError, setModuleError] = useState<string | null>(null);
  const enabledModules = new Set(config.conntrack.modules);
  const toggleModule = (module: string, enable: boolean) => {
    setModuleError(null);
    if (enable) {
      void save([conntrackModuleBatch(module, true)], t("modules.enabledToast", { module }), setModuleError);
      return;
    }
    ask({
      title: t("modules.disableTitle"),
      message: t("modules.disableConfirm", { module }),
      batch: conntrackModuleBatch(module, false),
      done: t("modules.disabledToast", { module }),
    });
  };

  // Table sizes and TCP settings share one loaded draft; each card sends its own fields.
  const loadedSettings = conntrackSettingsDraft(config);
  const [editingSizes, setEditingSizes] = useState(false);
  const [editingTcp, setEditingTcp] = useState(false);
  const [settings, setSettings] = useState(loadedSettings);
  const [sizesError, setSizesError] = useState<string | null>(null);
  const [tcpError, setTcpError] = useState<string | null>(null);

  const saveSizes = async () => {
    const problem = rangeProblem([
      [t("sizes.tableSize"), settings.tableSize, CONNTRACK_TABLE_SIZE_RANGE],
      [t("sizes.hashSize"), settings.hashSize, CONNTRACK_HASH_SIZE_RANGE],
      [t("sizes.expectTableSize"), settings.expectTableSize, CONNTRACK_EXPECT_TABLE_SIZE_RANGE],
    ]);
    if (problem) {
      setSizesError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setSizesError(null);
    const after = {
      ...loadedSettings,
      tableSize: settings.tableSize,
      hashSize: settings.hashSize,
      expectTableSize: settings.expectTableSize,
      flowAccounting: settings.flowAccounting,
    };
    if (await save([conntrackSettingsBatch(loadedSettings, after)], t("sizes.saved"), setSizesError)) setEditingSizes(false);
  };

  const saveTcp = async () => {
    const problem = rangeProblem([
      [t("tcp.halfOpen"), settings.tcpHalfOpen, CONNTRACK_TCP_HALF_OPEN_RANGE],
      [t("tcp.maxRetrans"), settings.tcpMaxRetrans, CONNTRACK_TCP_MAX_RETRANS_RANGE],
    ]);
    if (problem) {
      setTcpError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setTcpError(null);
    const after = {
      ...loadedSettings,
      tcpLoose: settings.tcpLoose,
      tcpHalfOpen: settings.tcpHalfOpen,
      tcpMaxRetrans: settings.tcpMaxRetrans,
    };
    if (await save([conntrackSettingsBatch(loadedSettings, after)], t("tcp.saved"), setTcpError)) setEditingTcp(false);
  };

  // Log settings and events
  const loadedLog = conntrackLogDraft(config);
  const [editingLog, setEditingLog] = useState(false);
  const [log, setLog] = useState(loadedLog);
  const [logError, setLogError] = useState<string | null>(null);
  const [addingEvent, setAddingEvent] = useState(false);
  const [logEvent, setLogEvent] = useState("");
  const [logProtocol, setLogProtocol] = useState("");
  const [eventError, setEventError] = useState<string | null>(null);
  const logEntries = config.conntrack_log?.entries ?? [];

  const saveLog = async () => {
    const problem = rangeProblem([[t("log.queueSize"), log.queueSize, CONNTRACK_LOG_QUEUE_SIZE_RANGE]]);
    if (problem) {
      setLogError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setLogError(null);
    if (await save([conntrackLogBatch(loadedLog, log)], t("log.saved"), setLogError)) setEditingLog(false);
  };

  const addEvent = async () => {
    if (!logEvent || !logProtocol) {
      setEventError(t("log.eventRequired"));
      return;
    }
    if (logEntries.some((entry) => entry.event === logEvent && entry.protocol === logProtocol)) {
      setEventError(t("log.eventExists", { event: logEvent, protocol: logProtocol }));
      return;
    }
    setEventError(null);
    const batch = conntrackLogEventBatch(logEvent, logProtocol, true);
    if (await save([batch], t("log.added"), setEventError)) setAddingEvent(false);
  };

  // Global timeouts (1.4)
  const tcpStates = values.conntrack_tcp_states;
  const udpTimeoutStates = values.conntrack_timeout_udp_states;
  const loadedTimeouts = conntrackTimeoutsDraft(config, tcpStates, udpTimeoutStates);
  const [editingTimeouts, setEditingTimeouts] = useState(false);
  const [timeouts, setTimeouts] = useState(loadedTimeouts);
  const [timeoutsError, setTimeoutsError] = useState<string | null>(null);

  const saveTimeouts = async () => {
    const problem = rangeProblem([
      ["ICMP", timeouts.icmp, CONNTRACK_TIMEOUT_RANGE],
      [t("states.other"), timeouts.other, CONNTRACK_TIMEOUT_RANGE],
      ...tcpStates.map((state): [string, string, NumberBounds] => [`tcp ${state}`, timeouts.tcp[state] ?? "", CONNTRACK_TIMEOUT_RANGE]),
      ...udpTimeoutStates.map((state): [string, string, NumberBounds] => [`udp ${state}`, timeouts.udp[state] ?? "", CONNTRACK_TIMEOUT_RANGE]),
    ]);
    if (problem) {
      setTimeoutsError(tc("rangeError", { field: problem.field, min: problem.min, max: problem.max }));
      return;
    }
    setTimeoutsError(null);
    if (await save([conntrackTimeoutsBatch(loadedTimeouts, timeouts)], t("global.saved"), setTimeoutsError)) {
      setEditingTimeouts(false);
    }
  };

  // Rule modal
  const [ruleKind, setRuleKind] = useState<ConntrackRuleKind>("ignore");
  const [ruleEdited, setRuleEdited] = useState<AnyRule | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleKeyCount, setRuleKeyCount] = useState(0);
  const openRule = (kind: ConntrackRuleKind, rule: AnyRule | null) => {
    setRuleKind(kind);
    setRuleEdited(rule);
    setRuleKeyCount((count) => count + 1);
    setRuleOpen(true);
  };
  const askDeleteRule = (kind: ConntrackRuleKind, rule: AnyRule) =>
    ask({
      title: kind === "ignore" ? t("ignore.deleteTitle") : t("custom.deleteTitle"),
      message: t("rule.deleteConfirm", { family: rule.ip_version, id: rule.rule_id }),
      batch: conntrackRuleDeleteBatch(kind, rule.ip_version, rule.rule_id),
      done: t("rule.deleted", { family: rule.ip_version, id: rule.rule_id }),
    });

  // Reorder (drag), per list
  const ignoreRules = config.conntrack_ignore ?? [];
  const timeoutRules = config.conntrack_timeout_custom ?? [];
  const [reorderKind, setReorderKind] = useState<ConntrackRuleKind | null>(null);
  const [reordered, setReordered] = useState<AnyRule[]>([]);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const ignoreSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const timeoutSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const shown = (kind: ConntrackRuleKind): AnyRule[] =>
    reorderKind === kind ? reordered : kind === "ignore" ? ignoreRules : timeoutRules;
  const movedCount = (kind: ConntrackRuleKind) => {
    const loaded = kind === "ignore" ? ignoreRules : timeoutRules;
    return reordered.filter((rule, index) => ruleKey(rule) !== ruleKey(loaded[index])).length;
  };

  const handleDragEnd = (kind: ConntrackRuleKind) => (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    if (reorderKind && reorderKind !== kind) return;
    const source = shown(kind);
    const from = source.findIndex((rule) => ruleKey(rule) === String(active.id));
    const to = source.findIndex((rule) => ruleKey(rule) === String(over.id));
    if (from === -1 || to === -1 || source[from].ip_version !== source[to].ip_version) return;
    setReordered(arrayMove(source, from, to));
    setReorderKind(kind);
    setReorderError(null);
  };

  const saveReorder = async () => {
    if (!reorderKind) return;
    const families = [...new Set(reordered.map((rule) => rule.ip_version))];
    const batches = families.map((family) =>
      conntrackRuleReorderBatch(
        reorderKind,
        family,
        reordered.filter((rule) => rule.ip_version === family).map((rule) => conntrackRuleDraft(rule, family, rule.rule_id)),
      ),
    );
    if (await save(batches, t("orderSaved"), setReorderError)) setReorderKind(null);
  };

  const ruleBusy = busy || reorderKind !== null;

  const ruleCard = (kind: ConntrackRuleKind) => {
    const rules = shown(kind);
    const columns = 7 + (isReadOnly ? 0 : 2);
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{kind === "ignore" ? t("ignore.title") : t("custom.title")}</CardTitle>
              <CardDescription>{kind === "ignore" ? t("ignore.description") : t("custom.description")}</CardDescription>
            </div>
            {!isReadOnly && (
              <Button size="sm" variant="outline" disabled={ruleBusy} onClick={() => openRule(kind, null)}>
                <Plus className="h-4 w-4 mr-2" />{t("addRule")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {reorderKind === kind && <FormErrorLine message={reorderError} />}
          <Table>
            <TableHeader>
              <TableRow>
                {!isReadOnly && <TableHead className="w-8" />}
                <TableHead className="w-16">ID</TableHead>
                <TableHead className="w-16">IP</TableHead>
                <TableHead>{tc("description")}</TableHead>
                {kind === "ignore" && <TableHead>{t("protocol")}</TableHead>}
                <TableHead>{t("source")}</TableHead>
                <TableHead>{t("destination")}</TableHead>
                <TableHead>{t("inboundInterface")}</TableHead>
                {kind === "timeout" && <TableHead>{t("custom.timeouts")}</TableHead>}
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <DndContext
              sensors={kind === "ignore" ? ignoreSensors : timeoutSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd(kind)}
            >
              <SortableContext items={rules.map(ruleKey)} strategy={verticalListSortingStrategy}>
                <TableBody>
                  {rules.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={columns} className="text-center text-muted-foreground py-6">
                        {kind === "ignore" ? t("ignore.empty") : t("custom.empty")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    rules.map((rule) => (
                      <RuleSortableRow
                        key={ruleKey(rule)}
                        kind={kind}
                        rule={rule}
                        isReadOnly={isReadOnly}
                        busy={ruleBusy}
                        onEdit={(edited) => openRule(kind, edited)}
                        onDelete={(deleted) => askDeleteRule(kind, deleted)}
                      />
                    ))
                  )}
                </TableBody>
              </SortableContext>
            </DndContext>
          </Table>
        </CardContent>
      </Card>
    );
  };

  const editHeader = (
    editing: boolean,
    start: () => void,
    cancel: () => void,
    submit: () => void,
  ) =>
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

  return (
    <div className="space-y-6">
      {/* Modules */}
      <Card>
        <CardHeader>
          <CardTitle>{t("modules.title")}</CardTitle>
          <CardDescription>{t("modules.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <FormErrorLine message={moduleError} />
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {availableModules.map((module) => (
              <div key={module} className="flex items-center gap-2">
                <Checkbox
                  id={`module-${module}`}
                  checked={enabledModules.has(module)}
                  disabled={isReadOnly || busy}
                  onCheckedChange={(value) => toggleModule(module, value === true)}
                />
                <Label htmlFor={`module-${module}`} className="font-mono">{module}</Label>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Table sizes */}
      <Card id="table-sizes" className="scroll-mt-24">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("sizes.title")}</CardTitle>
              <CardDescription>{t("sizes.description")}</CardDescription>
            </div>
            {editHeader(
              editingSizes,
              () => { setSettings(loadedSettings); setSizesError(null); setEditingSizes(true); },
              () => { setEditingSizes(false); setSizesError(null); },
              saveSizes,
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={sizesError} />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <NumberField
              id="ct-table-size"
              label={t("sizes.tableSize")}
              editing={editingSizes}
              value={settings.tableSize}
              loaded={loadedSettings.tableSize}
              onChange={(tableSize) => setSettings({ ...settings, tableSize })}
            />
            <NumberField
              id="ct-hash-size"
              label={t("sizes.hashSize")}
              editing={editingSizes}
              value={settings.hashSize}
              loaded={loadedSettings.hashSize}
              onChange={(hashSize) => setSettings({ ...settings, hashSize })}
            />
            <NumberField
              id="ct-expect-table-size"
              label={t("sizes.expectTableSize")}
              editing={editingSizes}
              value={settings.expectTableSize}
              loaded={loadedSettings.expectTableSize}
              onChange={(expectTableSize) => setSettings({ ...settings, expectTableSize })}
            />
            <div className="flex items-center gap-2">
              <Checkbox
                id="ct-flow-accounting"
                checked={editingSizes ? settings.flowAccounting : loadedSettings.flowAccounting}
                disabled={!editingSizes}
                onCheckedChange={(value) => setSettings({ ...settings, flowAccounting: value === true })}
              />
              <Label htmlFor="ct-flow-accounting">{t("sizes.flowAccounting")}</Label>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* TCP settings */}
      <Card id="tcp-settings" className="scroll-mt-24">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("tcp.title")}</CardTitle>
              <CardDescription>{t("tcp.description")}</CardDescription>
            </div>
            {editHeader(
              editingTcp,
              () => { setSettings(loadedSettings); setTcpError(null); setEditingTcp(true); },
              () => { setEditingTcp(false); setTcpError(null); },
              saveTcp,
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={tcpError} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ct-tcp-loose">{t("tcp.looseMode")}</Label>
              {editingTcp ? (
                <NamedListSelect
                  id="ct-tcp-loose"
                  value={settings.tcpLoose}
                  names={values.conntrack_tcp_loose}
                  onValueChange={(tcpLoose) => setSettings({ ...settings, tcpLoose })}
                  noneLabel={tc("default")}
                />
              ) : (
                <p id="ct-tcp-loose" className="text-sm font-medium font-mono">
                  {loadedSettings.tcpLoose || <span className="text-muted-foreground font-sans">{tc("default")}</span>}
                </p>
              )}
            </div>
            <NumberField
              id="ct-tcp-half-open"
              label={t("tcp.halfOpen")}
              editing={editingTcp}
              value={settings.tcpHalfOpen}
              loaded={loadedSettings.tcpHalfOpen}
              onChange={(tcpHalfOpen) => setSettings({ ...settings, tcpHalfOpen })}
            />
            <NumberField
              id="ct-tcp-max-retrans"
              label={t("tcp.maxRetrans")}
              editing={editingTcp}
              value={settings.tcpMaxRetrans}
              loaded={loadedSettings.tcpMaxRetrans}
              onChange={(tcpMaxRetrans) => setSettings({ ...settings, tcpMaxRetrans })}
            />
          </div>
        </CardContent>
      </Card>

      {/* Log */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("log.title")}</CardTitle>
              <CardDescription>{t("log.description")}</CardDescription>
            </div>
            {editHeader(
              editingLog,
              () => { setLog(loadedLog); setLogError(null); setEditingLog(true); },
              () => { setEditingLog(false); setLogError(null); },
              saveLog,
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={logError} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ct-log-level">{t("log.level")}</Label>
              {editingLog ? (
                <NamedListSelect
                  id="ct-log-level"
                  value={log.level}
                  names={values.conntrack_log_levels}
                  onValueChange={(level) => setLog({ ...log, level })}
                  noneLabel={tc("default")}
                />
              ) : (
                <p id="ct-log-level" className="text-sm font-medium font-mono">
                  {loadedLog.level || <span className="text-muted-foreground font-sans">{tc("default")}</span>}
                </p>
              )}
            </div>
            <NumberField
              id="ct-log-queue-size"
              label={t("log.queueSize")}
              editing={editingLog}
              value={log.queueSize}
              loaded={loadedLog.queueSize}
              onChange={(queueSize) => setLog({ ...log, queueSize })}
            />
            <div className="flex items-center gap-2">
              <Checkbox
                id="ct-log-timestamp"
                checked={editingLog ? log.timestamp : loadedLog.timestamp}
                disabled={!editingLog}
                onCheckedChange={(value) => setLog({ ...log, timestamp: value === true })}
              />
              <Label htmlFor="ct-log-timestamp">{t("log.timestamp")}</Label>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <p className="text-sm font-medium">{t("log.events")}</p>
            {!isReadOnly && !addingEvent && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => { setLogEvent(""); setLogProtocol(""); setEventError(null); setAddingEvent(true); }}
              >
                <Plus className="h-4 w-4 mr-2" />{t("log.addEvent")}
              </Button>
            )}
          </div>
          {addingEvent && (
            <div className="rounded-lg border p-4 space-y-3 bg-muted/30">
              <FormErrorLine message={eventError} />
              <div className="flex gap-3 items-end">
                <div className="space-y-1">
                  <Label htmlFor="ct-log-event" className="text-xs text-muted-foreground">{t("log.event")}</Label>
                  <Select value={logEvent} onValueChange={setLogEvent}>
                    <SelectTrigger id="ct-log-event" className="w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {values.conntrack_log_events.map((event) => <SelectItem key={event} value={event}>{event}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ct-log-protocol" className="text-xs text-muted-foreground">{t("protocol")}</Label>
                  <Select value={logProtocol} onValueChange={setLogProtocol}>
                    <SelectTrigger id="ct-log-protocol" className="w-28"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {values.conntrack_log_protocols.map((protocol) => (
                        <SelectItem key={protocol} value={protocol}>{protocol}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={addEvent} disabled={busy}>{busy ? tc("saving") : tc("add")}</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAddingEvent(false); setEventError(null); }}>
                  {tc("cancel")}
                </Button>
              </div>
            </div>
          )}
          {logEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("log.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("log.event")}</TableHead>
                  <TableHead>{t("protocol")}</TableHead>
                  {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {logEntries.map((entry) => (
                  <TableRow key={`${entry.event}-${entry.protocol}`}>
                    <TableCell className="font-mono">{entry.event}</TableCell>
                    <TableCell className="font-mono">{entry.protocol}</TableCell>
                    {!isReadOnly && (
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          aria-label={tc("removeValue", { value: `${entry.event}/${entry.protocol}` })}
                          className="text-destructive hover:text-destructive"
                          onClick={() =>
                            ask({
                              title: t("log.removeTitle"),
                              message: t("log.removeConfirm", { event: entry.event, protocol: entry.protocol }),
                              batch: conntrackLogEventBatch(entry.event, entry.protocol, false),
                              done: t("log.removed"),
                            })
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Global timeouts (1.4) */}
      {capabilities.conntrack.supports_global_timeouts && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{t("global.title")}</CardTitle>
                <CardDescription>{t("global.description")}</CardDescription>
              </div>
              {editHeader(
                editingTimeouts,
                () => { setTimeouts(loadedTimeouts); setTimeoutsError(null); setEditingTimeouts(true); },
                () => { setEditingTimeouts(false); setTimeoutsError(null); },
                saveTimeouts,
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormErrorLine message={timeoutsError} />
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">TCP</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {tcpStates.map((state) => (
                  <NumberField
                    key={state}
                    id={`ct-timeout-tcp-${state}`}
                    label={state}
                    editing={editingTimeouts}
                    value={timeouts.tcp[state] ?? ""}
                    loaded={loadedTimeouts.tcp[state] ?? ""}
                    onChange={(value) => setTimeouts({ ...timeouts, tcp: { ...timeouts.tcp, [state]: value } })}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">{t("global.udpIcmpOther")}</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {udpTimeoutStates.map((state) => (
                  <NumberField
                    key={state}
                    id={`ct-timeout-udp-${state}`}
                    label={`udp ${state}`}
                    editing={editingTimeouts}
                    value={timeouts.udp[state] ?? ""}
                    loaded={loadedTimeouts.udp[state] ?? ""}
                    onChange={(value) => setTimeouts({ ...timeouts, udp: { ...timeouts.udp, [state]: value } })}
                  />
                ))}
                <NumberField
                  id="ct-timeout-icmp"
                  label="ICMP"
                  editing={editingTimeouts}
                  value={timeouts.icmp}
                  loaded={loadedTimeouts.icmp}
                  onChange={(icmp) => setTimeouts({ ...timeouts, icmp })}
                />
                <NumberField
                  id="ct-timeout-other"
                  label={t("states.other")}
                  editing={editingTimeouts}
                  value={timeouts.other}
                  loaded={loadedTimeouts.other}
                  onChange={(other) => setTimeouts({ ...timeouts, other })}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {ruleCard("ignore")}
      {ruleCard("timeout")}

      <ConntrackRuleModal
        key={ruleKeyCount}
        open={ruleOpen}
        onOpenChange={setRuleOpen}
        kind={ruleKind}
        rule={ruleEdited}
        rules={ruleKind === "ignore" ? ignoreRules : timeoutRules}
        families={values.conntrack_rule_families}
        tcpStates={tcpStates}
        udpStates={values.conntrack_rule_udp_states}
        saving={busy}
        save={save}
      />

      <SettingsConfirmDialog
        open={pendingOpen}
        title={pending?.title ?? ""}
        description={pending?.message ?? ""}
        actionLabel={tc("apply")}
        busyLabel={tc("saving")}
        busy={busy}
        error={pendingError}
        onCancel={() => setPendingOpen(false)}
        onConfirm={() => void confirmPending()}
      />

      {reorderKind && (
        <FirewallReorderBanner
          changesCount={movedCount(reorderKind)}
          onSave={saveReorder}
          onCancel={() => { setReorderKind(null); setReorderError(null); }}
          saving={busy}
        />
      )}
    </div>
  );
}
