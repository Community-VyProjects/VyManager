"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { VrfSelect } from "@/components/ui/vrf-select";
import {
  localRouteService,
  type LocalRouteCapabilitiesResponse,
  type LocalRouteRule,
  type LocalRouteType,
} from "@/lib/api/local-route";
import {
  localRouteRuleProblem,
  NO_DRAFTS,
  normalizeRuleForm,
  PROBLEM_FIELD,
  ruleFormFrom,
  withDrafts,
  type LocalRouteProblemKey,
  type LocalRouteRuleDrafts,
  type LocalRouteRuleForm,
} from "@/lib/api/local-route-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { familyLabel } from "@/lib/rule-list";
import { isFieldRange, type SaveIssue } from "@/lib/save-issue";
import { keywordOptions } from "@/lib/keyword-options";
import { startingRuleForm, targetOptionId, targetOptions } from "./local-route-form";

/** Example addresses per family, shown in the empty add boxes. */
const EXAMPLES = {
  ipv4: { source: ["192.0.2.10", "192.0.2.0/24"], destination: ["198.51.100.10", "198.51.100.0/24"] },
  ipv6: { source: ["2001:db8::10", "2001:db8::/32"], destination: ["2001:db8:1::10", "2001:db8:1::/48"] },
} as const;

interface LocalRouteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  ruleType: LocalRouteType;
  /** The rule being edited, or null to create one. */
  existing: LocalRouteRule | null;
  /** The family's rule numbers as loaded. */
  ruleNumbers: string[];
  capabilities: LocalRouteCapabilitiesResponse;
}

