"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { natGroupNames } from "@/components/network/nat-groups";
import { SelectField } from "@/components/network/ValueFieldControls";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Separator } from "@/components/ui/separator";
import { usePickLists } from "@/hooks/usePickLists";
import { lbService, type LBCapabilities, type WANConfig, type WANRule } from "@/lib/api/load-balancing";
import {
  emptyOutboundDraft, WAN_ADDRESS_MATCHES, WAN_PORT_MATCHES, WAN_SIDES, wanRuleDraft, wanRuleIssue, wanTakesPorts,
  type WanAddressMatch, type WanOutboundDraft, type WanPortMatch, type WanRuleDraft, type WanSide, type WanSideDraft,
} from "@/lib/api/load-balancing-wan-ops";
import { inverted, plain, withInvert } from "@/lib/api/nat-save-ops";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { LoadBalancingDialog, useLoadBalancingSave, type LoadBalancingDialogProps } from "./LoadBalancingDialog";
import { FlagField, FoldedSection, replaceAt, RowList } from "./LoadBalancingFields";
import { InvertField, useWanIssueText } from "./WANFields";

const PICKS = ["firewallGroups"] as const;

/** The CLI value for every inbound interface. */
const ANY_INTERFACE = "any";

interface Props extends LoadBalancingDialogProps {
  /** Null adds one. */
  rule: WANRule | null;
  wan: WANConfig;
  capabilities: LBCapabilities;
}

