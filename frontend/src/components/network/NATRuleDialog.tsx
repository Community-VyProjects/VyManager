"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { FIRST_RULE } from "@/lib/rule-list";
import type { DestinationNATRule, NATCapabilities, SourceNATRule } from "@/lib/api/nat";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { NumberField } from "@/components/ui/number-field";
import { natGroupLabel, natGroupNames } from "./nat-groups";
import {
  PORT_GROUP,
  inverted,
  matchGroupTypes,
  NAT_MASQUERADE,
  natRuleProblem,
  plain,
  ruleFields,
  sideMatch,
  withGroupType,
  withInvert,
  withMatchType,
  backendsWithDraft,
  type NATRuleFields,
  type NATRuleKind,
  type NATSideFields,
} from "@/lib/api/nat-save-ops";
import { isPortProtocol } from "@/lib/validators/port-protocol";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";

type MatchType = "address" | "group" | "fqdn";

/** What a side shows: the match choice, the group type it picks, and a port or a port group. */
interface SideView {
  type: MatchType;
  groupType: string;
  portType: "input" | "group";
}

function sideView(side: NATSideFields, groupTypes: readonly string[]): SideView {
  return { ...sideMatch(side, groupTypes), portType: side.groups[PORT_GROUP] ? "group" : "input" };
}


export interface NATRuleDialogProps {
  kind: NATRuleKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: SourceNATRule | DestinationNATRule | null;
  /** The number a new rule gets; null when none is free. */
  ruleNumber: string | null;
  capabilities: NATCapabilities;
  /** Configured firewall groups for the group pickers; null while they are not loaded. */
  groups: GroupsConfigResponse | null;
  fqdnSupported: boolean;
  /** Posts the save under the rule's number; throws a rejected commit. */
  save: (fields: NATRuleFields, ruleNumber: string) => Promise<unknown>;
  onSuccess: () => void;
}

interface NATSideEditorProps {
  side: NATRuleKind;
  fields: NATSideFields;
  match: SideView;
  /** Served group types a match picks one of (without `port-group`). */
  groupTypes: readonly string[];
  portsAllowed: boolean;
  fqdnSupported: boolean;
  groups: GroupsConfigResponse | null;
  onChange: (fields: NATSideFields, match: SideView) => void;
}

