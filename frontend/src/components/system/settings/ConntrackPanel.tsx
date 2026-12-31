"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { conntrackSectionFromSearch } from "@/lib/query-tabs";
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
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Edit2, GripVertical, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/useToast";
import { caughtMessage } from "@/lib/api-error";
import {
  systemSettingsService,
  type ConntrackIgnoreRule,
  type ConntrackTimeoutCustomRule,
  type SystemCapabilities,
  type SystemConfig,
  type VyOSResponse,
} from "@/lib/api/system-settings";
import {
  conntrackLogOps,
  conntrackLogValues,
  conntrackRuleValues,
  conntrackSizesOps,
  conntrackSizesValues,
  conntrackTcpOps,
  conntrackTcpValues,
  conntrackTimeoutsOps,
  conntrackTimeoutsValues,
  type ConntrackRuleKind,
  type ConntrackRuleValues,
} from "@/lib/api/system-save-ops";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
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
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { reorderMoveCount } from "@/lib/rule-list";
import { cn } from "@/lib/utils";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { ConntrackIgnoreMatchFields } from "./ConntrackIgnoreMatchFields";
import {
  EditableCard,
  FlagField,
  ListField,
  TextField,
  useCardDraft,
  useSettingsSave,
  type SettingsRun,
} from "./EditableCard";
import {
  conntrackIgnoreProblem,
  nextConntrackRuleNumber,
  validPortList,
  validToken,
} from "./log-flow-form";
import { firstRangeIssue, rangeIssue } from "@/lib/save-issue";
import { DESCRIPTION_MAX_BYTES, descriptionIssue } from "@/lib/validators/description";
import type { NumberRange } from "@/lib/validators/number-range";
import { keywordOptions } from "@/lib/keyword-options";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

type AnyRule = ConntrackIgnoreRule | ConntrackTimeoutCustomRule;

