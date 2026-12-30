"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { CountryMultiSelect } from "@/components/firewall/CountryMultiSelect";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import {
  routeService,
  type PolicyRouteRule,
  type RouteCapabilitiesResponse,
  type RoutePolicyType,
  type RouteRangeKey,
  type RouteV15RangeKey,
} from "@/lib/api/route";
import {
  NO_DRAFTS,
  emptyRuleForm,
  normalizeRuleForm,
  routeRuleProblem,
  ruleFormFrom,
  withDrafts,
  type ChipKey,
  type RouteRuleDrafts,
  type RouteRuleForm,
  type SingleKey,
} from "@/lib/api/route-save-ops";
import { nextRuleNumber } from "@/lib/rule-list";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { usePickLists } from "@/hooks/usePickLists";
import {
  groupKindOf,
  groupNames,
  joinInverted,
  isSharedPolicyError,
  joinLimitRate,
  splitInverted,
  splitLimitRate,
  type GroupKind,
} from "./route-rule-form";
import { isFieldRange } from "@/lib/save-issue";

const PICKS = ["firewallGroups"] as const;

interface RouteRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  policyType: RoutePolicyType;
  policyName: string;
  capabilities: RouteCapabilitiesResponse;
  /** The stored rule on edit; null on create. */
  existing: PolicyRouteRule | null;
  /** Rule numbers the policy already has (a new rule may not reuse one). */
  existingRuleNumbers: number[];
}

type TableMode = "none" | "main" | "custom";

interface CheckboxGroupProps {
  /** Id of the heading that names the group. */
  labelledBy: string;
  idPrefix: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  labels?: Record<string, string>;
}

/** One checkbox per capability value; a stored value the list lacks stays shown. */
function CheckboxGroup({ labelledBy, idPrefix, options, selected, onChange, disabled, labels }: CheckboxGroupProps) {
  const extra = selected.filter((value) => !options.includes(value));
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-x-4 gap-y-2">
      {[...options, ...extra].map((value) => {
        const id = `${idPrefix}-${value}`;
        return (
          <div key={value} className="flex items-center space-x-2">
            <Checkbox
              id={id}
              checked={selected.includes(value)}
              onCheckedChange={(checked) =>
                onChange(checked === true ? [...selected, value] : selected.filter((v) => v !== value))
              }
              disabled={disabled}
            />
            <Label htmlFor={id} className="text-sm font-normal cursor-pointer font-mono">
              {labels?.[value] ?? value}
            </Label>
          </div>
        );
      })}
    </div>
  );
}