export function WANRuleModal({ rule, wan, capabilities, ...dialog }: Props) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const isEdit = rule !== null;
  const { defaults, features, ranges, values } = capabilities;
  const groupsSupported = features.wan_rule_groups.supported;
  const [form, setForm] = useState<WanRuleDraft>(() => wanRuleDraft(rule, wan.rules, capabilities));
  const [protocolByNumber, setProtocolByNumber] = useState(() => /^\d+$/.test(form.protocol));
  const [matchOpen, setMatchOpen] = useState(false);
  const { loading, error, save, close } = useLoadBalancingSave(dialog, useWanIssueText());
  const { lists, error: picksError } = usePickLists(PICKS, groupsSupported);

  const set = <K extends keyof WanRuleDraft>(key: K, value: WanRuleDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setOutbound = (index: number, change: Partial<WanOutboundDraft>) =>
    setForm((prev) => ({ ...prev, interfaces: replaceAt(prev.interfaces, index, change) }));

  // An outbound interface takes effect only with a health check; one another row has is not offered.
  const outboundOptions = (index: number) =>
    wan.interface_health
      .filter((item) => !form.interfaces.some((row, i) => i !== index && row.interface === item.interface))
      .map((item) => ({ name: item.interface, type: "", description: null }));

  const handleSave = () => {
    const issue = wanRuleIssue(rule, form, wan, capabilities);
    // The value at fault may be in the folded part.
    if (issue) setMatchOpen(true);
    void save(issue, () => lbService.saveWANRule(rule, form, capabilities));
  };

  return (
    <LoadBalancingDialog
      title={isEdit ? t("ruleModal.editTitle") : t("ruleModal.addTitle")}
      description={t("ruleModal.description")}
      saveLabel={isEdit ? tc("saveChanges") : t("ruleModal.create")}
      loading={loading}
      error={error}
      loadError={picksError}
      close={close}
      onSave={handleSave}
    >
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id="wan-rule-id"
          label={t("ruleModal.ruleId")}
          required
          value={form.rule_id}
          onChange={(id) => set("rule_id", id)}
          range={ranges.wan_rule_id}
          disabled={isEdit || loading}
        />
        <div className="space-y-2">
          <Label htmlFor="wan-rule-description">{tc("description")}</Label>
          <Input
            id="wan-rule-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder={tc("optionalDescription")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="wan-rule-inbound">{t("ruleModal.inboundInterface")} <span className="text-destructive">*</span></Label>
          <InterfaceSelect
            id="wan-rule-inbound"
            value={form.inbound_interface}
            onValueChange={(name) => set("inbound_interface", name)}
            extraOptions={[{ value: ANY_INTERFACE, label: tc("shown.any") }]}
            disabled={loading}
          />
        </div>
        <div className="space-y-2">
          {protocolByNumber ? (
            <NumberField
              id="wan-rule-protocol"
              label={t("ruleModal.protocol")}
              value={form.protocol}
              onChange={(protocol) => set("protocol", protocol)}
              range={ranges.wan_protocol}
            />
          ) : (
            <>
              <SelectField
                id="wan-rule-protocol"
                label={t("ruleModal.protocol")}
                value={plain(form.protocol)}
                names={values.wan_protocols}
                onChange={(name) => set("protocol", name && withInvert(name, inverted(form.protocol)))}
                noneLabel={tc("default")}
                disabled={loading}
              />
              <InvertField
                id="wan-rule-protocol-invert"
                field={t("ruleModal.protocol")}
                value={form.protocol}
                onChange={(protocol) => set("protocol", protocol)}
                disabled={loading}
              />
            </>
          )}
          <FlagField
            id="wan-rule-protocol-by-number"
            label={t("ruleModal.protocolByNumber")}
            checked={protocolByNumber}
            onChange={(on) => {
              setProtocolByNumber(on);
              set("protocol", "");
            }}
            disabled={loading}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-4">
        <FlagField
          id="wan-rule-exclude"
          label={t("ruleModal.exclude")}
          checked={form.exclude}
          onChange={(on) => set("exclude", on)}
          disabled={loading}
        />
        {!form.exclude && (
          <FlagField
            id="wan-rule-failover"
            label={t("ruleModal.failoverMode")}
            checked={form.failover}
            onChange={(on) => set("failover", on)}
            disabled={loading}
          />
        )}
        <FlagField
          id="wan-rule-per-packet"
          label={t("ruleModal.perPacketBalancing")}
          checked={form.per_packet_balancing}
          onChange={(on) => set("per_packet_balancing", on)}
          disabled={loading}
        />
      </div>

      <Separator />

      <RowList
        id="wan-rule-outbound"
        title={t("outboundInterfaces")}
        addLabel={tc("add")}
        count={form.interfaces.length}
        removeLabel={(index) => tc("removeValue", { value: form.interfaces[index].interface || t("ruleModal.outboundN", { n: index + 1 }) })}
        onAdd={() => set("interfaces", [...form.interfaces, emptyOutboundDraft()])}
        onRemove={(index) => set("interfaces", form.interfaces.filter((_, i) => i !== index))}
        disabled={loading}
        renderRow={(index) => (
          <>
            <div className="space-y-2">
              <Label htmlFor={`wan-rule-outbound-${index}`}>{t("interface")}</Label>
              <InterfaceSelect
                id={`wan-rule-outbound-${index}`}
                value={form.interfaces[index].interface}
                onValueChange={(name) => setOutbound(index, { interface: name })}
                interfaces={outboundOptions(index)}
                disabled={loading}
              />
            </div>
            <NumberField
              id={`wan-rule-weight-${index}`}
              label={t("ruleModal.weight")}
              value={form.interfaces[index].weight}
              onChange={(weight) => setOutbound(index, { weight })}
              range={ranges.wan_weight}
              placeholder={tc("defaultPlaceholder", { value: defaults.wan_weight })}
            />
          </>
        )}
      />

      {!form.exclude && (
        <>
          <Separator />
          <div className="space-y-3" role="group" aria-labelledby="wan-rule-limit">
            <p id="wan-rule-limit" className="text-sm font-semibold">{t("ruleModal.rateLimit")}</p>
            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="wan-rule-burst"
                label={t("ruleModal.burst")}
                value={form.burst}
                onChange={(burst) => set("burst", burst)}
                range={ranges.wan_burst}
                placeholder={tc("defaultPlaceholder", { value: defaults.wan_burst })}
              />
              <SelectField
                id="wan-rule-period"
                label={t("ruleModal.period")}
                value={form.period}
                names={values.wan_limit_periods}
                onChange={(period) => set("period", period)}
                noneLabel={tc("default")}
                disabled={loading}
              />
              <NumberField
                id="wan-rule-rate"
                label={t("ruleModal.rate")}
                value={form.rate}
                onChange={(rate) => set("rate", rate)}
                range={ranges.wan_rate}
                placeholder={tc("defaultPlaceholder", { value: defaults.wan_rate })}
              />
              <SelectField
                id="wan-rule-threshold"
                label={t("ruleModal.threshold")}
                value={form.threshold}
                names={values.wan_limit_thresholds}
                onChange={(threshold) => set("threshold", threshold)}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
          </div>
        </>
      )}

      <Separator />

      <FoldedSection title={t("ruleModal.matchCriteria")} open={matchOpen} onOpenChange={setMatchOpen}>
        {WAN_SIDES.map((side) => (
          <SideFields
            key={side}
            side={side}
            value={form[side]}
            onChange={(change) => setForm((prev) => ({ ...prev, [side]: { ...prev[side], ...change } }))}
            groups={lists.firewallGroups}
            groupsSupported={groupsSupported}
            ports={wanTakesPorts(form.protocol, capabilities)}
            disabled={loading}
          />
        ))}
      </FoldedSection>
    </LoadBalancingDialog>
  );
}