/** A confirm before a change that removes, turns on or turns off something on the router. */
interface Pending {
  title: string;
  message: string;
  send: () => Promise<VyOSResponse>;
  done: string;
  /** Turns something on: a plain Apply, and a failed save rather than a failed delete. */
  turnsOn?: boolean;
}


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
  dragDisabled,
  onEdit,
  onDelete,
}: {
  kind: ConntrackRuleKind;
  rule: AnyRule;
  isReadOnly: boolean;
  busy: boolean;
  /** No drag while a save runs, a card is being edited, or the other list holds an unsaved order. */
  dragDisabled: boolean;
  onEdit: (rule: AnyRule) => void;
  onDelete: (rule: AnyRule) => void;
}) {
  const t = useTranslations("systemConntrack");
  const tc = useTranslations("common");
  const { attributes, listeners, setNodeRef, transform, transition, isOver } = useSortable({
    id: ruleKey(rule),
    disabled: dragDisabled,
    attributes: { roleDescription: tc("ruleDrag.roleDescription") },
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const anyLabel = <span className="text-muted-foreground">{tc("shown.any")}</span>;
  const endpoint = (address: string | null, port: string | null, groups: Record<string, string>) => {
    const own = [address, port ? `:${port}` : ""].filter(Boolean).join("");
    const lines = [own, ...Object.entries(groups).map(([group, name]) => `${group} ${name}`)].filter(Boolean);
    return lines.length > 0 ? lines.map((line) => <div key={line}>{line}</div>) : anyLabel;
  };
  const ignore = "tcp_flags" in rule ? rule : null;
  return (
    <TableRow ref={setNodeRef} style={style} className={isOver ? "border-t-4 border-t-primary" : undefined}>
      {!isReadOnly && (
        <TableCell className="w-8 text-muted-foreground">
          <div
            {...attributes}
            {...listeners}
            aria-label={t("rule.drag", { family: rule.ip_version, id: rule.rule_id })}
            className={cn("p-1", dragDisabled ? "cursor-not-allowed opacity-50" : "cursor-grab active:cursor-grabbing")}
          >
            <GripVertical className="h-4 w-4" />
          </div>
        </TableCell>
      )}
      <TableCell className="font-mono">{rule.rule_id}</TableCell>
      <TableCell><Badge variant="outline" className="text-xs">{rule.ip_version}</Badge></TableCell>
      <TableCell className="text-xs">{rule.description ?? <span className="text-muted-foreground">—</span>}</TableCell>
      {kind === "ignore" && (
        <TableCell className="font-mono text-xs">
          {ignore?.protocol || anyLabel}
          {ignore && ignore.tcp_flags.length > 0 && <div>{ignore.tcp_flags.join(", ")}</div>}
        </TableCell>
      )}
      <TableCell className="font-mono text-xs">{endpoint(rule.source_address, rule.source_port, ignore?.source_groups ?? {})}</TableCell>
      <TableCell className="font-mono text-xs">{endpoint(rule.destination_address, rule.destination_port, ignore?.destination_groups ?? {})}</TableCell>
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
  /** Ignore rule `protocol` values (capabilities `values`). */
  protocols: string[];
  /** Ignore rule group leaves per family and TCP flags (capabilities). */
  ignoreGroups: Record<string, string[]>;
  /** What `inbound-interface` takes beside an interface name (capabilities `values`). */
  inboundKeywords: string[];
  tcpFlags: string[];
  tcpStates: string[];
  udpStates: string[];
  /** Timeout state value bounds (capabilities `ranges`). */
  timeoutRange: NumberRange;
  /** Rule number bounds (capabilities `ranges`). */
  ruleRange: NumberRange;
  saving: boolean;
  run: SettingsRun;
}

/** Add or edit an ignore rule or a custom timeout rule. Only changed leaves are sent. */
function ConntrackRuleModal({
  open,
  onOpenChange,
  kind,
  rule,
  rules,
  families,
  protocols,
  ignoreGroups,
  inboundKeywords,
  tcpFlags,
  tcpStates,
  udpStates,
  timeoutRange,
  ruleRange,
  saving,
  run,
}: RuleModalProps) {
  const t = useTranslations("systemConntrack");
  const tc = useTranslations("common");
  const firstFamily = families[0] ?? "";
  const loaded = rule ? conntrackRuleValues(rule, rule.ip_version, rule.rule_id) : null;
  const [draft, setDraft] = useState<ConntrackRuleValues>(
    loaded ?? conntrackRuleValues(null, firstFamily, nextConntrackRuleNumber(rules, firstFamily, ruleRange)),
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
    const described = descriptionIssue(draft.description.trim());
    if (described) {
      setError(tc(described.problem, described.params));
      return;
    }
    const ruleProblem = rangeIssue("rangeError", draft.rule, ruleRange);
    if (ruleProblem) {
      setError(tc("rangeError", { field: t("ruleId"), ...ruleProblem.params }));
      return;
    }
    const tokens: [string, string][] = [
      [tc("sourceAddress"), draft.sourceAddress],
      [t("destinationAddress"), draft.destinationAddress],
    ];
    const badToken = tokens.find(([, value]) => !validToken(value));
    if (badToken) {
      setError(tc("noSpacesOrCommas", { field: badToken[0] }));
      return;
    }
    const ports: [string, string][] = [
      [t("sourcePort"), draft.sourcePort],
      [t("destinationPort"), draft.destinationPort],
    ];
    const badPort = ports.find(([, value]) => !validPortList(value));
    if (badPort) {
      setError(tc("noSpaces", { field: badPort[0] }));
      return;
    }
    const ignoreProblem = kind === "ignore" ? conntrackIgnoreProblem(draft) : null;
    if (ignoreProblem) {
      setError(t(`rule.${ignoreProblem}`));
      return;
    }
    if (kind === "timeout") {
      const filled = states.filter((state) => (draft.states[state] ?? "").trim());
      if (filled.length === 0) {
        setError(t("rule.stateRequired"));
        return;
      }
      const problem = firstRangeIssue(
        Object.fromEntries(states.map((state) => [state, draft.states[state] ?? ""])),
        Object.fromEntries(states.map((state) => [state, timeoutRange])),
      );
      if (problem) {
        setError(tc("rangeError", { field: problem.field, ...problem.params }));
        return;
      }
    }
    setError(null);
    const after = kind === "timeout"
      ? { ...draft, states: Object.fromEntries(states.map((state) => [state, draft.states[state] ?? ""])) }
      : draft;
    const done = t("rule.saved", { family: draft.family, id: draft.rule });
    if (await run(() => systemSettingsService.saveConntrackRule(kind, loaded, after), done, setError)) onOpenChange(false);
  };

  const title = kind === "ignore"
    ? (loaded ? t("ignore.editTitle") : t("ignore.addTitle"))
    : (loaded ? t("custom.editTitle") : t("custom.addTitle"));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id="ct-rule-number"
              label={t("ruleId")}
              value={draft.rule}
              onChange={(rule) => setDraft({ ...draft, rule })}
              range={ruleRange}
              disabled
              className="space-y-1"
              labelClassName="text-xs"
              inputClassName="bg-muted text-muted-foreground"
              mono
            />
            <div className="space-y-1">
              <Label htmlFor="ct-rule-family" className="text-xs">{t("ipVersion")}</Label>
              <Select
                value={draft.family}
                disabled={!!loaded}
                onValueChange={(family) =>
                  // The two families name different groups.
                  setDraft({
                    ...draft,
                    family,
                    rule: nextConntrackRuleNumber(rules, family, ruleRange),
                    sourceGroups: {},
                    destinationGroups: {},
                  })
                }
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
              maxLength={DESCRIPTION_MAX_BYTES}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          {kind === "ignore" && (
            <div className="space-y-1">
              <Label htmlFor="ct-rule-protocol" className="text-xs">{t("protocol")}</Label>
              <NamedListSelect
                id="ct-rule-protocol"
                value={draft.protocol}
                names={protocols}
                onValueChange={(protocol) => setDraft({ ...draft, protocol })}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {field("sourceAddress", tc("sourceAddress"))}
            {field("sourcePort", t("sourcePort"))}
            {field("destinationAddress", t("destinationAddress"))}
            {field("destinationPort", t("destinationPort"))}
          </div>
          {kind === "ignore" && (
            <ConntrackIgnoreMatchFields
              family={draft.family}
              draft={draft}
              loaded={loaded}
              onChange={(next) => setDraft({ ...draft, ...next })}
              ignoreGroups={ignoreGroups}
              tcpFlags={tcpFlags}
            />
          )}
          <div className="space-y-1">
            <Label htmlFor="ct-rule-inbound" className="text-xs">{t("inboundInterface")}</Label>
            <InterfaceSelect
              id="ct-rule-inbound"
              value={draft.inboundInterface}
              onValueChange={(inboundInterface) => setDraft({ ...draft, inboundInterface })}
              noneOption={{ label: tc("none"), value: "" }}
              extraOptions={keywordOptions(inboundKeywords, { any: tc("shown.any") })}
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
                  <NumberField
                    key={state}
                    id={`ct-rule-state-${state}`}
                    label={state}
                    value={draft.states[state] ?? ""}
                    onChange={(value) => setDraft({ ...draft, states: { ...draft.states, [state]: value } })}
                    range={timeoutRange}
                    className="space-y-1"
                    labelClassName="text-xs font-mono"
                  />
                ))}
              </div>
            </div>
          )}
        </div>
        <FormErrorLine message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={submit} disabled={saving}>{saving ? tc("saving") : tc("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConntrackPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemConntrack");
  const tc = useTranslations("common");
  const tg = useTranslations("systemGeneral");
  const searchParams = useSearchParams();
  const { values, ranges } = capabilities;
  const availableModules = capabilities.conntrack.available_modules;
  const canEdit = !isReadOnly;

  useEffect(() => {
    const section = conntrackSectionFromSearch((key) => searchParams.get(key));
    if (!section) return;
    requestAnimationFrame(() => {
      document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [searchParams]);

  const { busy, run, confirmRun } = useSettingsSave(onRefresh);
  const { toast } = useToast();

  // Confirm before removing, turning on or turning off; the action outlives close so the text does not flip during the animation.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ask = ({ title, message, send, done, turnsOn = false }: Pending) => {
    const failed = turnsOn ? tc("saveFailed") : tc("deleteFailed");
    setConfirm({
      title,
      description: message,
      confirmLabel: tc("apply"),
      failedMessage: failed,
      destructive: !turnsOn,
      run: () => confirmRun(send, done, failed),
    });
    setConfirmOpen(true);
  };

  // Modules: turning one on or off asks first.
  const enabledModules = new Set(config.conntrack.modules);
  const toggleModule = (module: string, enable: boolean) => {
    const send = () => systemSettingsService.setConntrackModule(module, enable);
    ask(
      enable
        ? {
            title: t("modules.enableTitle"),
            message: t("modules.enableConfirm", { module }),
            send,
            done: t("modules.enabledToast", { module }),
            turnsOn: true,
          }
        : {
            title: t("modules.disableTitle"),
            message: t("modules.disableConfirm", { module }),
            send,
            done: t("modules.disabledToast", { module }),
          },
    );
  };

  // Table sizes and TCP settings: each card drafts and sends only its own leaves.
  const sizes = useCardDraft({
    loaded: conntrackSizesValues(config),
    opsOf: conntrackSizesOps,
    save: (before, after) => systemSettingsService.saveConntrackSizes(before, after),
    check: (draft) => {
      const bad = firstRangeIssue(
        { tableSize: draft.tableSize, hashSize: draft.hashSize, expectTableSize: draft.expectTableSize },
        {
          tableSize: ranges.conntrack_table_size,
          hashSize: ranges.conntrack_hash_size,
          expectTableSize: ranges.conntrack_expect_table_size,
        },
      );
      if (!bad) return null;
      const labels = {
        tableSize: t("sizes.tableSize"),
        hashSize: t("sizes.hashSize"),
        expectTableSize: t("sizes.expectTableSize"),
      };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("sizes.saved"),
    onRefresh,
  });
  const tcp = useCardDraft({
    loaded: conntrackTcpValues(config),
    opsOf: conntrackTcpOps,
    save: (before, after) => systemSettingsService.saveConntrackTcp(before, after),
    check: (draft) => {
      const bad = firstRangeIssue(
        { tcpHalfOpen: draft.tcpHalfOpen, tcpMaxRetrans: draft.tcpMaxRetrans },
        { tcpHalfOpen: ranges.conntrack_tcp_half_open, tcpMaxRetrans: ranges.conntrack_tcp_max_retrans },
      );
      if (!bad) return null;
      const labels = { tcpHalfOpen: t("tcp.halfOpen"), tcpMaxRetrans: t("tcp.maxRetrans") };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("tcp.saved"),
    onRefresh,
  });

  // Log settings and events
  const queueSizeRange = ranges.conntrack_log_queue_size;
  const log = useCardDraft({
    loaded: conntrackLogValues(config),
    opsOf: conntrackLogOps,
    save: (before, after) => systemSettingsService.saveConntrackLog(before, after),
    check: (draft) => {
      const bad = rangeIssue("rangeError", draft.queueSize, queueSizeRange);
      return bad ? tc("rangeError", { field: t("log.queueSize"), ...bad.params }) : null;
    },
    savedToast: t("log.saved"),
    onRefresh,
  });
  const [addingEvent, setAddingEvent] = useState(false);
  const [logEvent, setLogEvent] = useState("");
  const [logProtocol, setLogProtocol] = useState("");
  const [eventError, setEventError] = useState<string | null>(null);
  const logEntries = config.conntrack_log?.entries ?? [];

  const addEvent = async () => {
    if (!logEvent || !logProtocol) {
      setEventError(t("log.eventRequired"));
      return;
    }
    if (logEntries.some((entry) => entry.event === logEvent && entry.protocol === logProtocol)) {
      setEventError(tc("alreadyConfigured", { name: `${logEvent}/${logProtocol}` }));
      return;
    }
    setEventError(null);
    const send = () => systemSettingsService.setConntrackLogEvent(logEvent, logProtocol, true);
    if (await run(send, t("log.added"), setEventError)) setAddingEvent(false);
  };

  // Global timeouts (1.4): each field shows where the device has its node.
  const tcpStates = values.conntrack_tcp_states;
  const udpTimeoutStates = values.conntrack_timeout_udp_states;
  const timeoutNodes = {
    tcp: capabilities.versioned_nodes["conntrack timeout tcp"] === true,
    udp: capabilities.versioned_nodes["conntrack timeout udp"] === true,
    icmp: capabilities.versioned_nodes["conntrack timeout icmp"] === true,
    other: capabilities.versioned_nodes["conntrack timeout other"] === true,
  };
  const timeouts = useCardDraft({
    loaded: conntrackTimeoutsValues(config, tcpStates, udpTimeoutStates),
    opsOf: conntrackTimeoutsOps,
    save: (before, after) => systemSettingsService.saveConntrackTimeouts(before, after),
    check: (draft) => {
      const fields = [
        { key: "icmp", label: t("states.icmp"), text: draft.icmp },
        { key: "other", label: t("states.other"), text: draft.other },
        ...tcpStates.map((state) => ({ key: `tcp ${state}`, label: t("global.tcpState", { state }), text: draft.tcp[state] ?? "" })),
        ...udpTimeoutStates.map((state) => ({ key: `udp ${state}`, label: t("global.udpState", { state }), text: draft.udp[state] ?? "" })),
      ];
      const bad = firstRangeIssue(
        Object.fromEntries(fields.map(({ key, text }) => [key, text])),
        Object.fromEntries(fields.map(({ key }) => [key, ranges.conntrack_timeout])),
      );
      if (!bad) return null;
      const labels: Record<string, string> = Object.fromEntries(fields.map(({ key, label }) => [key, label]));
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("global.saved"),
    onRefresh,
  });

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
      send: () => systemSettingsService.deleteConntrackRule(kind, rule.ip_version, rule.rule_id),
      done: t("rule.deleted", { family: rule.ip_version, id: rule.rule_id }),
    });

  // Reorder (drag), per list
  const ignoreRules = config.conntrack_ignore ?? [];
  const timeoutRules = config.conntrack_timeout_custom ?? [];
  const [reorderKind, setReorderKind] = useState<ConntrackRuleKind | null>(null);
  const [reordered, setReordered] = useState<AnyRule[]>([]);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const ignoreSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const timeoutSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const loadedRules = (kind: ConntrackRuleKind): AnyRule[] => (kind === "ignore" ? ignoreRules : timeoutRules);
  const shown = (kind: ConntrackRuleKind): AnyRule[] => (reorderKind === kind ? reordered : loadedRules(kind));
  const orderOf = (rules: AnyRule[], family: string) =>
    rules.filter((rule) => rule.ip_version === family).map((rule) => rule.rule_id);
  const familiesOf = (rules: AnyRule[]) => [...new Set(rules.map((rule) => rule.ip_version))];
  /** Rules an order renumbers: each family's numbers are handed out again in the new order. */
  const renumberedCount = (rules: AnyRule[]) =>
    familiesOf(rules).reduce((count, family) => count + reorderMoveCount(orderOf(rules, family)), 0);
  const clearReorder = () => {
    setReorderKind(null);
    setReorderError(null);
  };
  // A save elsewhere reloads the config under an unsaved order, which would then be stale: nothing
  // else saves while an order is pending, and no order starts beside a card's draft.
  const ruleBusy = busy || reorderKind !== null;
  const editingCard = sizes.editing || tcp.editing || log.editing || timeouts.editing || addingEvent;
  const dragDisabled = (kind: ConntrackRuleKind) =>
    isReadOnly || busy || editingCard || (reorderKind !== null && reorderKind !== kind);
  const cardsEditable = canEdit && reorderKind === null;
  const familyOfKey = (id: string | number) => String(id).split("-")[0];
  const ruleName = (id: string | number) => t("rule.name", { family: familyOfKey(id), id: String(id).split("-")[1] });
  const dragTexts = ruleDragAccessibility(tc, ruleName);
  const ruleDragTexts: typeof dragTexts = {
    ...dragTexts,
    announcements: {
      ...dragTexts.announcements,
      // A drop on a rule of the other family moves nothing, and is not announced as a move.
      onDragEnd: ({ active, over }) =>
        dragTexts.announcements.onDragEnd({
          active,
          over: over && familyOfKey(over.id) === familyOfKey(active.id) ? over : null,
        }),
    },
  };

  const handleDragEnd = (kind: ConntrackRuleKind) => (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || dragDisabled(kind)) return;
    const source = shown(kind);
    const from = source.findIndex((rule) => ruleKey(rule) === String(active.id));
    const to = source.findIndex((rule) => ruleKey(rule) === String(over.id));
    if (from === -1 || to === -1 || source[from].ip_version !== source[to].ip_version) return;
    const moved = arrayMove(source, from, to);
    // An order dragged back to the stored one is no pending change.
    if (renumberedCount(moved) === 0) {
      clearReorder();
      return;
    }
    setReordered(moved);
    setReorderKind(kind);
    setReorderError(null);
  };

  /**
   * The router renumbers each family whose order changed from its own config, children the screen
   * does not show included; a refusal names the family it was for.
   */
  const saveReorder = async () => {
    if (isReadOnly || !reorderKind) return;
    const table = reorderKind;
    setReorderError(null);
    const families = familiesOf(reordered).filter(
      (family) => orderOf(reordered, family).join() !== orderOf(loadedRules(table), family).join(),
    );
    let renumbered = false;
    const send = async () => {
      for (const family of families) {
        try {
          await systemSettingsService.reorderConntrackRules(table, family, orderOf(reordered, family));
        } catch (err) {
          // An earlier family is already renumbered on the device: reload before reporting, so the
          // rules stay busy until the device order is on screen.
          if (renumbered) await onRefresh();
          throw new Error(tc("rowError", { name: family, error: caughtMessage(err, tc("saveFailed")) }));
        }
        renumbered = true;
      }
    };
    const fail = (message: string) => {
      if (!renumbered) {
        setReorderError(message);
        return;
      }
      // An earlier family is already renumbered on the device (`send` reloaded it): drop the draft,
      // so a retry starts from the device order instead of re-sending that family's permutation.
      toast.error(tc("saveFailed"), message);
      clearReorder();
    };
    if (await run(send, t("orderSaved"), fail)) clearReorder();
  };

  const ruleCard = (kind: ConntrackRuleKind) => {
    const rules = shown(kind);
    const columns = 7 + (isReadOnly ? 0 : 2);
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{kind === "ignore" ? t("ignore.title") : t("custom.title")}</CardTitle>
            {!isReadOnly && (
              <Button size="sm" variant="outline" disabled={ruleBusy} onClick={() => openRule(kind, null)}>
                <Plus className="h-4 w-4 mr-2" />{t("addRule")}
              </Button>
            )}
          </div>
        </CardHeader>
        {!isReadOnly && reorderKind === kind && (
          <RuleReorderBanner
            count={renumberedCount(reordered)}
            saving={busy}
            error={reorderError}
            onSave={saveReorder}
            onCancel={clearReorder}
          />
        )}
        <CardContent>
          <DndContext
            sensors={kind === "ignore" ? ignoreSensors : timeoutSensors}
            collisionDetection={closestCenter}
            accessibility={ruleDragTexts}
            onDragEnd={handleDragEnd(kind)}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  {!isReadOnly && <TableHead className="w-8" />}
                  <TableHead className="w-20">{t("ruleId")}</TableHead>
                  <TableHead className="w-20">{t("ipVersion")}</TableHead>
                  <TableHead>{tc("description")}</TableHead>
                  {kind === "ignore" && <TableHead>{t("protocol")}</TableHead>}
                  <TableHead>{t("source")}</TableHead>
                  <TableHead>{t("destination")}</TableHead>
                  <TableHead>{t("inboundInterface")}</TableHead>
                  {kind === "timeout" && <TableHead>{t("custom.timeouts")}</TableHead>}
                  {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
                </TableRow>
              </TableHeader>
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
                        dragDisabled={dragDisabled(kind)}
                        onEdit={(edited) => openRule(kind, edited)}
                        onDelete={(deleted) => askDeleteRule(kind, deleted)}
                      />
                    ))
                  )}
                </TableBody>
              </SortableContext>
            </Table>
          </DndContext>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      {/* Modules */}
      <Card>
        <CardHeader>
          <CardTitle>{t("modules.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {availableModules.map((module) => (
              <div key={module} className="flex items-center gap-2">
                <Checkbox
                  id={`module-${module}`}
                  checked={enabledModules.has(module)}
                  disabled={isReadOnly || ruleBusy}
                  onCheckedChange={(value) => toggleModule(module, value === true)}
                />
                <Label htmlFor={`module-${module}`} className="font-mono">{module}</Label>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Table sizes */}
      <EditableCard id="table-sizes" className="scroll-mt-24" title={t("sizes.title")} card={sizes} canEdit={cardsEditable}>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <TextField
            id="ct-table-size"
            label={t("sizes.tableSize")}
            value={sizes.shown.tableSize}
            editing={sizes.editing}
            bounds={ranges.conntrack_table_size}
            onChange={(tableSize) => sizes.update({ tableSize })}
          />
          <TextField
            id="ct-hash-size"
            label={t("sizes.hashSize")}
            value={sizes.shown.hashSize}
            editing={sizes.editing}
            bounds={ranges.conntrack_hash_size}
            onChange={(hashSize) => sizes.update({ hashSize })}
          />
          <TextField
            id="ct-expect-table-size"
            label={t("sizes.expectTableSize")}
            value={sizes.shown.expectTableSize}
            editing={sizes.editing}
            bounds={ranges.conntrack_expect_table_size}
            onChange={(expectTableSize) => sizes.update({ expectTableSize })}
          />
          <FlagField
            id="ct-flow-accounting"
            label={tg("page.tabs.flowAccounting")}
            checked={sizes.shown.flowAccounting}
            editing={sizes.editing}
            onChange={(flowAccounting) => sizes.update({ flowAccounting })}
          />
        </div>
      </EditableCard>

      {/* TCP settings */}
      <EditableCard id="tcp-settings" className="scroll-mt-24" title={t("tcp.title")} card={tcp} canEdit={cardsEditable}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <ListField
            id="ct-tcp-loose"
            label={t("tcp.looseMode")}
            value={tcp.shown.tcpLoose}
            names={values.conntrack_tcp_loose}
            editing={tcp.editing}
            onChange={(tcpLoose) => tcp.update({ tcpLoose })}
          />
          <TextField
            id="ct-tcp-half-open"
            label={t("tcp.halfOpen")}
            value={tcp.shown.tcpHalfOpen}
            editing={tcp.editing}
            bounds={ranges.conntrack_tcp_half_open}
            onChange={(tcpHalfOpen) => tcp.update({ tcpHalfOpen })}
          />
          <TextField
            id="ct-tcp-max-retrans"
            label={t("tcp.maxRetrans")}
            value={tcp.shown.tcpMaxRetrans}
            editing={tcp.editing}
            bounds={ranges.conntrack_tcp_max_retrans}
            onChange={(tcpMaxRetrans) => tcp.update({ tcpMaxRetrans })}
          />
        </div>
      </EditableCard>

      {/* Log */}
      <EditableCard title={t("log.title")} card={log} canEdit={cardsEditable}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <ListField
            id="ct-log-level"
            label={t("log.level")}
            value={log.shown.level}
            names={values.conntrack_log_levels}
            editing={log.editing}
            onChange={(level) => log.update({ level })}
          />
          <TextField
            id="ct-log-queue-size"
            label={t("log.queueSize")}
            value={log.shown.queueSize}
            editing={log.editing}
            bounds={queueSizeRange}
            onChange={(queueSize) => log.update({ queueSize })}
          />
          <FlagField
            id="ct-log-timestamp"
            label={t("log.timestamp")}
            checked={log.shown.timestamp}
            editing={log.editing}
            onChange={(timestamp) => log.update({ timestamp })}
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <p className="text-sm font-medium">{t("log.events")}</p>
          {!isReadOnly && !addingEvent && (
            <Button
              size="sm"
              variant="outline"
              disabled={ruleBusy}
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
                        disabled={ruleBusy}
                        aria-label={tc("removeValue", { value: `${entry.event}/${entry.protocol}` })}
                        className="text-destructive hover:text-destructive"
                        onClick={() =>
                          ask({
                            title: t("log.removeTitle"),
                            message: t("log.removeConfirm", { event: entry.event, protocol: entry.protocol }),
                            send: () => systemSettingsService.setConntrackLogEvent(entry.event, entry.protocol, false),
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
      </EditableCard>

      {/* Global timeouts (1.4) */}
      {(timeoutNodes.tcp || timeoutNodes.udp || timeoutNodes.icmp || timeoutNodes.other) && (
        <EditableCard title={t("global.title")} card={timeouts} canEdit={cardsEditable}>
          {timeoutNodes.tcp && (
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">{t("global.tcp")}</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {tcpStates.map((state) => (
                  <TextField
                    key={state}
                    id={`ct-timeout-tcp-${state}`}
                    label={state}
                    value={timeouts.shown.tcp[state] ?? ""}
                    editing={timeouts.editing}
                    bounds={ranges.conntrack_timeout}
                    onChange={(value) => timeouts.update({ tcp: { ...timeouts.shown.tcp, [state]: value } })}
                  />
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold uppercase text-muted-foreground mb-2">{t("global.udpIcmpOther")}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {timeoutNodes.udp &&
                udpTimeoutStates.map((state) => (
                  <TextField
                    key={state}
                    id={`ct-timeout-udp-${state}`}
                    label={t("global.udpState", { state })}
                    value={timeouts.shown.udp[state] ?? ""}
                    editing={timeouts.editing}
                    bounds={ranges.conntrack_timeout}
                    onChange={(value) => timeouts.update({ udp: { ...timeouts.shown.udp, [state]: value } })}
                  />
                ))}
              {timeoutNodes.icmp && (
                <TextField
                  id="ct-timeout-icmp"
                  label={t("states.icmp")}
                  value={timeouts.shown.icmp}
                  editing={timeouts.editing}
                  bounds={ranges.conntrack_timeout}
                  onChange={(icmp) => timeouts.update({ icmp })}
                />
              )}
              {timeoutNodes.other && (
                <TextField
                  id="ct-timeout-other"
                  label={t("states.other")}
                  value={timeouts.shown.other}
                  editing={timeouts.editing}
                  bounds={ranges.conntrack_timeout}
                  onChange={(other) => timeouts.update({ other })}
                />
              )}
            </div>
          </div>
        </EditableCard>
      )}

      {ruleCard("ignore")}
      {ruleCard("timeout")}

      <ConntrackRuleModal
        key={ruleKeyCount}
        open={ruleOpen}
        onOpenChange={setRuleOpen}
        kind={ruleKind}
        rule={ruleEdited}
        rules={loadedRules(ruleKind)}
        families={values.conntrack_rule_families}
        protocols={values.conntrack_ignore_protocols}
        ignoreGroups={capabilities.conntrack.ignore_groups}
        inboundKeywords={values.conntrack_inbound_interface_keywords}
        tcpFlags={values.conntrack_tcp_flags}
        tcpStates={tcpStates}
        udpStates={values.conntrack_rule_udp_states}
        timeoutRange={ranges.conntrack_timeout}
        ruleRange={ranges.conntrack_rule}
        saving={busy}
        run={run}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
