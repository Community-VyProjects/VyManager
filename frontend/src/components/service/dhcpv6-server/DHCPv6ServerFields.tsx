"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import type { DHCPv6Range, DHCPv6ServerCapabilities, DHCPv6Subnet } from "@/lib/api/dhcpv6-server";
import type { DHCPv6Problem, SubnetDraft } from "@/lib/api/dhcpv6-server-save-ops";

/** The translated text of a save-check problem. */
export function useProblemText(): (problem: DHCPv6Problem) => string {
  const t = useTranslations("dhcpv6Server");
  return (problem) => {
    const message = t(`problems.${problem.key}`, {
      name: "",
      value: "",
      min: 0,
      max: 0,
      ...problem.values,
      label: problem.label ? t(`labels.${problem.label}`) : "",
    });
    return problem.where ? t("problems.located", { where: problem.where, message }) : message;
  };
}

/** A numeric leaf as text (`inputMode="numeric"`), its placeholder the served range. */
export function NumberField({
  id,
  label,
  value,
  onChange,
  range,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  range: DHCPv6Range | undefined;
  disabled?: boolean;
}) {
  const t = useTranslations("dhcpv6Server");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={range ? t("range", { min: range.min, max: range.max }) : undefined}
        disabled={disabled}
        className="font-mono"
      />
    </div>
  );
}

/** A text leaf with a tied label. */
export function TextField({
  id,
  label,
  value,
  onChange,
  disabled = false,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={maxLength}
        className="font-mono"
      />
    </div>
  );
}

/** The subnet an Add modal puts its entry in: a pick of the network's subnets; read-only on edit. */
export function SubnetPicker({
  id,
  value,
  subnets,
  onChange,
  locked,
}: {
  id: string;
  value: string;
  subnets: DHCPv6Subnet[];
  onChange: (subnet: string) => void;
  locked: boolean;
}) {
  const t = useTranslations("dhcpv6Server");
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("labels.subnet")}</Label>
      <NamedListSelect
        id={id}
        value={value}
        names={subnets.map((s) => s.subnet)}
        onValueChange={onChange}
        disabled={locked}
        noneLabel={t("selectSubnet")}
      />
    </div>
  );
}

/** A subnet's own leaves: the subnet modal and the Add-network modal's first subnet. */
export function SubnetBasicFields({
  idPrefix,
  draft,
  onChange,
  capabilities,
  cidrLocked,
}: {
  idPrefix: string;
  draft: SubnetDraft;
  onChange: (patch: Partial<SubnetDraft>) => void;
  capabilities: DHCPv6ServerCapabilities;
  cidrLocked: boolean;
}) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const { features, ranges } = capabilities;
  return (
    <div className="grid grid-cols-2 gap-4">
      <TextField
        id={`${idPrefix}-cidr`}
        label={t("labels.subnet")}
        value={draft.subnet}
        onChange={(subnet) => onChange({ subnet })}
        disabled={cidrLocked}
      />
      {features.subnet_id?.supported === true && (
        <NumberField
          id={`${idPrefix}-id`}
          label={t("labels.subnetId")}
          value={draft.subnetId}
          onChange={(subnetId) => onChange({ subnetId })}
          range={ranges.subnet_id}
        />
      )}
      {features.subnet_interface?.supported === true && (
        <div className="space-y-2 col-span-2">
          <Label htmlFor={`${idPrefix}-interface`}>{t("labels.interface")}</Label>
          <InterfaceSelect
            id={`${idPrefix}-interface`}
            value={draft.interface}
            onValueChange={(value) => onChange({ interface: value })}
            noneOption={{ label: tc("none"), value: "" }}
          />
        </div>
      )}
      <NumberField
        id={`${idPrefix}-lease-default`}
        label={t("labels.leaseDefault")}
        value={draft.leaseDefault}
        onChange={(leaseDefault) => onChange({ leaseDefault })}
        range={ranges.lease_time}
      />
      <NumberField
        id={`${idPrefix}-lease-minimum`}
        label={t("labels.leaseMinimum")}
        value={draft.leaseMinimum}
        onChange={(leaseMinimum) => onChange({ leaseMinimum })}
        range={ranges.lease_time}
      />
      <NumberField
        id={`${idPrefix}-lease-maximum`}
        label={t("labels.leaseMaximum")}
        value={draft.leaseMaximum}
        onChange={(leaseMaximum) => onChange({ leaseMaximum })}
        range={ranges.lease_time}
      />
    </div>
  );
}
