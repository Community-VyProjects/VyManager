"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTranslations } from "next-intl";
import type { AccessListCapabilitiesResponse, AccessListType } from "@/lib/api/access-list";
import {
  destinationChoices,
  sourceChoices,
  type AccessListRuleForm,
  type DestinationChoice,
  type EndpointChoice,
} from "@/lib/api/access-list-save-ops";
import { actionMessageKey } from "@/lib/rule-list";

const EXAMPLE = {
  sourceHost: "192.168.1.1",
  sourceNetwork: "192.168.1.0",
  sourceNetwork6: "2001:db8::/32",
  destinationHost: "10.0.0.1",
  destinationNetwork: "10.0.0.0",
  inverseMask: "0.0.0.255",
};

interface AccessListRuleFieldsProps {
  idPrefix: string;
  listType: AccessListType;
  /** An extended IPv4 list: the destination is required (no "none"). */
  extended: boolean;
  form: AccessListRuleForm;
  onChange: (form: AccessListRuleForm) => void;
  /** Locked on edit: the rule number is the rule's identity. */
  ruleNumberLocked: boolean;
  /** The save runs: the surrounding fieldset locks the inputs, the Radix controls need it said. */
  saving: boolean;
  capabilities: AccessListCapabilitiesResponse;
}

/**
 * Every leaf of an access-list rule, for create and edit alike: IPv4 offers
 * source and destination any/host/network (+ inverse-mask); IPv6 offers only
 * source any/network and exact-match with a network.
 */
export function AccessListRuleFields({
  idPrefix,
  listType,
  extended,
  form,
  onChange,
  ruleNumberLocked,
  saving,
  capabilities,
}: AccessListRuleFieldsProps) {
  const t = useTranslations("accessList");
  const tc = useTranslations("common");
  const set = <K extends keyof AccessListRuleForm>(key: K, value: AccessListRuleForm[K]) =>
    onChange({ ...form, [key]: value });
  const ipv4 = listType === "ipv4";
  const actionLabel = (action: string) => {
    const key = actionMessageKey(action);
    return key ? t(`form.${key}`) : action;
  };
  const choiceLabel: Record<DestinationChoice, string> = {
    none: tc("none"),
    any: t("row.any"),
    host: t("form.host"),
    network: t("form.network"),
  };
  const destinations = destinationChoices(extended);
  const destination = destinations.includes(form.destination) ? form.destination : "";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id={`${idPrefix}-rule-number`}
          label={t("form.ruleNumber")}
          value={form.rule_number}
          onChange={(value) => set("rule_number", value)}
          range={capabilities.ranges.rule}
          disabled={ruleNumberLocked}
          inputClassName={ruleNumberLocked ? "bg-muted" : undefined}
          required
        />

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-action`}>{t("form.action")} <span className="text-destructive">*</span></Label>
          <Select value={form.action} onValueChange={(v) => set("action", v)} disabled={saving}>
            <SelectTrigger id={`${idPrefix}-action`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {capabilities.values.rule_actions.map((action) => (
                <SelectItem key={action} value={action}>
                  {actionLabel(action)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-rule-description`}>{t("form.ruleDescription")}</Label>
        <Input
          id={`${idPrefix}-rule-description`}
          value={form.description}
          maxLength={capabilities.description_max_length}
          onChange={(e) => set("description", e.target.value)}
        />
      </div>

      <div className="space-y-3 border rounded-lg p-4">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-source`}>{t("form.source")} <span className="text-destructive">*</span></Label>
          <Select
            value={form.source}
            onValueChange={(v) => set("source", v as EndpointChoice)}
            disabled={saving}
          >
            <SelectTrigger id={`${idPrefix}-source`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sourceChoices(listType).map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {choiceLabel[choice]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {form.source === "host" && ipv4 && (
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-source-host`}>{t("form.hostAddress")} <span className="text-destructive">*</span></Label>
            <Input
              id={`${idPrefix}-source-host`}
              value={form.source_host}
              onChange={(e) => set("source_host", e.target.value)}
              placeholder={t("form.example", { value: EXAMPLE.sourceHost })}
            />
          </div>
        )}

        {form.source === "network" && ipv4 && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-source-network`}>{t("form.networkAddress")} <span className="text-destructive">*</span></Label>
              <Input
                id={`${idPrefix}-source-network`}
                value={form.source_network}
                onChange={(e) => set("source_network", e.target.value)}
                placeholder={t("form.example", { value: EXAMPLE.sourceNetwork })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-source-mask`}>{t("form.inverseMask")} <span className="text-destructive">*</span></Label>
              <Input
                id={`${idPrefix}-source-mask`}
                value={form.source_inverse_mask}
                onChange={(e) => set("source_inverse_mask", e.target.value)}
                placeholder={t("form.example", { value: EXAMPLE.inverseMask })}
              />
            </div>
          </div>
        )}

        {form.source === "network" && !ipv4 && (
          <>
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-source-network`}>{t("form.network")} <span className="text-destructive">*</span></Label>
              <Input
                id={`${idPrefix}-source-network`}
                value={form.source_network}
                onChange={(e) => set("source_network", e.target.value)}
                placeholder={t("form.example", { value: EXAMPLE.sourceNetwork6 })}
              />
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id={`${idPrefix}-source-exact-match`}
                checked={form.source_exact_match}
                onCheckedChange={(checked) => set("source_exact_match", checked === true)}
                disabled={saving}
              />
              <Label htmlFor={`${idPrefix}-source-exact-match`} className="font-normal cursor-pointer">
                {t("row.exactMatch")}
              </Label>
            </div>
          </>
        )}
      </div>

      {ipv4 && (
        <div className="space-y-3 border rounded-lg p-4">
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-destination`}>
              {t("form.destination")}
              {extended && <> <span className="text-destructive">*</span></>}
            </Label>
            <Select
              value={destination}
              onValueChange={(v) => set("destination", v as DestinationChoice)}
              disabled={saving}
            >
              <SelectTrigger id={`${idPrefix}-destination`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {destinations.map((choice) => (
                  <SelectItem key={choice} value={choice}>
                    {choiceLabel[choice]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {destination === "host" && (
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-destination-host`}>{t("form.hostAddress")} <span className="text-destructive">*</span></Label>
              <Input
                id={`${idPrefix}-destination-host`}
                value={form.destination_host}
                onChange={(e) => set("destination_host", e.target.value)}
                placeholder={t("form.example", { value: EXAMPLE.destinationHost })}
              />
            </div>
          )}

          {destination === "network" && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-destination-network`}>{t("form.networkAddress")} <span className="text-destructive">*</span></Label>
                <Input
                  id={`${idPrefix}-destination-network`}
                  value={form.destination_network}
                  onChange={(e) => set("destination_network", e.target.value)}
                  placeholder={t("form.example", { value: EXAMPLE.destinationNetwork })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-destination-mask`}>{t("form.inverseMask")} <span className="text-destructive">*</span></Label>
                <Input
                  id={`${idPrefix}-destination-mask`}
                  value={form.destination_inverse_mask}
                  onChange={(e) => set("destination_inverse_mask", e.target.value)}
                  placeholder={t("form.example", { value: EXAMPLE.inverseMask })}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
