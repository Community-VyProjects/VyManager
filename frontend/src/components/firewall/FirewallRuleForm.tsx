"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CountryMultiSelect } from "@/components/firewall/CountryMultiSelect";
import type { FirewallCapabilitiesResponse, RuleNodes } from "@/lib/api/firewall-family";
import { groupNames, hasNode, nodeValue, withNode, type RuleProblem } from "@/lib/api/firewall-rule-save-ops";
import type { FirewallGroup } from "@/lib/api/types/firewall-groups";
import { cn } from "@/lib/utils";
import { isDescriptionProblem } from "@/lib/validators/description";
import { splitNegation } from "@/lib/validators/firewall-values";
import {
  controlOf,
  RULE_TABS,
  shownNodes,
  splitDuration,
  takesNegation,
  withNegation,
  type RuleTab,
} from "./firewall-rule-form";

/** Leaves labelled with a shared string. */
const COMMON_LABELS: Record<string, "description" | "port"> = {
  description: "description",
  "source port": "port",
  "destination port": "port",
};

type NodeLabel = Parameters<ReturnType<typeof useTranslations<"firewallRuleModal.nodes">>>[0];

/** Message key of a leaf: the CLI words, `source`/`destination` aside, since the tab names the side. */
function labelKey(node: string): NodeLabel {
  return node.replace(/^(source|destination) /, "side ").replace(/ /g, "_") as NodeLabel;
}

/** Label of each leaf, and the text of a refused draft. */
export function useRuleMessages() {
  const t = useTranslations("firewallRuleModal");
  const tn = useTranslations("firewallRuleModal.nodes");
  const td = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const label = (node: string) => (node in COMMON_LABELS ? tc(COMMON_LABELS[node]) : tn(labelKey(node)));
  const problemText = ({ problem, params, node }: RuleProblem) =>
    isDescriptionProblem(problem)
      ? td(`description.${problem}`, params)
      : t(`problems.${problem}`, { ...params, field: label(node) });
  return { label, problemText };
}

/** Names a rule can pick, read by the caller. */
export interface RuleFormLists {
  groups: FirewallGroup[];
  chains: string[];
  flowtables: string[];
  vrfs: string[];
}

interface FirewallRuleFormProps {
  draft: RuleNodes;
  onDraftChange: (draft: RuleNodes) => void;
  /** Text typed in a chip box but not added yet, by leaf. */
  pending: Record<string, string>;
  onPendingChange: (pending: Record<string, string>) => void;
  tab: RuleTab;
  onTabChange: (tab: RuleTab) => void;
  /** The chain's `rule_nodes` and `actions`. */
  offered: readonly string[];
  actions: string[];
  capabilities: FirewallCapabilitiesResponse;
  lists: RuleFormLists;
  /** Chain the rule is in: a rule does not jump to it. */
  chain: string;
  /** Number of a new rule as typed; null for a stored rule, which keeps its number. */
  numberText: string | null;
  onNumberTextChange: (text: string) => void;
  disabled: boolean;
  /** One column, for the side panel. */
  narrow?: boolean;
}