/** The source or destination match of a rule: an address, a firewall group or an FQDN, and a port or port group. */
function NATSideEditor({ side, fields, match, groupTypes, portsAllowed, fqdnSupported, groups, onChange }: NATSideEditorProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const idPrefix = side === "source" ? "source" : "dest";
  const groupNames = (type: string) => natGroupNames(groups, type);
  const groupLabel = (type: string) => natGroupLabel(t, type);
  const groupValue = fields.groups[match.groupType] ?? "";
  const shownValue = match.type === "address" ? fields.address : match.type === "group" ? groupValue : "";
  const portGroup = fields.groups[PORT_GROUP] ?? "";
  const setPortGroup = (value: string) => onChange({ ...fields, groups: { ...fields.groups, [PORT_GROUP]: value } }, match);

  const setShown = (value: string) => {
    if (match.type === "address") onChange({ ...fields, address: value }, match);
    else onChange({ ...fields, groups: { ...fields.groups, [match.groupType]: value } }, match);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium" id={`${idPrefix}-match-type`}>
          {side === "source" ? t("form.sourceType") : t("form.destinationType")}
        </p>
        <RadioGroup
          aria-labelledby={`${idPrefix}-match-type`}
          value={match.type}
          onValueChange={(v) => {
            const type = v as MatchType;
            onChange(withMatchType(fields, type, match.groupType), { ...match, type });
          }}
        >
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="address" id={`${idPrefix}-address`} />
            <Label htmlFor={`${idPrefix}-address`}>{t("form.addressNetwork")}</Label>
          </div>
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="group" id={`${idPrefix}-group`} />
            <Label htmlFor={`${idPrefix}-group`}>{t("form.firewallGroup")}</Label>
          </div>
          {fqdnSupported && (
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="fqdn" id={`${idPrefix}-fqdn`} />
              <Label htmlFor={`${idPrefix}-fqdn`}>{t("form.fqdn")}</Label>
            </div>
          )}
        </RadioGroup>
      </div>

      {match.type === "address" && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-address-input`}>
            {side === "source" ? tc("sourceAddress") : t("fields.destinationAddress")}
          </Label>
          <Input
            id={`${idPrefix}-address-input`}
            value={plain(fields.address)}
            onChange={(e) => onChange({ ...fields, address: withInvert(e.target.value, inverted(fields.address)) }, match)}
            placeholder={t("form.exampleOr", { first: "192.0.2.0/24", second: "192.0.2.1-192.0.2.9" })}
            className="font-mono"
          />
        </div>
      )}

      {match.type === "group" && (
        <>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-group-type`}>
              {side === "source" ? t("form.sourceGroupType") : t("form.destinationGroupType")}
            </Label>
            <Select
              value={match.groupType}
              onValueChange={(v) => {
                const groupType = v;
                onChange(withGroupType(fields, match.groupType, groupType), { ...match, groupType });
              }}
            >
              <SelectTrigger id={`${idPrefix}-group-type`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...groupTypes, match.groupType].filter(Boolean))].map((type) => (
                  <SelectItem key={type} value={type}>{groupLabel(type)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-group-name`}>
              {side === "source" ? t("form.sourceGroupName") : t("form.destinationGroupName")}
            </Label>
            <NamedListSelect
              id={`${idPrefix}-group-name`}
              value={plain(groupValue)}
              names={groupNames(match.groupType)}
              onValueChange={(name) => setShown(name && withInvert(name, inverted(groupValue)))}
            />
          </div>
        </>
      )}

      {match.type === "fqdn" && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-fqdn-input`}>
            {side === "source" ? t("form.sourceFqdn") : t("form.destinationFqdn")}
          </Label>
          <Input
            id={`${idPrefix}-fqdn-input`}
            value={fields.fqdn}
            onChange={(e) => onChange({ ...fields, fqdn: e.target.value }, match)}
            placeholder={t("form.example", { value: "example.com" })}
            className="font-mono"
          />
        </div>
      )}

      {match.type !== "fqdn" && (
        <div className="flex items-center space-x-2">
          <Checkbox
            id={`${idPrefix}-invert`}
            checked={inverted(shownValue)}
            onCheckedChange={(checked) => setShown(withInvert(shownValue, checked === true))}
          />
          <Label htmlFor={`${idPrefix}-invert`} className="text-sm font-normal">
            {t("form.invertMatch")}
          </Label>
        </div>
      )}

      {portsAllowed && (
        <div className="space-y-3">
          <p className="text-sm font-medium" id={`${idPrefix}-port-type`}>
            {side === "source" ? t("fields.sourcePort") : t("fields.destinationPort")}
          </p>
          <RadioGroup
            aria-labelledby={`${idPrefix}-port-type`}
            value={match.portType}
            onValueChange={(v) => {
              const portType = v as SideView["portType"];
              const next = portType === "group" ? { ...fields, port: "" } : { ...fields, groups: { ...fields.groups, [PORT_GROUP]: "" } };
              onChange(next, { ...match, portType });
            }}
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="input" id={`${idPrefix}-port-input-radio`} />
              <Label htmlFor={`${idPrefix}-port-input-radio`}>{tc("port")}</Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="group" id={`${idPrefix}-port-group-radio`} />
              <Label htmlFor={`${idPrefix}-port-group-radio`}>{t("form.portGroup")}</Label>
            </div>
          </RadioGroup>
          {match.portType === "input" ? (
            <Input
              id={`${idPrefix}-port`}
              aria-labelledby={`${idPrefix}-port-type`}
              value={fields.port}
              onChange={(e) => onChange({ ...fields, port: e.target.value }, match)}
              placeholder={t("form.example", { value: "80,443,1024-65535" })}
              className="font-mono"
            />
          ) : (
            <>
              <NamedListSelect
                id={`${idPrefix}-port-group`}
                value={plain(portGroup)}
                names={groupNames(PORT_GROUP)}
                onValueChange={(name) => setPortGroup(name && withInvert(name, inverted(portGroup)))}
              />
              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${idPrefix}-port-group-invert`}
                  checked={inverted(portGroup)}
                  onCheckedChange={(checked) => setPortGroup(withInvert(portGroup, checked === true))}
                />
                <Label htmlFor={`${idPrefix}-port-group-invert`} className="text-sm font-normal">
                  {t("form.invertMatchPortGroup")}
                </Label>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Create or edit a source or destination NAT rule; every leaf of the rule is set, changed or cleared in one batch. */
export function NATRuleDialog({
  kind,
  open,
  onOpenChange,
  existing,
  ruleNumber,
  capabilities,
  groups,
  fqdnSupported,
  save,
  onSuccess,
}: NATRuleDialogProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const isSource = kind === "source";
  const { values, ranges } = capabilities;
  const groupTypes = matchGroupTypes(values.group_types);

  // Seeded once per open: the page remounts the dialog with a new key.
  const [fields, setFields] = useState<NATRuleFields>(() => ruleFields(kind, existing));
  const [match, setMatch] = useState(() => ({
    source: sideView(fields.source, groupTypes),
    destination: sideView(fields.destination, groupTypes),
  }));
  const [translation, setTranslation] = useState<string>(() =>
    values.source_translation_keywords.includes(fields.translationAddress) ? fields.translationAddress : "address",
  );
  const [backendNameDraft, setBackendNameDraft] = useState("");
  const [backendWeightDraft, setBackendWeightDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NATRuleFields>) => setFields((current) => ({ ...current, ...patch }));
  const portsAllowed = isPortProtocol(fields.protocol);
  const interfaceValue = fields.interfaceKind === "name" ? fields.interfaceName : fields.interfaceGroup;
  const setInterfaceValue = (value: string) =>
    update(fields.interfaceKind === "name" ? { interfaceName: value } : { interfaceGroup: value });
  const interfaceGroups = natGroupNames(groups, "interface-group");
  const hashOptions = [...new Set([...values.load_balance_hashes, ...fields.hashes])];

  const modal = isSource ? "sourceModal" : "destModal";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const submitted = { ...fields, backends: backendsWithDraft(fields.backends, backendNameDraft, backendWeightDraft) };
    const target = existing ? existing.rule_number : ruleNumber;
    if (target === null) {
      setError(t("problems.ruleNumbersExhausted", { min: FIRST_RULE, max: ranges.rule_number.max }));
      return;
    }
    const issue = natRuleProblem(kind, existing, submitted, { fqdnSupported }, capabilities);
    if (issue) {
      setError(isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params) : t(`problems.${issue.problem}`, issue.params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await save(submitted, target);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t(`${modal}.updateFailed`) : t(`${modal}.createFailed`)));
    } finally {
      setSaving(false);
    }
  };

  /** Esc or an overlay click does not close the dialog while a save is still running. */
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const interfaceLabel = isSource ? t("fields.outboundInterface") : t("fields.inboundInterface");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {existing ? t(`${modal}.editTitle`, { number: existing.rule_number }) : t(`${modal}.createTitle`)}
          </DialogTitle>
          <DialogDescription>{isEdit ? t(`${modal}.editDescription`) : t(`${modal}.createDescription`)}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              <div className="flex items-center gap-2 bg-muted/30 border border-muted rounded-md px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  {tc("inlineLabel", { label: isEdit ? t("fields.ruleNumber") : t("form.ruleNumberAuto") })}
                </span>
                <span className="font-mono font-semibold text-sm text-primary">
                  {existing ? existing.rule_number : ruleNumber ?? "—"}
                </span>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat-description">{tc("description")}</Label>
                <Textarea
                  id="nat-description"
                  value={fields.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={t("form.descriptionPlaceholder")}
                  rows={2}
                />
              </div>

              <Tabs defaultValue="basic" className="w-full">
                <TabsList className="grid w-full grid-cols-4">
                  <TabsTrigger value="basic">{t("form.tabBasic")}</TabsTrigger>
                  <TabsTrigger value="source">{t("table.source")}</TabsTrigger>
                  <TabsTrigger value="destination">{t("table.destination")}</TabsTrigger>
                  <TabsTrigger value="advanced">{t("form.tabAdvanced")}</TabsTrigger>
                </TabsList>

                <TabsContent value="basic" className="space-y-4">
                  <div className="space-y-2">
                    <p className="text-sm font-medium" id="nat-interface-kind">{interfaceLabel}</p>
                    <RadioGroup
                      aria-labelledby="nat-interface-kind"
                      value={fields.interfaceKind}
                      onValueChange={(v) => update({ interfaceKind: v as "name" | "group" })}
                    >
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="name" id="nat-interface-name-radio" />
                        <Label htmlFor="nat-interface-name-radio">{t("form.interfaceName")}</Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="group" id="nat-interface-group-radio" />
                        <Label htmlFor="nat-interface-group-radio">{t("form.interfaceGroup")}</Label>
                      </div>
                    </RadioGroup>
                  </div>

                  {fields.interfaceKind === "name" ? (
                    <div className="space-y-2">
                      <Label htmlFor="nat-interface-name">
                        {isSource ? t("sourceModal.outboundInterfaceName") : t("destModal.inboundInterfaceName")}
                      </Label>
                      <InterfaceSelect
                        id="nat-interface-name"
                        value={plain(fields.interfaceName)}
                        onValueChange={(name) => update({ interfaceName: name && withInvert(name, inverted(fields.interfaceName)) })}
                        placeholder={tc("selectInterface")}
                        noneOption={{ label: tc("none"), value: "" }}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="nat-interface-group">
                        {isSource ? t("sourceModal.outboundInterfaceGroup") : t("destModal.inboundInterfaceGroup")}
                      </Label>
                      <NamedListSelect
                        id="nat-interface-group"
                        value={plain(fields.interfaceGroup)}
                        names={interfaceGroups}
                        onValueChange={(name) => update({ interfaceGroup: name && withInvert(name, inverted(fields.interfaceGroup)) })}
                      />
                    </div>
                  )}

                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="nat-interface-invert"
                      checked={inverted(interfaceValue)}
                      onCheckedChange={(checked) => setInterfaceValue(withInvert(interfaceValue, checked === true))}
                    />
                    <Label htmlFor="nat-interface-invert" className="text-sm font-normal">
                      {t("form.invertMatchInterface")}
                    </Label>
                  </div>

                  {isSource && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium" id="nat-translation-type">{t("sourceModal.translationType")}</p>
                      <RadioGroup
                        aria-labelledby="nat-translation-type"
                        value={translation}
                        onValueChange={(next) => {
                          setTranslation(next);
                          update({ translationAddress: next === "address" ? "" : next });
                        }}
                      >
                        {values.source_translation_keywords.map((keyword) => (
                          <div key={keyword} className="flex items-center space-x-2">
                            <RadioGroupItem value={keyword} id={`trans-${keyword}`} />
                            <Label htmlFor={`trans-${keyword}`}>
                              {keyword === NAT_MASQUERADE ? t("sourceModal.masqueradeOption") : keyword}
                            </Label>
                          </div>
                        ))}
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="address" id="trans-address" />
                          <Label htmlFor="trans-address">{t("fields.translationAddress")}</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  )}

                  {(!isSource || translation === "address") && (
                    <div className="space-y-2">
                      <Label htmlFor="translation-address">{t("fields.translationAddress")}</Label>
                      <Input
                        id="translation-address"
                        value={fields.translationAddress}
                        onChange={(e) => update({ translationAddress: e.target.value })}
                        placeholder={t("form.exampleOr", { first: "192.0.2.0/24", second: "192.0.2.10-192.0.2.20" })}
                        className="font-mono"
                      />
                    </div>
                  )}

                  {portsAllowed && (
                    <div className="space-y-2">
                      <Label htmlFor="translation-port">{t("fields.translationPort")}</Label>
                      <Input
                        id="translation-port"
                        value={fields.translationPort}
                        onChange={(e) => update({ translationPort: e.target.value })}
                        placeholder={t("form.exampleOr", { first: "8080", second: "1024-65535" })}
                        className="font-mono"
                      />
                    </div>
                  )}

                  {!isSource && (
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="translation-redirect"
                        checked={fields.redirect}
                        onCheckedChange={(checked) => update({ redirect: checked === true })}
                      />
                      <Label htmlFor="translation-redirect" className="text-sm font-normal">
                        {t("fields.redirect")}
                      </Label>
                    </div>
                  )}

                  {!isSource && portsAllowed && (
                    <div className="space-y-2">
                      <Label htmlFor="redirect-port">{t("fields.redirectPort")}</Label>
                      <Input
                        id="redirect-port"
                        value={fields.redirectPort}
                        onChange={(e) => update({ redirectPort: e.target.value })}
                        disabled={!fields.redirect}
                        placeholder={t("form.example", { value: "8080" })}
                        className="font-mono"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="translation-address-mapping">{t("form.addressMapping")}</Label>
                      <NamedListSelect
                        id="translation-address-mapping"
                        value={fields.addressMapping}
                        names={values.address_mappings}
                        onValueChange={(addressMapping) => update({ addressMapping })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="translation-port-mapping">{t("form.portMapping")}</Label>
                      <NamedListSelect
                        id="translation-port-mapping"
                        value={fields.portMapping}
                        names={values.port_mappings}
                        onValueChange={(portMapping) => update({ portMapping })}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="protocol">{t("fields.protocol")}</Label>
                    <NamedListSelect
                      id="protocol"
                      value={fields.protocol}
                      names={values.protocols}
                      noneLabel={tc("defaultPlaceholder", { value: tc("shown.all") })}
                      onValueChange={(protocol) => update({ protocol })}
                    />
                  </div>
                </TabsContent>

                {(["source", "destination"] as const).map((side) => (
                  <TabsContent key={side} value={side} className="space-y-4">
                    <NATSideEditor
                      side={side}
                      fields={fields[side]}
                      match={match[side]}
                      groupTypes={groupTypes}
                      portsAllowed={portsAllowed}
                      fqdnSupported={fqdnSupported}
                      groups={groups}
                      onChange={(next, nextMatch) => {
                        update({ [side]: next });
                        setMatch((current) => ({ ...current, [side]: nextMatch }));
                      }}
                    />
                  </TabsContent>
                ))}

                <TabsContent value="advanced" className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="packet-type">{t("form.packetType")}</Label>
                    <NamedListSelect
                      id="packet-type"
                      value={fields.packetType}
                      names={values.packet_types}
                      onValueChange={(packetType) => update({ packetType })}
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium" id="load-balance-hash">{t("form.hashMethod")}</p>
                    <div className="flex flex-wrap gap-4" role="group" aria-labelledby="load-balance-hash">
                      {hashOptions.map((hash) => (
                        <div key={hash} className="flex items-center space-x-2">
                          <Checkbox
                            id={`load-balance-hash-${hash}`}
                            checked={fields.hashes.includes(hash)}
                            onCheckedChange={(checked) =>
                              update({
                                hashes: checked === true
                                  ? hashOptions.filter((h) => h === hash || fields.hashes.includes(h))
                                  : fields.hashes.filter((h) => h !== hash),
                              })
                            }
                          />
                          <Label htmlFor={`load-balance-hash-${hash}`} className="text-sm font-normal font-mono">
                            {hash}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium">{t("form.backends")}</p>
                    {fields.backends.map((backend, index) => (
                      <div key={backend.name} className="flex items-center gap-2">
                        <code className="flex-1 text-sm font-mono">{backend.name}</code>
                        <NumberField
                          id={`load-balance-weight-${index}`}
                          label={t("form.backendWeightOf", { name: backend.name })}
                          value={backend.weight}
                          onChange={(weight) =>
                            update({
                              backends: fields.backends.map((row, i) => (i === index ? { ...row, weight } : row)),
                            })
                          }
                          range={ranges.backend_weight}
                          className="w-32"
                          labelClassName="sr-only"
                          mono
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          aria-label={tc("removeValue", { value: backend.name })}
                          onClick={() => update({ backends: fields.backends.filter((_, i) => i !== index) })}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex items-end gap-2">
                      <div className="flex-1 space-y-1">
                        <Label htmlFor="load-balance-backend" className="text-xs">{t("form.backendServerIp")}</Label>
                        <Input
                          id="load-balance-backend"
                          value={backendNameDraft}
                          onChange={(e) => setBackendNameDraft(e.target.value)}
                          placeholder={t("form.example", { value: "192.168.1.20" })}
                          className="font-mono"
                        />
                      </div>
                      <NumberField
                        id="load-balance-weight"
                        label={t("form.backendWeight")}
                        value={backendWeightDraft}
                        onChange={setBackendWeightDraft}
                        range={ranges.backend_weight}
                        className="w-32 space-y-1"
                        labelClassName="text-xs"
                        mono
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={tc("addValue", { label: t("form.backends") })}
                        disabled={!backendNameDraft.trim()}
                        onClick={() => {
                          update({ backends: backendsWithDraft(fields.backends, backendNameDraft, backendWeightDraft) });
                          setBackendNameDraft("");
                          setBackendWeightDraft("");
                        }}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium">{t("form.ruleFlags")}</p>
                    {([
                      ["disable", "form.disableRule"],
                      ["exclude", "form.excludeFromNat"],
                      ["log", "form.enableLogging"],
                    ] as const).map(([flag, label]) => (
                      <div key={flag} className="flex items-center space-x-2">
                        <Checkbox
                          id={`nat-${flag}`}
                          checked={fields[flag]}
                          onCheckedChange={(checked) => update({ [flag]: checked === true })}
                        />
                        <Label htmlFor={`nat-${flag}`} className="text-sm font-normal">{t(label)}</Label>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </Tabs>
            </fieldset>
          </div>

          <FormErrorLine message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (isEdit ? tc("saving") : tc("creating")) : isEdit ? tc("save") : t("form.createRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
