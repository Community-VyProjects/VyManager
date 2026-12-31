"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RefreshCw } from "lucide-react";
import { bridgeFirewallService, type BridgeCapabilities, type BridgeRule } from "@/lib/api/firewall-bridge";
import {
  SPAN_FIELDS,
  bridgeRuleProblem,
  excludedRuleNodes,
  fieldExcluded,
  groupField,
  offeredGroupTypes,
  ruleDraftFrom,
  withDrafts,
  type BridgeGroupType,
  type BridgeListField,
  type BridgeRuleDraft,
  type BridgeRuleField,
  type BridgeRuleProblem,
  type BridgeSide,
  type BridgeValueField,
  type RangedField,
} from "@/lib/api/firewall-bridge-save-ops";
import { firewallFeatureSupported } from "@/lib/api/firewall-capability-gates";
import { caughtMessage } from "@/lib/api-error";
import { listedNames } from "@/lib/named-list-select-options";
import { nextRuleNumber as freeRuleNumber } from "@/lib/rule-list";
import {
  isActionOption,
  isLabelledRateUnit,
  isWeekday,
  joinLimitRate,
  splitLimitRate,
  toggleWeekday,
  weekdaySelected,
  useChainLabel,
  useBridgeProblemText,
} from "./bridge-firewall-form";

interface BridgeRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chain: string;
  capabilities: BridgeCapabilities;
  existingRuleNumbers: string[];
  /** Configured VRFs: an interface `name` leaf also takes a VRF. */
  vrfNames: string[];
  interfaceGroupNames: string[];
  /** Configured firewall group names per group type. */
  groupNames: Record<BridgeGroupType, string[]>;
  customChainNames: string[];
  /** The firewall group lists the page could not load. */
  listsError: string | null;
  onSuccess: () => void;
  existing?: BridgeRule | null;
}

type Tab = "basic" | "source" | "destination" | "match" | "protocol" | "advanced";

const FRAGMENT_MATCHES = ["match-frag", "match-non-frag"] as const;

const GROUP_LABELS = {
  "ipv4-address-group": "ruleModal.groupIpv4Address",
  "ipv4-network-group": "ruleModal.groupIpv4Network",
  "ipv6-address-group": "ruleModal.groupIpv6Address",
  "ipv6-network-group": "ruleModal.groupIpv6Network",
  "mac-group": "ruleModal.groupMac",
  "port-group": "ruleModal.groupPort",
} as const;

/** Label of each field a problem message names. */
const FIELD_LABELS = {
  source_mac: "ruleModal.macAddress",
  source_mac_mask: "ruleModal.macAddressMask",
  source_address: "ruleModal.ipAddressNetwork",
  source_address_mask: "ruleModal.addressMask",
  source_port: "ruleModal.ports",
  destination_mac: "ruleModal.macAddress",
  destination_mac_mask: "ruleModal.macAddressMask",
  destination_address: "ruleModal.ipAddressNetwork",
  destination_address_mask: "ruleModal.addressMask",
  destination_port: "ruleModal.ports",
  vlan_id: "ruleModal.vlanId",
  vlan_priority: "ruleModal.vlanPriority",
  queue: "ruleModal.queueNumber",
  log_options_group: "ruleModal.logGroup",
  log_options_queue_threshold: "ruleModal.logQueueThreshold",
  log_options_snapshot_length: "ruleModal.logSnapshotLength",
  mark: "ruleModal.mark",
  connection_mark: "ruleModal.connectionMark",
  dscp: "ruleModal.dscp",
  dscp_exclude: "ruleModal.dscpExclude",
  packet_length: "ruleModal.packetLength",
  packet_length_exclude: "ruleModal.packetLengthExclude",
  icmp_type: "ruleModal.icmpTypeNumeric",
  icmp_code: "ruleModal.icmpCode",
  icmpv6_type: "ruleModal.icmpv6TypeNumeric",
  icmpv6_code: "ruleModal.icmpv6Code",
  tcp_mss: "ruleModal.tcpMss",
  limit_burst: "ruleModal.burstSize",
  ttl_eq: "ruleModal.ttlEq",
  ttl_gt: "ruleModal.ttlGt",
  ttl_lt: "ruleModal.ttlLt",
  hop_limit_eq: "ruleModal.hopEq",
  hop_limit_gt: "ruleModal.hopGt",
  hop_limit_lt: "ruleModal.hopLt",
  set_dscp: "ruleModal.setDscp",
  set_mark: "ruleModal.setMark",
  set_connection_mark: "ruleModal.setConnectionMark",
  set_ttl: "ruleModal.setTtl",
  set_hop_limit: "ruleModal.setHopLimit",
  set_tcp_mss: "ruleModal.setTcpMss",
  time_startdate: "ruleModal.startDate",
  time_stopdate: "ruleModal.stopDate",
  time_starttime: "ruleModal.startTime",
  time_stoptime: "ruleModal.stopTime",
} as const;