export function FirewallRuleForm({
  draft,
  onDraftChange,
  pending,
  onPendingChange,
  tab,
  onTabChange,
  offered,
  actions,
  capabilities,
  lists,
  chain,
  numberText,
  onNumberTextChange,
  disabled,
  narrow = false,
}: FirewallRuleFormProps) {
  const t = useTranslations("firewallRuleModal");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { label } = useRuleMessages();
  // Invert ticked, or a unit picked, before the leaf has a value to carry it.
  const [invertNext, setInvertNext] = useState<Record<string, boolean>>({});
  const [nextUnit, setNextUnit] = useState<Record<string, string>>({});

  const set = (node: string, values: string[] | null) => onDraftChange(withNode(draft, node, values));
  const setText = (node: string, value: string) => set(node, value === "" ? null : [value]);
  const id = (node: string) => `rule-${node.replace(/ /g, "-")}`;

  const isNegated = (node: string) =>
    hasNode(draft, node) ? splitNegation(nodeValue(draft, node)).negated : (invertNext[node] ?? false);
  const plainValue = (node: string) =>
    takesNegation(node) ? splitNegation(nodeValue(draft, node)).value : nodeValue(draft, node);
  const setPlain = (node: string, value: string) =>
    setText(node, value !== "" && takesNegation(node) ? withNegation(value, isNegated(node)) : value);

  const names = (node: string): string[] => {
    if (node === "action") return actions;
    if (node === "protocol") return capabilities.protocols;
    if (node === "jump-target") return lists.chains.filter((name) => name !== chain);
    if (node === "offload-target") return lists.flowtables;
    if (/-interface group$/.test(node)) return groupNames(lists.groups, "interface-group", capabilities.family);
    if (/^add-address-to-group /.test(node)) {
      return groupNames(lists.groups, "dynamic-address-group", capabilities.family);
    }
    const group = node.match(/ group ([\w-]+-group)$/)?.[1];
    return group ? groupNames(lists.groups, group, capabilities.family) : (capabilities.values[node] ?? []);
  };

  const invertBox = (node: string) =>
    takesNegation(node) && (
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id(node)}-invert`}
          aria-label={t("form.invertField", { field: label(node) })}
          checked={isNegated(node)}
          disabled={disabled}
          onCheckedChange={(checked) => {
            setInvertNext({ ...invertNext, [node]: checked === true });
            const value = plainValue(node);
            if (value) setText(node, withNegation(value, checked === true));
          }}
        />
        <Label htmlFor={`${id(node)}-invert`} className="text-xs font-normal text-muted-foreground">
          {t("form.invert")}
        </Label>
      </div>
    );

  const field = (node: string, control: ReactNode, wide = false) => (
    <div key={node} className={cn("space-y-2", wide && !narrow && "col-span-2")}>
      <Label htmlFor={id(node)}>{label(node)}</Label>
      {control}
      {invertBox(node)}
    </div>
  );

  const checkGroup = (node: string, items: ReactNode) => (
    <div key={node} role="group" aria-labelledby={`${id(node)}-label`} className={cn("space-y-2", !narrow && "col-span-2")}>
      <p id={`${id(node)}-label`} className="text-sm font-medium leading-none">
        {label(node)}
      </p>
      <div className="flex flex-wrap gap-4">{items}</div>
    </div>
  );

  const checkItem = (node: string, value: string, checked: boolean, onChange: (checked: boolean) => void, text = value) => (
    <div key={value} className="flex items-center gap-2">
      <Checkbox
        id={`${id(node)}-${value.replace(/ /g, "-")}`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <Label htmlFor={`${id(node)}-${value.replace(/ /g, "-")}`} className="font-mono font-normal">
        {text}
      </Label>
    </div>
  );

  const setMany = (node: string, values: string[]) => set(node, values.length > 0 ? values : null);

  /** A number and its unit, stored as one value. */
  const amountField = (node: string, amount: string, stored: string | undefined, units: string[], separator: string) => {
    const unit = stored || (nextUnit[node] ?? units[0]);
    return field(
      node,
      <div className="flex gap-2">
        <Input
          id={id(node)}
          inputMode="numeric"
          value={amount}
          onChange={(e) => {
            // Any other character would read back as part of the unit.
            const digits = e.target.value.replace(/\D/g, "");
            setText(node, digits && `${digits}${separator}${unit}`);
          }}
          disabled={disabled}
          className="flex-1 font-mono"
        />
        <Select
          value={unit}
          onValueChange={(next) => {
            setNextUnit({ ...nextUnit, [node]: next });
            if (amount) setText(node, `${amount}${separator}${next}`);
          }}
          disabled={disabled}
        >
          <SelectTrigger className="w-[120px]" aria-label={t("form.unitOf", { field: label(node) })}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...units, ...(units.includes(unit) ? [] : [unit])].map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>,
    );
  };

  const control = (node: string): ReactNode => {
    const values = draft[node] ?? [];
    switch (controlOf(node, capabilities)) {
      case "flag":
        return (
          <div key={node} className="flex items-center gap-2">
            <Checkbox
              id={id(node)}
              checked={hasNode(draft, node)}
              disabled={disabled}
              onCheckedChange={(checked) => set(node, checked === true ? [] : null)}
            />
            <Label htmlFor={id(node)} className="font-normal">
              {label(node)}
            </Label>
          </div>
        );
      case "pick":
        return field(
          node,
          <NamedListSelect
            id={id(node)}
            value={plainValue(node)}
            names={names(node)}
            onValueChange={(value) => setPlain(node, value)}
            disabled={disabled}
          />,
        );
      case "interface":
        return field(
          node,
          <InterfaceSelect
            id={id(node)}
            value={plainValue(node)}
            onValueChange={(value) => setPlain(node, value)}
            extraOptions={lists.vrfs.map((vrf) => ({ label: vrf, value: vrf }))}
            noneOption={{ label: tc("none"), value: "" }}
            placeholder={tc("none")}
            disabled={disabled}
          />,
        );
      case "checks": {
        const listed = node === "state" ? capabilities.states : (capabilities.values[node] ?? []);
        return checkGroup(
          node,
          [...listed, ...values.filter((value) => !listed.includes(value))].map((value) =>
            checkItem(node, value, values.includes(value), (checked) =>
              setMany(node, checked ? [...values, value] : values.filter((item) => item !== value)),
            ),
          ),
        );
      }
      case "tcpFlags":
        return checkGroup(
          node,
          capabilities.tcp_flags.flatMap((flag) =>
            [flag, `not ${flag}`].map((value) =>
              checkItem(node, value, values.includes(value), (checked) => {
                // The device refuses a flag that is both set and not set.
                const others = values.filter((item) => item !== flag && item !== `not ${flag}`);
                setMany(node, checked ? [...others, value] : others);
              }),
            ),
          ),
        );
      case "weekdays": {
        const text = nodeValue(draft, node);
        const days = text.split(",").filter(Boolean);
        const listed = [...capabilities.weekdays, ...days.filter((day) => !capabilities.weekdays.includes(day))];
        return checkGroup(
          node,
          listed.map((day) =>
            checkItem(node, day, days.includes(day), (checked) => {
              const next = listed.filter((item) => (item === day ? checked : days.includes(item)));
              setText(node, next.join(","));
            }, dayName(day, capabilities.weekdays, locale)),
          ),
        );
      }
      case "rate": {
        const [amount, unit] = nodeValue(draft, node).split("/");
        return amountField(node, amount, unit, capabilities.limit_rate_units, "/");
      }
      case "duration": {
        const { amount, unit } = splitDuration(nodeValue(draft, node));
        return amountField(node, amount, unit, Object.keys(capabilities.timeout_ranges), "");
      }
      case "countries":
        return (
          <CountryMultiSelect
            key={node}
            id={id(node)}
            label={label(node)}
            value={values}
            onChange={(codes) => setMany(node, codes.map((code) => code.toLowerCase()))}
            disabled={disabled}
          />
        );
      case "chips":
        return (
          <MultiValueInput
            key={node}
            id={id(node)}
            label={label(node)}
            values={values}
            onChange={(next) => setMany(node, next)}
            draft={pending[node] ?? ""}
            onDraftChange={(text) => onPendingChange({ ...pending, [node]: text })}
            placeholder={tc("rangePlaceholder", capabilities.ranges[node])}
            addLabel={tc("addValue", { label: label(node) })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={disabled}
          />
        );
      case "number":
        if (!takesNegation(node) && !capabilities.span_nodes.includes(node)) {
          return (
            <NumberField
              key={node}
              id={id(node)}
              label={label(node)}
              value={nodeValue(draft, node)}
              onChange={(value) => setText(node, value)}
              range={capabilities.ranges[node]}
              disabled={disabled}
              mono
            />
          );
        }
      // A leaf that takes `a-b` or `!` is text with the bounds as its placeholder.
      case "text":
        return field(
          node,
          <Input
            id={id(node)}
            value={plainValue(node)}
            onChange={(e) => setPlain(node, e.target.value)}
            placeholder={
              node in capabilities.ranges ? tc("rangePlaceholder", capabilities.ranges[node]) : EXAMPLES[capabilities.family][exampleKey(node)]
            }
            disabled={disabled}
            className={node === "description" ? undefined : "font-mono"}
          />,
          node === "description",
        );
    }
  };

  const tabs = RULE_TABS.filter((entry) => shownNodes(entry, draft, offered).length > 0);
  return (
    <Tabs value={tab} onValueChange={(value) => onTabChange(value as RuleTab)}>
      <TabsList className="h-auto w-full flex-wrap">
        {tabs.map((entry) => (
          <TabsTrigger key={entry} value={entry} className="flex-1">
            {t(`tabs.${entry}`)}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((entry) => (
        <TabsContent key={entry} value={entry} className={cn("mt-4 grid items-start gap-4", !narrow && "grid-cols-2")}>
          {entry === "basic" && numberText !== null && (
            <NumberField
              id="rule-number"
              label={t("form.ruleNumber")}
              value={numberText}
              onChange={onNumberTextChange}
              range={capabilities.rule_number}
              disabled={disabled}
              mono
            />
          )}
          {shownNodes(entry, draft, offered).map(control)}
        </TabsContent>
      ))}
    </Tabs>
  );
}

const exampleKey = (node: string) => node.replace(/^(source|destination) /, "").replace(/^.*(date|time)$/, "$1");

/** Placeholders in the CLI's own notation. */
const EXAMPLES: Record<FirewallCapabilitiesResponse["family"], Record<string, string | undefined>> = {
  ipv4: {
    address: "192.168.1.0/24",
    "address-mask": "0.0.0.255",
    "mac-address": "00:11:22:33:44:55",
    "mac-address-mask": "ff:ff:ff:00:00:00",
    port: "80,443,1000-2000",
    date: "2026-01-31",
    time: "08:30",
  },
  ipv6: {
    address: "2001:db8::/32",
    "address-mask": "::ffff:ffff:ffff:ffff",
    "mac-address": "00:11:22:33:44:55",
    "mac-address-mask": "ff:ff:ff:00:00:00",
    port: "80,443,1000-2000",
    date: "2026-01-31",
    time: "08:30",
  },
};

/** Weekday in the UI language; a value the list lacks shows as stored. */
function dayName(day: string, weekdays: readonly string[], locale: string): string {
  const index = weekdays.indexOf(day);
  // 2024-01-01 was a Monday, the first day the device lists.
  return index < 0
    ? day
    : new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + index));
}