/** The source or destination a rule matches: an address or a group, and a port or a port group. */
function SideFields({ side, value, onChange, groups, groupsSupported, ports, disabled }: {
  side: WanSide;
  value: WanSideDraft;
  onChange: (change: Partial<WanSideDraft>) => void;
  groups: GroupsConfigResponse | null;
  groupsSupported: boolean;
  /** The rule's protocol takes ports. */
  ports: boolean;
  disabled: boolean;
}) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const id = `wan-rule-${side}`;
  const labels: Record<WanAddressMatch | WanPortMatch, string> = {
    address: t("ruleModal.addressNetwork"),
    address_group: t("ruleModal.addressGroup"),
    network_group: t("ruleModal.networkGroup"),
    domain_group: t("ruleModal.domainGroup"),
    port: tc("port"),
    port_group: t("ruleModal.portGroup"),
  };

  /** The value of a match: text for an address or ports, a pick for a group. */
  const matchField = (match: WanAddressMatch | WanPortMatch, placeholder: string) => {
    const invert = (
      <InvertField
        id={`${id}-${match}-invert`}
        field={labels[match]}
        value={value[match]}
        onChange={(next) => onChange({ [match]: next })}
        disabled={disabled}
      />
    );
    if (match === "address" || match === "port") {
      return (
        <div className="space-y-2">
          <Label htmlFor={`${id}-${match}`}>{labels[match]}</Label>
          <Input
            id={`${id}-${match}`}
            value={plain(value[match])}
            onChange={(e) => onChange({ [match]: withInvert(e.target.value, inverted(value[match]) || inverted(e.target.value)) })}
            placeholder={placeholder}
            className="font-mono"
          />
          {invert}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <SelectField
          id={`${id}-${match}`}
          label={labels[match]}
          value={plain(value[match])}
          names={natGroupNames(groups, match.replace("_", "-"))}
          onChange={(name) => onChange({ [match]: name && withInvert(name, inverted(value[match])) })}
          noneLabel={tc("notSet")}
          disabled={disabled}
        />
        {invert}
      </div>
    );
  };

  /** Which match the side uses; the text one is the first item. */
  const matchPick = <M extends WanAddressMatch | WanPortMatch>(
    key: "address" | "port", label: string, matches: readonly M[], picked: M, pick: (match: M) => void,
  ) => (
    <SelectField
      id={`${id}-${key}-match`}
      label={label}
      value={picked === matches[0] ? "" : picked}
      names={matches.slice(1)}
      labels={labels}
      onChange={(match) => pick(matches.find((item) => item === match) ?? matches[0])}
      noneLabel={labels[matches[0]]}
      disabled={disabled}
    />
  );

  return (
    <div className="space-y-3" role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t(`ruleModal.${side}`)}</p>
      <div className="grid grid-cols-2 gap-4">
        {groupsSupported && matchPick(
          "address", t("ruleModal.matchAddressBy"), WAN_ADDRESS_MATCHES, value.address_match, (address_match) => onChange({ address_match }),
        )}
        {matchField(value.address_match, side === "source" ? "192.168.1.0/24" : "0.0.0.0/0")}
        {ports && groupsSupported && matchPick(
          "port", t("ruleModal.matchPortBy"), WAN_PORT_MATCHES, value.port_match, (port_match) => onChange({ port_match }),
        )}
        {ports && matchField(value.port_match, side === "source" ? "1024-65535" : "80,443")}
      </div>
    </div>
  );
}