function hasFieldLabel(field: string): field is keyof typeof FIELD_LABELS {
  return Object.prototype.hasOwnProperty.call(FIELD_LABELS, field);
}

const MATCH_TAB_FIELDS: readonly string[] = ["ethernet_type", "state", "connection_status_nat", "mark", "connection_mark"];

/** Tab holding a field's control, so a save check can show it. */
function tabOf(field: BridgeRuleField | "rule_number"): Tab {
  if (field.startsWith("source_")) return "source";
  if (field.startsWith("destination_")) return "destination";
  if (field === "protocol" || field.startsWith("tcp_") || field.startsWith("icmp")) return "protocol";
  if (field.startsWith("limit_") || field.startsWith("time_") || field.startsWith("set_")) return "advanced";
  const matchPrefixes = ["vlan_", "inbound_", "outbound_", "ttl_", "hop_limit_", "fragment_", "packet_", "dscp"];
  if (MATCH_TAB_FIELDS.includes(field) || matchPrefixes.some((prefix) => field.startsWith(prefix))) return "match";
  return "basic";
}

/** Plain numbers get a digit keypad; leaves that take `a-b` or `!n` do not. */
function numericField(field: RangedField): boolean {
  return !SPAN_FIELDS.includes(field) && field !== "mark";
}