export function RouteRuleModal({
  open,
  onOpenChange,
  onSuccess,
  policyType,
  policyName,
  capabilities: caps,
  existing,
  existingRuleNumbers,
}: RouteRuleModalProps) {
  const t = useTranslations("routeRuleModal");
  const tp = useTranslations("routePolicy");
  const tc = useTranslations("common");
  const rangeLabels = {
    icmpCodeRange: t("icmp.code"),
    icmpTypeRange: t("icmp.type"),
    ttlRange: t("compare.ttlTitle"),
    hopLimitRange: t("compare.hopLimitTitle"),
    limitBurstRange: t("limit.burst"),
  };
  /** Fields of the Set Actions tab, whose labels the match tabs have too. */
  const setLabels = {
    setConnectionMarkRange: t("state.connectionMark"),
    setMarkRange: t("state.mark"),
    setDscpRange: t("packet.dscp"),
    setTcpMssRange: t("protocol.tcpMss"),
  };
  const isEdit = modalIsEdit(existing);

  const [form, setForm] = useState<RouteRuleForm>(() =>
    modalIsEdit(existing) ? ruleFormFrom(existing) : emptyRuleForm(nextRuleNumber(existingRuleNumbers, caps.ranges.rule)),
  );
  const [sourceGroupKind, setSourceGroupKind] = useState<GroupKind>(() => groupKindOf(form, "source"));
  const [destinationGroupKind, setDestinationGroupKind] = useState<GroupKind>(() =>
    groupKindOf(form, "destination"),
  );
  const [tableMode, setTableMode] = useState<TableMode>(() =>
    form.set_table === "main" ? "main" : form.set_table ? "custom" : "none",
  );
  const [protocolByNumber, setProtocolByNumber] = useState(() => /^\d+$/.test(form.protocol));
  const [icmpv6ByNumber, setIcmpv6ByNumber] = useState(() => /^\d+$/.test(form.icmpv6_type));
  const [drafts, setDrafts] = useState<RouteRuleDrafts>(NO_DRAFTS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { lists: { firewallGroups }, error: groupsError } = usePickLists(PICKS);
  const names = groupNames(firewallGroups, policyType);
  const { values, ranges } = caps;
  const geoipOn = caps.features.geoip_matching.supported === true;
  const tcpMssOn = caps.features.tcp_mss_matching.supported === true;
  const vrfOn = caps.features.vrf_routing.supported === true;
  const rateUnits = caps.features.limit_rate.units;
  const loadedRecent = existing && (existing.match.recent_count || existing.match.recent_time) ? existing.match : null;
  // 1.4 cannot set a rate; a loaded one is shown read-only so it can still be removed.
  const loadedRate14 = rateUnits.length === 0 && existing?.match.limit_rate ? existing.match.limit_rate : null;
  const lockedRule = lockedIdentity(existing, (r) => String(r.rule_number), form.rule_number);

  const set = <K extends keyof RouteRuleForm>(key: K, value: RouteRuleForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = routeRuleProblem(policyType, existing, saved, caps, existingRuleNumbers);
    if (issue) {
      const { problem: key, params } = issue;
      setError(
        isDescriptionProblem(key)
          ? tc(key, params)
          : isFieldRange(rangeLabels, key) ? tc("rangeError", { field: rangeLabels[key], ...params })
          : isFieldRange(setLabels, key)
            ? tc("rowError", { name: t("tabs.set"), error: tc("rangeError", { field: setLabels[key], ...params }) })
          : isSharedPolicyError(key) ? tp(`policyErrors.${key}`, params) : t(`errors.${key}`, params),
      );
      return;
    }
    // The stored rule number, not the form field, picks the rule an edit writes.
    const write = modalWriteKind(existing ? { name: String(existing.rule_number) } : null);
    const ruleNumber = write.kind === "update" ? Number(write.name) : Number(normalizeRuleForm(saved, caps).rule_number);
    setSaving(true);
    setError(null);
    try {
      await routeService.saveRule(policyType, policyName, ruleNumber, existing, saved, caps);
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("errors.updateFailed") : t("errors.createFailed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const rangeHint = (key: RouteRangeKey | RouteV15RangeKey): string | undefined => {
    const range = ranges[key];
    return range && tc("rangePlaceholder", { ...range });
  };

  // A text leaf; `rangeKey` shows the bounds of a leaf that also takes a range or a `!` (match mark, tcp mss).
  const textField = (key: SingleKey, label: string, placeholder?: string, rangeKey?: RouteRangeKey | RouteV15RangeKey) => (
    <div className="space-y-2">
      <Label htmlFor={`rr-${key}`}>{label}</Label>
      <Input
        id={`rr-${key}`}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        placeholder={placeholder ?? (rangeKey ? rangeHint(rangeKey) : undefined)}
        className="font-mono"
      />
    </div>
  );

  const numberField = (key: SingleKey, label: string, rangeKey: RouteRangeKey) => (
    <NumberField
      id={`rr-${key}`}
      label={label}
      value={form[key]}
      onChange={(value) => set(key, value)}
      range={ranges[rangeKey]}
      mono
    />
  );

  const listField = (key: ChipKey, label: string, rangeKey: RouteRangeKey | RouteV15RangeKey) => (
    <MultiValueInput
      label={label}
      values={form[key]}
      onChange={(next) => set(key, next)}
      draft={drafts[key]}
      onDraftChange={(draft) => setDrafts((prev) => ({ ...prev, [key]: draft }))}
      placeholder={rangeHint(rangeKey)}
      disabled={saving}
    />
  );

  const invertCheckbox = (key: SingleKey, name: string, inverted: boolean) => (
    <div className="flex items-center space-x-2">
      <Checkbox
        id={`rr-${key}-invert`}
        checked={inverted}
        onCheckedChange={(checked) => set(key, joinInverted(name, checked === true))}
        disabled={saving || !name}
      />
      <Label htmlFor={`rr-${key}-invert`} className="text-sm font-normal cursor-pointer">
        {t("invertMatch")}
      </Label>
    </div>
  );

  const invertedField = (key: SingleKey, label: string, example: string) => {
    const { name, inverted } = splitInverted(form[key]);
    return (
      <div className="space-y-2">
        <Label htmlFor={`rr-${key}`}>{label}</Label>
        <Input
          id={`rr-${key}`}
          value={name}
          onChange={(e) => set(key, joinInverted(e.target.value, inverted))}
          placeholder={t("examplePlaceholder", { example })}
          className="font-mono"
        />
        {invertCheckbox(key, name, inverted)}
      </div>
    );
  };

  const groupPick = (key: SingleKey, label: string, options: string[]) => {
    const { name, inverted } = splitInverted(form[key]);
    return (
      <div className="space-y-2">
        <Label htmlFor={`rr-${key}`}>{label}</Label>
        <NamedListSelect
          id={`rr-${key}`}
          value={name}
          names={options}
          onValueChange={(next) => set(key, joinInverted(next, inverted))}
          disabled={saving}
        />
        {invertCheckbox(key, name, inverted)}
      </div>
    );
  };

  /** Protocol by name from the list (invertible) or by number (not invertible). */
  const protocolField = () => {
    if (!protocolByNumber) {
      return (
        <div className="space-y-2">
          {groupPick("protocol", t("protocol.protocol"), values.protocols)}
          {protocolByNumberToggle}
        </div>
      );
    }
    // Lab: a numeric protocol cannot be negated (`'!6' is not a valid IP protocol`), so no invert here.
    return (
      <div className="space-y-2">
        {numberField("protocol", t("protocol.protocol"), "protocol")}
        {protocolByNumberToggle}
      </div>
    );
  };

  const protocolByNumberToggle = (
    <div className="flex items-center space-x-2">
      <Checkbox
        id="rr-protocol-by-number"
        checked={protocolByNumber}
        onCheckedChange={(checked) => {
          setProtocolByNumber(checked === true);
          set("protocol", "");
        }}
        disabled={saving}
      />
      <Label htmlFor="rr-protocol-by-number" className="text-sm font-normal cursor-pointer">
        {t("protocol.byNumber")}
      </Label>
    </div>
  );

  const sidePanel = (side: "source" | "destination") => {
    const kind = side === "source" ? sourceGroupKind : destinationGroupKind;
    const setKind = side === "source" ? setSourceGroupKind : setDestinationGroupKind;
    const changeKind = (next: GroupKind) => {
      setKind(next);
      setForm((prev) => ({
        ...prev,
        [`${side}_group_address`]: "",
        [`${side}_group_network`]: "",
        [`${side}_group_domain`]: "",
      }));
    };
    const example = policyType === "route6" ? "2001:db8::/32" : "192.0.2.0/24";
    return (
      <div className="space-y-4">
        <h3 className="font-semibold text-sm">{t(`side.${side}`)}</h3>
        {invertedField(`${side}_address`, t("address.address"), example)}
        {side === "source" && invertedField("source_mac_address", t("address.mac"), "00:11:22:33:44:55")}
        {textField(`${side}_port`, tc("port"), t("examplePlaceholder", { example: "80,443,8000-9000" }))}

        <div className="space-y-2">
          <p id={`rr-${side}-kind-label`} className="text-sm font-medium leading-none">
            {t("groups.addressGroupKind")}
          </p>
          <RadioGroup
            aria-labelledby={`rr-${side}-kind-label`}
            value={kind || "none"}
            onValueChange={(v) => changeKind(v === "none" ? "" : (v as GroupKind))}
            disabled={saving}
          >
            {(["none", "address", "network", "domain"] as const).map((value) => (
              <div key={value} className="flex items-center space-x-2">
                <RadioGroupItem value={value} id={`rr-${side}-kind-${value}`} />
                <Label htmlFor={`rr-${side}-kind-${value}`} className="font-normal cursor-pointer">
                  {value === "none" ? tc("none") : t(`groups.${value}Group`)}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {kind && groupPick(`${side}_group_${kind}`, t(`groups.${kind}Group`), names[kind])}
        </div>
        {groupPick(`${side}_group_mac`, t("groups.macGroup"), names.mac)}
        {groupPick(`${side}_group_port`, t("groups.portGroup"), names.port)}

        {geoipOn && (
          <div className="space-y-3">
            <CountryMultiSelect
              id={`rr-${side}-geoip-country`}
              label={t("geoip.countryCodes")}
              value={form[`${side}_geoip_country_code`]}
              onChange={(next) => set(`${side}_geoip_country_code`, next)}
            />
            {listField(`${side}_geoip_asn`, t("geoip.asn"), "geoip_asn")}
            <div className="flex items-center space-x-2">
              <Checkbox
                id={`rr-${side}-geoip-inverse`}
                checked={form[`${side}_geoip_inverse`]}
                onCheckedChange={(checked) => set(`${side}_geoip_inverse`, checked === true)}
                disabled={saving}
              />
              <Label htmlFor={`rr-${side}-geoip-inverse`} className="text-sm font-normal cursor-pointer">
                {t("geoip.inverse")}
              </Label>
            </div>
          </div>
        )}
      </div>
    );
  };

  const compareFields = (prefix: "ttl" | "hop_limit", title: string) => (
    <div className="space-y-3">
      <h3 className="font-semibold text-sm">{title}</h3>
      <div className="grid grid-cols-3 gap-4">
        {(values.compare_ops).map((cmp) =>
          cmp === "eq" || cmp === "gt" || cmp === "lt" ? (
            <div key={cmp}>{numberField(`${prefix}_${cmp}`, t(`compare.${cmp}`), "ttl")}</div>
          ) : null,
        )}
      </div>
    </div>
  );

  const weekdayLabels: Record<string, string> = {
    Monday: t("time.days.mon"),
    Tuesday: t("time.days.tue"),
    Wednesday: t("time.days.wed"),
    Thursday: t("time.days.thu"),
    Friday: t("time.days.fri"),
    Saturday: t("time.days.sat"),
    Sunday: t("time.days.sun"),
  };
  const rate = splitLimitRate(form.limit_rate);
  const recentRemoved = loadedRecent !== null && !form.recent_count && !form.recent_time;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("editTitle", { number: lockedRule.value }) : tp("page.addRule")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("editDescription", { number: lockedRule.value, name: policyName })
              : t("addDescription", { name: policyName })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
        <FormErrorLine message={groupsError} />

        <fieldset disabled={saving} className="min-w-0">
        <Tabs defaultValue="basic" className="w-full">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="basic">{t("tabs.basic")}</TabsTrigger>
            <TabsTrigger value="match">{t("tabs.match")}</TabsTrigger>
            <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
            <TabsTrigger value="set">{t("tabs.set")}</TabsTrigger>
          </TabsList>

          {/* Basic */}
          <TabsContent value="basic" className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="rr-rule-number"
                label={t("basic.ruleNumber")}
                value={lockedRule.value}
                onChange={(value) => set("rule_number", value)}
                range={ranges.rule}
                disabled={lockedRule.disabled}
              />
              <div className="space-y-2">
                <Label htmlFor="rr-description">{tc("description")}</Label>
                <Input
                  id="rr-description"
                  value={form.description}
                  maxLength={caps.description_max_length}
                  onChange={(e) => set("description", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rr-action">{t("basic.action")}</Label>
                <NamedListSelect
                  id="rr-action"
                  value={form.action}
                  names={values.rule_actions}
                  onValueChange={(v) => set("action", v)}
                  disabled={saving}
                />
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="rr-disable"
                  checked={form.disable}
                  onCheckedChange={(checked) => set("disable", checked === true)}
                  disabled={saving}
                />
                <Label htmlFor="rr-disable" className="text-sm font-normal cursor-pointer">
                  {t("basic.disable")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="rr-log"
                  checked={form.log}
                  onCheckedChange={(checked) => set("log", checked === true)}
                  disabled={saving}
                />
                <Label htmlFor="rr-log" className="text-sm font-normal cursor-pointer">
                  {t("basic.log")}
                </Label>
              </div>
            </div>
          </TabsContent>

          {/* Match: addresses, groups, ports, protocol */}
          <TabsContent value="match" className="space-y-6">
            <div className="grid grid-cols-2 gap-6">
              {sidePanel("source")}
              {sidePanel("destination")}
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {protocolField()}
                {tcpMssOn && textField("tcp_mss", t("protocol.tcpMss"), undefined, "tcp_mss")}
              </div>
              <div className="space-y-2">
                <p id="rr-tcp-flag-label" className="text-sm font-medium leading-none">{t("protocol.tcpFlags")}</p>
                <CheckboxGroup
                  labelledBy="rr-tcp-flag-label"
                  idPrefix="rr-tcp-flag"
                  options={values.tcp_flags}
                  selected={form.tcp_flags}
                  onChange={(next) => set("tcp_flags", next)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-2">
                <p id="rr-tcp-flag-not-label" className="text-sm font-medium leading-none">{t("protocol.tcpFlagsNot")}</p>
                <CheckboxGroup
                  labelledBy="rr-tcp-flag-not-label"
                  idPrefix="rr-tcp-flag-not"
                  options={values.tcp_flags}
                  selected={form.tcp_flags_not}
                  onChange={(next) => set("tcp_flags_not", next)}
                  disabled={saving}
                />
              </div>
            </div>

            {policyType === "route" ? (
              <div className="space-y-4">
                <h3 className="font-semibold text-sm">{t("icmp.title")}</h3>
                <div className="grid grid-cols-3 gap-4">
                  {numberField("icmp_type", t("icmp.type"), "icmp_type")}
                  {numberField("icmp_code", t("icmp.code"), "icmp_code")}
                  <div className="space-y-2">
                    <Label htmlFor="rr-icmp-type-name">{t("icmp.typeName")}</Label>
                    <NamedListSelect
                      id="rr-icmp-type-name"
                      value={form.icmp_type_name}
                      names={values.icmp_type_names}
                      onValueChange={(v) => set("icmp_type_name", v)}
                      disabled={saving}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <h3 className="font-semibold text-sm">{t("icmp.v6Title")}</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    {icmpv6ByNumber ? (
                      numberField("icmpv6_type", t("icmp.v6Type"), "icmpv6_type")
                    ) : (
                      <div className="space-y-2">
                        <Label htmlFor="rr-icmpv6-type">{t("icmp.v6Type")}</Label>
                        <NamedListSelect
                          id="rr-icmpv6-type"
                          value={form.icmpv6_type}
                          names={values.icmpv6_types}
                          onValueChange={(v) => set("icmpv6_type", v)}
                          disabled={saving}
                        />
                      </div>
                    )}
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="rr-icmpv6-by-number"
                        checked={icmpv6ByNumber}
                        onCheckedChange={(checked) => {
                          setIcmpv6ByNumber(checked === true);
                          set("icmpv6_type", "");
                        }}
                        disabled={saving}
                      />
                      <Label htmlFor="rr-icmpv6-by-number" className="text-sm font-normal cursor-pointer">
                        {t("icmp.v6ByNumber")}
                      </Label>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Advanced: ttl, packet, state, marks, time, limits */}
          <TabsContent value="advanced" className="space-y-6">
            {policyType === "route"
              ? compareFields("ttl", t("compare.ttlTitle"))
              : compareFields("hop_limit", t("compare.hopLimitTitle"))}

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">{t("packet.title")}</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="rr-packet-type">{t("packet.type")}</Label>
                  <NamedListSelect
                    id="rr-packet-type"
                    value={form.packet_type}
                    names={values.packet_types}
                    onValueChange={(v) => set("packet_type", v)}
                    disabled={saving}
                  />
                </div>
                <div className="space-y-2">
                  <p id="rr-fragment-label" className="text-sm font-medium leading-none">{t("packet.fragment")}</p>
                  <CheckboxGroup
                    labelledBy="rr-fragment-label"
                    idPrefix="rr-fragment"
                    options={values.fragments}
                    selected={form.fragment}
                    onChange={(next) => set("fragment", next)}
                    disabled={saving}
                  />
                </div>
                {listField("packet_length", t("packet.length"), "packet_length")}
                {listField("packet_length_exclude", t("packet.lengthExclude"), "packet_length")}
                {listField("dscp", t("packet.dscp"), "dscp")}
                {listField("dscp_exclude", t("packet.dscpExclude"), "dscp")}
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">{t("state.title")}</h3>
              <div className="space-y-2">
                <p id="rr-state-label" className="text-sm font-medium leading-none">{t("state.connectionState")}</p>
                <CheckboxGroup
                  labelledBy="rr-state-label"
                  idPrefix="rr-state"
                  options={values.states}
                  selected={form.state}
                  onChange={(next) => set("state", next)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-2">
                <p id="rr-ipsec-label" className="text-sm font-medium leading-none">{t("state.ipsec")}</p>
                <CheckboxGroup
                  labelledBy="rr-ipsec-label"
                  idPrefix="rr-ipsec"
                  options={caps.features.ipsec_matching.values}
                  selected={form.ipsec}
                  onChange={(next) => set("ipsec", next)}
                  disabled={saving}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                {textField("mark", t("state.mark"), undefined, "mark")}
                {listField("connection_mark", t("state.connectionMark"), "connection_mark")}
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">{t("time.title")}</h3>
              <div className="grid grid-cols-2 gap-4">
                {textField("time_monthdays", t("time.monthDays"), t("examplePlaceholder", { example: "1,15" }))}
                <div />
                {textField("time_startdate", t("time.startDate"), t("examplePlaceholder", { example: "2026-01-31" }))}
                {textField("time_stopdate", t("time.stopDate"), t("examplePlaceholder", { example: "2026-12-31" }))}
                {textField("time_starttime", t("time.startTime"), t("examplePlaceholder", { example: "08:00:00" }))}
                {textField("time_stoptime", t("time.stopTime"), t("examplePlaceholder", { example: "18:00:00" }))}
              </div>
              <div className="space-y-2">
                <p id="rr-weekday-label" className="text-sm font-medium leading-none">{t("time.weekdays")}</p>
                <CheckboxGroup
                  labelledBy="rr-weekday-label"
                  idPrefix="rr-weekday"
                  options={values.weekdays}
                  selected={form.time_weekdays}
                  onChange={(next) => set("time_weekdays", next)}
                  disabled={saving}
                  labels={weekdayLabels}
                />
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="rr-time-utc"
                  checked={form.time_utc}
                  onCheckedChange={(checked) => set("time_utc", checked === true)}
                  disabled={saving}
                />
                <Label htmlFor="rr-time-utc" className="text-sm font-normal cursor-pointer">
                  {t("time.utc")}
                </Label>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">{t("limit.title")}</h3>
              <div className="grid grid-cols-2 gap-4">
                {numberField("limit_burst", t("limit.burst"), "limit_burst")}
                {rateUnits.length > 0 && (
                  <div className="space-y-2">
                    <Label htmlFor="rr-limit-rate">{t("limit.rate")}</Label>
                    <div className="flex gap-2">
                      <Input
                        id="rr-limit-rate"
                        value={rate.count}
                        inputMode="numeric"
                        placeholder={rangeHint("limit_rate")}
                        onChange={(e) => set("limit_rate", joinLimitRate(e.target.value, rate.unit || rateUnits[0]))}
                        className="font-mono"
                      />
                      <div className="w-40">
                        <Select
                          value={rate.unit || rateUnits[0]}
                          onValueChange={(unit) => set("limit_rate", joinLimitRate(rate.count, unit))}
                          disabled={saving || !rate.count}
                        >
                          <SelectTrigger id="rr-limit-rate-unit" aria-label={t("limit.unit")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {rateUnits.map((unit) => (
                              <SelectItem key={unit} value={unit}>
                                {unit}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {loadedRate14 && (
                <div className="space-y-2">
                  <p className="text-sm font-mono">{t("limit.rateReadOnly", { rate: loadedRate14 })}</p>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="rr-rate-remove"
                      checked={!form.limit_rate}
                      onCheckedChange={(checked) => set("limit_rate", checked === true ? "" : loadedRate14)}
                      disabled={saving}
                    />
                    <Label htmlFor="rr-rate-remove" className="text-sm font-normal cursor-pointer">
                      {t("limit.removeRate")}
                    </Label>
                  </div>
                </div>
              )}
              {loadedRecent && (
                <div className="space-y-2">
                  <p className="text-sm font-mono">
                    {t("limit.recent", {
                      count: loadedRecent.recent_count ?? "—",
                      time: loadedRecent.recent_time ?? "—",
                    })}
                  </p>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="rr-recent-remove"
                      checked={recentRemoved}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          recent_count: checked === true ? "" : (loadedRecent.recent_count ?? ""),
                          recent_time: checked === true ? "" : (loadedRecent.recent_time ?? ""),
                        }))
                      }
                      disabled={saving}
                    />
                    <Label htmlFor="rr-recent-remove" className="text-sm font-normal cursor-pointer">
                      {t("limit.removeRecent")}
                    </Label>
                  </div>
                </div>
              )}
            </div>
          </TabsContent>

          {/* Set actions */}
          <TabsContent value="set" className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              {numberField("set_connection_mark", t("state.connectionMark"), "set_connection_mark")}
              {numberField("set_mark", t("state.mark"), "set_mark")}
              {numberField("set_dscp", t("packet.dscp"), "set_dscp")}
              {numberField("set_tcp_mss", t("protocol.tcpMss"), "set_tcp_mss")}
            </div>

            <div className="space-y-2">
              <p id="rr-set-table-label" className="text-sm font-medium leading-none">
                {t("actions.routingTable")}
              </p>
              <RadioGroup
                aria-labelledby="rr-set-table-label"
                value={tableMode}
                onValueChange={(v) => {
                  const mode = v as TableMode;
                  setTableMode(mode);
                  set("set_table", mode === "main" ? "main" : "");
                }}
                disabled={saving}
              >
                {(["none", "main", "custom"] as const).map((mode) => (
                  <div key={mode} className="flex items-center space-x-2">
                    <RadioGroupItem value={mode} id={`rr-table-${mode}`} />
                    <Label htmlFor={`rr-table-${mode}`} className="font-normal cursor-pointer">
                      {mode === "none" ? tc("none") : t(`actions.${mode}Table`)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              {tableMode === "custom" && (
                <Input
                  id="rr-set-table"
                  aria-label={t("actions.customTable")}
                  value={form.set_table}
                  inputMode="numeric"
                  placeholder={rangeHint("set_table")}
                  onChange={(e) => set("set_table", e.target.value)}
                  className="font-mono"
                />
              )}
            </div>

            {vrfOn && (
              <div className="space-y-2">
                <Label htmlFor="rr-set-vrf">{tc("vrf")}</Label>
                <VrfSelect
                  id="rr-set-vrf"
                  value={form.set_vrf}
                  onValueChange={(v) => set("set_vrf", v)}
                  extraOptions={[{ label: tc("default"), value: "default" }]}
                  disabled={saving}
                />
              </div>
            )}
          </TabsContent>
        </Tabs>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? tc("saving") : isEdit ? tc("saveChanges") : tp("page.addRule")}
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