/** Create or edit a local route rule. The page remounts it per open. */
export function LocalRouteModal({
  open,
  onOpenChange,
  onSuccess,
  ruleType,
  existing,
  ruleNumbers,
  capabilities,
}: LocalRouteModalProps) {
  const t = useTranslations("localRoute");
  const tr = useTranslations("routeRuleModal");
  const tc = useTranslations("common");
  const rangeLabels = {
    sourcePortRange: t("modal.sourcePort"),
    destinationPortRange: t("modal.destinationPort"),
    fwmarkRange: t("page.colFwmark"),
    tableNumberRange: tr("actions.customTable"),
  };
  const isEdit = modalIsEdit(existing);
  const type = familyLabel(ruleType);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<SaveIssue<LocalRouteProblemKey> | null>(null);
  const [form, setForm] = useState<LocalRouteRuleForm>(() =>
    existing ? ruleFormFrom(existing) : startingRuleForm(ruleNumbers, capabilities),
  );
  const [drafts, setDrafts] = useState<LocalRouteRuleDrafts>(NO_DRAFTS);
  const [protocolByNumber, setProtocolByNumber] = useState(() => /^\d+$/.test(form.protocol));
  const ruleNumber = lockedIdentity(existing, (r) => r.rule_number, form.rule_number);

  const set = (patch: Partial<LocalRouteRuleForm>) => setForm((current) => ({ ...current, ...patch }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const problem = localRouteRuleProblem(ruleType, existing, saved, capabilities, ruleNumbers);
    setIssue(problem);
    setError(null);
    if (problem) return;
    // The write target is the stored rule number on edit, never the form.
    const write = modalWriteKind(existing ? { name: existing.rule_number } : null);
    const target = write.kind === "update" ? write.name : normalizeRuleForm(saved).rule_number;
    setSaving(true);
    try {
      await localRouteService.saveRule(ruleType, target, existing, saved);
    } catch (err) {
      setError(caughtMessage(err, isEdit ? tr("errors.updateFailed") : t("modal.createFailed")));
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

  const problemText = ({ problem, params }: SaveIssue<LocalRouteProblemKey>) =>
    isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`errors.${problem}`, params);

  const fieldError = (field: (typeof PROBLEM_FIELD)[LocalRouteProblemKey]) => (
    <FormErrorLine
      message={issue && PROBLEM_FIELD[issue.problem] === field ? problemText(issue) : null}
    />
  );

  const sideFields = (side: "source" | "destination") => {
    const [first, second] = EXAMPLES[ruleType][side];
    const addresses = `${side}_addresses` as const;
    const port = `${side}_port` as const;
    return (
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 space-y-2">
          <MultiValueInput
            id={`lr-${side}`}
            label={t(`modal.${side}Addresses`)}
            values={form[addresses]}
            onChange={(values) => set({ [addresses]: values })}
            draft={drafts[addresses]}
            onDraftChange={(draft) => setDrafts((current) => ({ ...current, [addresses]: draft }))}
            compareKey={canonicalPrefix}
            placeholder={t("modal.exampleOr", { first, second })}
            disabled={saving}
          />
          {fieldError(addresses)}
        </div>
        <div className="space-y-2">
          <NumberField
            id={`lr-${side}-port`}
            label={t(`modal.${side}Port`)}
            value={form[port]}
            onChange={(value) => set({ [port]: value })}
            range={capabilities.ranges.port}
          />
          {fieldError(port)}
        </div>
      </div>
    );
  };

  const options = targetOptions(capabilities, existing);
  const targetLabel = (option: (typeof options)[number]) => {
    if (option.target === "vrf") return tc("vrf");
    if (option.target === "tableNumber") return tr("actions.customTable");
    return option.table === "main" ? tr("actions.mainTable") : option.table;
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("modal.editTitle", { type, number: ruleNumber.value }) : t("modal.createTitle", { type })}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t("modal.editDescription", { type, number: ruleNumber.value }) : t("modal.createDescription", { type })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <NumberField
                id="lr-rule-number"
                label={tr("basic.ruleNumber")}
                value={ruleNumber.value}
                onChange={(value) => set({ rule_number: value })}
                range={capabilities.ranges.rule}
                disabled={ruleNumber.disabled}
                inputClassName={ruleNumber.disabled ? "bg-muted" : undefined}
              />
              {fieldError("rule_number")}
            </div>

            {sideFields("source")}
            {sideFields("destination")}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                {protocolByNumber ? (
                  <NumberField
                    id="lr-protocol"
                    label={tr("protocol.protocol")}
                    value={form.protocol}
                    onChange={(value) => set({ protocol: value })}
                    range={capabilities.ranges.protocol}
                  />
                ) : (
                  <>
                    <Label htmlFor="lr-protocol">{tr("protocol.protocol")}</Label>
                    <NamedListSelect
                      id="lr-protocol"
                      value={form.protocol}
                      names={capabilities.values.protocols}
                      onValueChange={(value) => set({ protocol: value })}
                      disabled={saving}
                    />
                  </>
                )}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="lr-protocol-by-number"
                    checked={protocolByNumber}
                    onCheckedChange={(checked) => {
                      setProtocolByNumber(checked === true);
                      set({ protocol: "" });
                    }}
                    disabled={saving}
                  />
                  <Label htmlFor="lr-protocol-by-number" className="text-sm font-normal cursor-pointer">
                    {tr("protocol.byNumber")}
                  </Label>
                </div>
                {fieldError("protocol")}
              </div>

              <div className="space-y-2">
                <NumberField
                  id="lr-fwmark"
                  label={t("page.colFwmark")}
                  value={form.fwmark}
                  onChange={(value) => set({ fwmark: value })}
                  range={capabilities.ranges.fwmark}
                />
                {fieldError("fwmark")}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="lr-inbound-interface">{t("modal.inboundInterface")}</Label>
              <InterfaceSelect
                id="lr-inbound-interface"
                value={form.inbound_interface}
                onValueChange={(value) => set({ inbound_interface: value })}
                noneOption={{ label: tc("none"), value: "" }}
                disabled={saving}
              />
            </div>
            {fieldError("match")}

            <div className="space-y-2">
              <p id="lr-target-label" className="text-sm font-medium leading-none">
                {t("modal.routingDestination")} <span className="text-destructive">*</span>
              </p>
              <RadioGroup
                aria-labelledby="lr-target-label"
                value={targetOptionId(form)}
                onValueChange={(id) => {
                  const option = options.find((candidate) => candidate.id === id);
                  if (option) set({ target: option.target, table: option.table, vrf: "" });
                }}
                disabled={saving}
              >
                {options.map((option) => (
                  <div key={option.id} className="flex items-center space-x-2">
                    <RadioGroupItem value={option.id} id={`lr-target-${option.id}`} />
                    <Label htmlFor={`lr-target-${option.id}`} className="font-normal cursor-pointer">
                      {targetLabel(option)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              {fieldError("target")}
            </div>

            {form.target === "tableNumber" && (
              <div className="space-y-2">
                <NumberField
                  id="lr-table"
                  label={tr("actions.customTable")}
                  labelClassName="sr-only"
                  value={form.table}
                  onChange={(value) => set({ table: value })}
                  range={capabilities.ranges.table}
                />
                {fieldError("table")}
              </div>
            )}

            {form.target === "vrf" && (
              <div className="space-y-2">
                <Label htmlFor="lr-vrf" className="sr-only">{tc("vrf")}</Label>
                <VrfSelect
                  id="lr-vrf"
                  value={form.vrf}
                  onValueChange={(value) => set({ vrf: value })}
                  includeNone={false}
                  extraOptions={keywordOptions(capabilities.values.vrf_keywords, { default: tc("default") })}
                  disabled={saving}
                />
                {fieldError("vrf")}
              </div>
            )}
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : isEdit ? tc("saveChanges") : t("page.createRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