export function BridgeRuleModal({
  open,
  onOpenChange,
  chain,
  capabilities,
  existingRuleNumbers,
  vrfNames,
  interfaceGroupNames,
  groupNames,
  customChainNames,
  listsError,
  onSuccess,
  existing,
}: BridgeRuleModalProps) {
  const t = useTranslations("firewallBridge");
  const problemText = useBridgeProblemText();
  const tc = useTranslations("common");
  const locale = useLocale();
  const isEdit = !!existing;
  const [draft, setDraft] = useState<BridgeRuleDraft>(() =>
    existing ? ruleDraftFrom(existing) : { ...ruleDraftFrom(null), action: "accept" },
  );
  const [drafts, setDrafts] = useState<Partial<Record<BridgeListField, string>>>({});
  const [tab, setTab] = useState<Tab>("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Unit picked before an amount exists (an empty amount stores no rate).
  const [rateUnit, setRateUnit] = useState(
    () => splitLimitRate(existing?.limit_rate ?? "", capabilities.limit_rate_units).unit ?? capabilities.limit_rate_units[0] ?? "",
  );
  const chainLabel = useChainLabel();

  // Blank when every number is taken: the save check refuses it.
  const nextRuleNumber = freeRuleNumber(existingRuleNumbers, capabilities.ranges.rule_number);

  const set = <K extends keyof BridgeRuleDraft>(field: K, value: BridgeRuleDraft[K]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const has = (feature: string) => firewallFeatureSupported(capabilities, feature);
  const excluded = excludedRuleNodes(capabilities, chain);
  // A field is on this chain unless an excluded rule path covers it.
  const on = (field: BridgeRuleField) => !fieldExcluded(excluded, field);

  // MAC addresses, VLAN id and priority, interfaces, log and queue options are on both labs.
  const show = {
    description: has("rule_description"),
    address: has("ip_matching"),
    addressMask: has("address_mask"),
    macMask: has("mac_address_mask"),
    port: has("port_matching"),
    groups: has("firewall_groups"),
    vlanEthernetType: has("vlan_ethernet_type"),
    inbound: on("inbound_interface"),
    outbound: on("outbound_interface"),
    ethernetType: has("ethernet_type_matching"),
    packetType: has("packet_type"),
    state: has("state_matching") && on("state"),
    connectionStatusNat: has("connection_status_nat") && on("connection_status_nat"),
    mark: has("mark_matching") && on("mark"),
    connectionMark: has("mark_matching") && on("connection_mark"),
    dscp: has("dscp_matching"),
    packetLength: has("packet_length"),
    packetLengthExclude: has("packet_length_exclude"),
    ttl: has("ttl_matching"),
    fragment: has("fragment_matching"),
    lastUsed: has("last_used"),
    protocol: has("protocol_matching"),
    tcp: has("tcp_flags"),
    icmp: has("icmp_matching"),
    limit: has("rate_limiting"),
    time: has("time_based"),
  };
  const setFields = (
    ["set_dscp", "set_mark", "set_connection_mark", "set_ttl", "set_hop_limit", "set_tcp_mss"] as const
  ).filter((field) => has("packet_modifications") && on(field));
  const showProtocolTab = show.protocol || show.tcp || show.icmp;
  const showAdvancedTab = show.limit || show.time || setFields.length > 0;
  const groupTypes = show.groups ? offeredGroupTypes(capabilities) : [];

  const actions = listedNames(
    Object.prototype.hasOwnProperty.call(capabilities.chain_actions, chain)
      ? capabilities.chain_actions[chain]
      : capabilities.supported_actions,
    draft.action,
  );
  const jumpTargets = customChainNames.filter((name) => name !== chain);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const problemMessage = (issue: BridgeRuleProblem): string => {
    const values = { ...issue.params };
    // The list is a set of alternatives: "tcp, udp or tcp_udp".
    if (issue.lists) values.protocols = new Intl.ListFormat(locale, { type: "disjunction" }).format(issue.lists.protocols);
    if (hasFieldLabel(issue.field)) values.field = t(FIELD_LABELS[issue.field]);
    return problemText(issue.problem, values);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const fields = withDrafts(draft, drafts);
    const problem = bridgeRuleProblem(fields, capabilities, existing ? { excluded, original: existing } : { ruleNumber: nextRuleNumber, excluded });
    if (problem) {
      setError(problemMessage(problem));
      setTab(tabOf(problem.field));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (existing) {
        await bridgeFirewallService.updateRule(chain, existing, fields, excluded);
      } else {
        await bridgeFirewallService.createRule(chain, nextRuleNumber, fields, excluded);
      }
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("ruleModal.updateFailed") : t("ruleModal.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  const setAction = (action: string) =>
    setDraft((current) => ({
      ...current,
      action,
      jump_target: action === "jump" ? current.jump_target : "",
      queue: action === "queue" ? current.queue : "",
      queue_options: action === "queue" ? current.queue_options : [],
    }));

  const setLog = (log: boolean) =>
    setDraft((current) =>
      log
        ? { ...current, log }
        : {
            ...current,
            log,
            log_options_level: "",
            log_options_group: "",
            log_options_queue_threshold: "",
            log_options_snapshot_length: "",
          },
    );

  // ------------------------------------------------------------------------
  // Field renderers
  // ------------------------------------------------------------------------

  const textField = (field: BridgeValueField, label: string, placeholder?: string) => (
    <div className="space-y-2" key={field}>
      <Label htmlFor={`bridge-${field}`}>{label}</Label>
      <Input
        id={`bridge-${field}`}
        value={draft[field]}
        onChange={(e) => set(field, e.target.value)}
        placeholder={placeholder}
        className="font-mono"
      />
    </div>
  );

  const rangePlaceholder = (field: RangedField) => {
    const range = capabilities.ranges[field];
    return range && tc("rangePlaceholder", range);
  };

  // A leaf that also takes a range or a `!` is text with the bounds as its placeholder.
  const rangedField = (field: RangedField & BridgeValueField, label: string) =>
    numericField(field) ? (
      <NumberField
        key={field}
        id={`bridge-${field}`}
        label={label}
        value={draft[field]}
        onChange={(value) => set(field, value)}
        range={capabilities.ranges[field]}
        mono
      />
    ) : (
      textField(field, label, rangePlaceholder(field))
    );

  const pickField = (field: BridgeValueField, label: string, names: string[], required = false) => (
    <div className="space-y-2" key={field}>
      <Label htmlFor={`bridge-${field}`}>{label}{required && <span className="text-destructive"> *</span>}</Label>
      <NamedListSelect
        disabled={saving}
        id={`bridge-${field}`}
        value={draft[field]}
        names={names}
        onValueChange={(value) => set(field, value)}
      />
    </div>
  );

  const multiField = (field: RangedField & BridgeListField, label: string) => (
    <MultiValueInput
      disabled={saving}
      key={field}
      id={`bridge-${field}`}
      label={label}
      values={draft[field]}
      onChange={(values) => set(field, values)}
      draft={drafts[field] ?? ""}
      onDraftChange={(text) => setDrafts((current) => ({ ...current, [field]: text }))}
      placeholder={rangePlaceholder(field)}
      addLabel={tc("addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
    />
  );

  const checkList = (field: BridgeListField, label: string, values: string[]) => {
    const offered = [...values, ...draft[field].filter((value) => !values.includes(value))];
    return (
      <div className="space-y-2" key={field} role="group" aria-labelledby={`bridge-${field}-label`}>
        <p id={`bridge-${field}-label`} className="text-sm font-medium leading-none">
          {label}
        </p>
        <div className="flex flex-wrap gap-4">
          {offered.map((value) => (
            <div key={value} className="flex items-center gap-2">
              <Checkbox
                id={`bridge-${field}-${value}`}
                checked={draft[field].includes(value)}
                onCheckedChange={(checked) =>
                  set(
                    field,
                    checked === true ? [...draft[field], value] : draft[field].filter((item) => item !== value),
                  )
                }
              />
              <Label htmlFor={`bridge-${field}-${value}`} className="font-mono font-normal">
                {value}
              </Label>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const flagField = (field: "disabled" | "last_used", label: string) => (
    <div className="flex items-center gap-2" key={field}>
      <Checkbox id={`bridge-${field}`} checked={draft[field]} onCheckedChange={(c) => set(field, c === true)} />
      <Label htmlFor={`bridge-${field}`} className="font-normal">
        {label}
      </Label>
    </div>
  );

  const addressField = (side: BridgeSide) => {
    const field = `${side}_address` as const;
    const negated = draft[field].startsWith("!");
    const address = negated ? draft[field].slice(1) : draft[field];
    return (
      <div className="space-y-2">
        <Label htmlFor={`bridge-${field}`}>{t("ruleModal.ipAddressNetwork")}</Label>
        <Input
          id={`bridge-${field}`}
          value={address}
          onChange={(e) => set(field, negated ? `!${e.target.value}` : e.target.value)}
          placeholder={t("ruleModal.ipPlaceholder")}
          className="font-mono"
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id={`bridge-${field}-negate`}
            checked={negated}
            onCheckedChange={(c) => set(field, c === true ? `!${address}` : address)}
          />
          <Label htmlFor={`bridge-${field}-negate`} className="text-xs font-normal text-muted-foreground">
            {t("ruleModal.negate")}
          </Label>
        </div>
      </div>
    );
  };

  const interfaceFields = (direction: "inbound" | "outbound") => {
    const nameField = `${direction}_interface` as const;
    const groupFieldName = `${direction}_interface_group` as const;
    return (
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor={`bridge-${nameField}`}>
            {direction === "inbound" ? t("ruleModal.inboundInterface") : t("ruleModal.outboundInterface")}
          </Label>
          <InterfaceSelect
            disabled={saving}
            id={`bridge-${nameField}`}
            value={draft[nameField]}
            onValueChange={(value) =>
              setDraft((current) => ({
                ...current,
                [nameField]: value,
                [groupFieldName]: value ? "" : current[groupFieldName],
              }))
            }
            extraOptions={vrfNames.map((vrf) => ({ label: vrf, value: vrf }))}
            noneOption={{ label: tc("none"), value: "" }}
            placeholder={tc("none")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`bridge-${groupFieldName}`}>
            {direction === "inbound" ? t("ruleModal.inboundInterfaceGroup") : t("ruleModal.outboundInterfaceGroup")}
          </Label>
          <NamedListSelect
            disabled={saving}
            id={`bridge-${groupFieldName}`}
            value={draft[groupFieldName]}
            names={interfaceGroupNames}
            onValueChange={(value) =>
              setDraft((current) => ({
                ...current,
                [groupFieldName]: value,
                [nameField]: value ? "" : current[nameField],
              }))
            }
          />
        </div>
      </div>
    );
  };

  const sideTab = (side: BridgeSide) => (
    <TabsContent value={side} className="space-y-4 mt-4">
      <div className="grid grid-cols-2 gap-4">
        {textField(`${side}_mac`, t("ruleModal.macAddress"), t("ruleModal.macPlaceholder"))}
        {show.macMask && textField(`${side}_mac_mask`, t("ruleModal.macAddressMask"))}
      </div>
      {(show.address || show.addressMask) && (
        <div className="grid grid-cols-2 gap-4">
          {show.address && addressField(side)}
          {show.addressMask && textField(`${side}_address_mask`, t("ruleModal.addressMask"))}
        </div>
      )}
      {show.port && textField(`${side}_port`, t("ruleModal.ports"), t("ruleModal.portPlaceholder"))}
      {groupTypes.length > 0 && (
        <div className="grid grid-cols-2 gap-4">
          {groupTypes.map((type) => pickField(groupField(side, type), t(GROUP_LABELS[type]), groupNames[type]))}
        </div>
      )}
    </TabsContent>
  );

  const fragment = draft.fragment_match_frag ? "match-frag" : draft.fragment_match_non_frag ? "match-non-frag" : "";
  const rate = splitLimitRate(draft.limit_rate, capabilities.limit_rate_units);
  const unit = rate.unit ?? rateUnit;
  const ruleNumberChunk = (chunks: ReactNode) => (
    <span className="font-mono font-semibold text-foreground">{chunks}</span>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("ruleModal.editTitle") : t("ruleModal.createTitle")}</DialogTitle>
          <DialogDescription className="sr-only">
            {isEdit
              ? t("ruleModal.editDescription", { number: existing.rule_number, chain: chainLabel(chain) })
              : t("ruleModal.createDescription", { chain: chainLabel(chain) })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <FormErrorLine message={listsError} />
            <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="w-full">
              <TabsList className="w-full">
                <TabsTrigger value="basic" className="flex-1">{t("ruleModal.tabs.basic")}</TabsTrigger>
                <TabsTrigger value="source" className="flex-1">{t("columns.source")}</TabsTrigger>
                <TabsTrigger value="destination" className="flex-1">{t("columns.destination")}</TabsTrigger>
                <TabsTrigger value="match" className="flex-1">{t("ruleModal.tabs.match")}</TabsTrigger>
                {showProtocolTab && (
                  <TabsTrigger value="protocol" className="flex-1">{t("columns.protocol")}</TabsTrigger>
                )}
                {showAdvancedTab && (
                  <TabsTrigger value="advanced" className="flex-1">{t("ruleModal.tabs.advanced")}</TabsTrigger>
                )}
              </TabsList>

              {/* Basic */}
              <TabsContent value="basic" className="space-y-4 mt-4">
                <div className="bg-muted/50 rounded-md px-3 py-2">
                  <p className="text-sm text-muted-foreground">
                    {isEdit ? (
                      <>
                        {t.rich("ruleModal.editingRule", { number: existing.rule_number, num: ruleNumberChunk })}
                        <span className="sr-only">{t("ruleModal.ruleNumberFixed")}</span>
                      </>
                    ) : (
                      t.rich("ruleModal.willBeCreatedAs", { number: nextRuleNumber, num: ruleNumberChunk })
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="bridge-action">{t("page.tableAction")} <span className="text-destructive">*</span></Label>
                    <Select value={draft.action} onValueChange={setAction} disabled={saving}>
                      <SelectTrigger id="bridge-action">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {actions.map((action) => (
                          <SelectItem key={action} value={action}>
                            {isActionOption(action) ? t(`actionOptions.${action}`) : action}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {draft.action === "jump" && pickField("jump_target", t("ruleModal.jumpTarget"), jumpTargets, true)}
                  {draft.action === "queue" && rangedField("queue", t("ruleModal.queueNumber"))}
                </div>

                {draft.action === "queue" &&
                  checkList("queue_options", t("ruleModal.queueOptions"), capabilities.queue_option_values)}

                {show.description && (
                  <div className="space-y-2">
                    <Label htmlFor="bridge-description">{tc("description")}</Label>
                    <Input
                      id="bridge-description"
                      value={draft.description}
                      onChange={(e) => set("description", e.target.value)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap gap-6">
                  <div className="flex items-center gap-2">
                    <Checkbox id="bridge-log" checked={draft.log} onCheckedChange={(c) => setLog(c === true)} />
                    <Label htmlFor="bridge-log" className="font-normal">{t("ruleModal.enableLogging")}</Label>
                  </div>
                  {flagField("disabled", isEdit ? tc("disabled") : t("ruleModal.createDisabled"))}
                  {show.lastUsed && flagField("last_used", t("ruleModal.lastUsed"))}
                </div>

                {draft.log && (
                  <div className="grid grid-cols-2 gap-4">
                    {pickField("log_options_level", t("ruleModal.logLevel"), capabilities.log_level_values)}
                    {rangedField("log_options_group", t("ruleModal.logGroup"))}
                    {rangedField("log_options_queue_threshold", t("ruleModal.logQueueThreshold"))}
                    {rangedField("log_options_snapshot_length", t("ruleModal.logSnapshotLength"))}
                  </div>
                )}
              </TabsContent>

              {sideTab("source")}
              {sideTab("destination")}

              {/* Match */}
              <TabsContent value="match" className="space-y-4 mt-4">
                <div className="grid grid-cols-3 gap-4">
                  {rangedField("vlan_id", t("ruleModal.vlanId"))}
                  {rangedField("vlan_priority", t("ruleModal.vlanPriority"))}
                  {show.vlanEthernetType &&
                    pickField("vlan_ethernet_type", t("ruleModal.vlanEthernetType"), capabilities.ethernet_type_values)}
                </div>
                {show.inbound && interfaceFields("inbound")}
                {show.outbound && interfaceFields("outbound")}
                {(show.ethernetType || show.packetType) && (
                  <div className="grid grid-cols-2 gap-4">
                    {show.ethernetType &&
                      pickField("ethernet_type", t("columns.ethernetType"), capabilities.ethernet_type_values)}
                    {show.packetType &&
                      pickField("packet_type", t("ruleModal.packetType"), capabilities.packet_type_values)}
                  </div>
                )}
                {show.state && checkList("state", t("ruleModal.state"), capabilities.state_values)}
                {show.connectionStatusNat &&
                  pickField(
                    "connection_status_nat",
                    t("ruleModal.connectionStatusNat"),
                    capabilities.connection_status_nat_values,
                  )}
                {(show.mark || show.connectionMark) && (
                  <div className="grid grid-cols-2 gap-4">
                    {show.mark && rangedField("mark", t("ruleModal.mark"))}
                    {show.connectionMark && multiField("connection_mark", t("ruleModal.connectionMark"))}
                  </div>
                )}
                {show.dscp && (
                  <div className="grid grid-cols-2 gap-4">
                    {multiField("dscp", t("ruleModal.dscp"))}
                    {multiField("dscp_exclude", t("ruleModal.dscpExclude"))}
                  </div>
                )}
                {(show.packetLength || show.packetLengthExclude) && (
                  <div className="grid grid-cols-2 gap-4">
                    {show.packetLength && multiField("packet_length", t("ruleModal.packetLength"))}
                    {show.packetLengthExclude && multiField("packet_length_exclude", t("ruleModal.packetLengthExclude"))}
                  </div>
                )}
                {show.ttl && (
                  <div className="grid grid-cols-3 gap-4">
                    {rangedField("ttl_eq", t("ruleModal.ttlEq"))}
                    {rangedField("ttl_gt", t("ruleModal.ttlGt"))}
                    {rangedField("ttl_lt", t("ruleModal.ttlLt"))}
                    {rangedField("hop_limit_eq", t("ruleModal.hopEq"))}
                    {rangedField("hop_limit_gt", t("ruleModal.hopGt"))}
                    {rangedField("hop_limit_lt", t("ruleModal.hopLt"))}
                  </div>
                )}
                {show.fragment && (
                  <div className="space-y-2">
                    <Label htmlFor="bridge-fragment">{t("ruleModal.fragmentMatch")}</Label>
                    <NamedListSelect
                      disabled={saving}
                      id="bridge-fragment"
                      value={fragment}
                      names={[...FRAGMENT_MATCHES]}
                      labels={{
                        "match-frag": t("ruleModal.matchFrag"),
                        "match-non-frag": t("ruleModal.matchNonFrag"),
                      }}
                      onValueChange={(value) =>
                        setDraft((current) => ({
                          ...current,
                          fragment_match_frag: value === "match-frag",
                          fragment_match_non_frag: value === "match-non-frag",
                        }))
                      }
                    />
                  </div>
                )}
              </TabsContent>

              {/* Protocol */}
              {showProtocolTab && (
                <TabsContent value="protocol" className="space-y-4 mt-4">
                  {show.protocol && pickField("protocol", t("columns.protocol"), capabilities.protocol_values)}
                  {show.tcp && (
                    <>
                      {checkList("tcp_flags", t("columns.tcpFlags"), capabilities.tcp_flag_names)}
                      {checkList("tcp_flags_not", t("ruleModal.tcpFlagsNot"), capabilities.tcp_flag_names)}
                      {rangedField("tcp_mss", t("ruleModal.tcpMss"))}
                    </>
                  )}
                  {show.icmp && (
                    <>
                      <div className="grid grid-cols-3 gap-4">
                        {pickField("icmp_type_name", t("ruleModal.icmpTypeName"), capabilities.icmp_type_names)}
                        {rangedField("icmp_type", t("ruleModal.icmpTypeNumeric"))}
                        {rangedField("icmp_code", t("ruleModal.icmpCode"))}
                      </div>
                      <div className="grid grid-cols-3 gap-4">
                        {pickField("icmpv6_type_name", t("ruleModal.icmpv6TypeName"), capabilities.icmpv6_type_names)}
                        {rangedField("icmpv6_type", t("ruleModal.icmpv6TypeNumeric"))}
                        {rangedField("icmpv6_code", t("ruleModal.icmpv6Code"))}
                      </div>
                    </>
                  )}
                </TabsContent>
              )}

              {/* Advanced */}
              {showAdvancedTab && (
                <TabsContent value="advanced" className="space-y-4 mt-4">
                  {show.limit && (
                    <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-2 col-span-2">
                          <Label htmlFor="bridge-limit_rate">{t("ruleModal.rateLimit")}</Label>
                          <div className="flex gap-2">
                            <Input
                              id="bridge-limit_rate"
                              inputMode="numeric"
                              placeholder={t("ruleModal.numberPlaceholder")}
                              value={rate.amount}
                              onChange={(e) => set("limit_rate", joinLimitRate(e.target.value, unit))}
                              className="flex-1 font-mono"
                            />
                            <Select
                              disabled={saving}
                              value={unit}
                              onValueChange={(next) => {
                                setRateUnit(next);
                                set("limit_rate", joinLimitRate(rate.amount, next));
                              }}
                            >
                              <SelectTrigger className="w-[120px]" aria-label={t("ruleModal.rateUnit")}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {capabilities.limit_rate_units.map((option) => (
                                  <SelectItem key={option} value={option}>
                                    {isLabelledRateUnit(option) ? t(`ruleModal.rateUnits.${option}`) : `/${option}`}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        {rangedField("limit_burst", t("ruleModal.burstSize"))}
                    </div>
                  )}

                  {show.time && (
                    <div className="space-y-4">
                      <h4 className="text-sm font-medium">{t("ruleModal.timeBasedRules")}</h4>
                      <div className="grid grid-cols-2 gap-4">
                        {textField("time_starttime", t("ruleModal.startTime"), t("ruleModal.timePlaceholder"))}
                        {textField("time_stoptime", t("ruleModal.stopTime"), t("ruleModal.timePlaceholder"))}
                        {textField("time_startdate", t("ruleModal.startDate"), t("ruleModal.datePlaceholder"))}
                        {textField("time_stopdate", t("ruleModal.stopDate"), t("ruleModal.datePlaceholder"))}
                      </div>
                      <div className="space-y-2" role="group" aria-labelledby="bridge-time_weekdays-label">
                        <p id="bridge-time_weekdays-label" className="text-sm font-medium leading-none">
                          {t("ruleModal.activeDays")}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {capabilities.weekdays.map((day) => (
                            <Button
                              key={day}
                              type="button"
                              variant={weekdaySelected(draft.time_weekdays, day) ? "default" : "outline"}
                              size="sm"
                              className="w-12"
                              aria-pressed={weekdaySelected(draft.time_weekdays, day)}
                              onClick={() => set("time_weekdays", toggleWeekday(draft.time_weekdays, day, capabilities.weekdays))}
                            >
                              {isWeekday(day) ? t(`ruleModal.weekdays.${day}`) : day}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {setFields.length > 0 && (
                    <div className="space-y-4">
                      <h4 className="text-sm font-medium">{t("ruleModal.packetModifications")}</h4>
                      <div className="grid grid-cols-2 gap-4">
                        {setFields.map((field) => rangedField(field, t(FIELD_LABELS[field])))}
                      </div>
                    </div>
                  )}
                </TabsContent>
              )}
            </Tabs>

            <FormErrorLine message={error} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
                {saving ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                    {isEdit ? tc("saving") : tc("creating")}
                  </>
                ) : isEdit ? (
                  tc("saveChanges")
                ) : (
                  t("ruleModal.createRule")
                )}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
