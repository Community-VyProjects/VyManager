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
import type { DestinationNATRule, NATCapabilities, SourceNATRule } from "@/lib/api/nat";
import type { FirewallGroup, GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import {
  NAT_FIRST_RULE,
  NAT_MATCH_GROUP_TYPES,
  NAT_RANGES,
  PORT_GROUP,
  inverted,
  natRuleProblem,
  plain,
  ruleFields,
  sideMatch,
  withGroupType,
  withInvert,
  withMatchType,
  withPendingBackend,
  type NATMatchGroupType,
  type NATRuleFields,
  type NATRuleKind,
  type NATSide,
  type NATSideFields,
} from "@/lib/api/nat-save-ops";
import { isPortProtocol } from "@/lib/validators/port-protocol";
import { caughtMessage } from "@/lib/api-error";

/** Configured firewall groups a match of each CLI group type can name. */
const GROUP_NAMES: Record<string, (config: GroupsConfigResponse) => FirewallGroup[]> = {
  "address-group": (config) => config.address_groups,
  "network-group": (config) => config.network_groups,
  "domain-group": (config) => config.domain_groups,
  "mac-group": (config) => config.mac_groups,
  [PORT_GROUP]: (config) => config.port_groups,
};

const GROUP_LABELS = {
  "address-group": "form.addressGroup",
  "network-group": "form.networkGroup",
  "domain-group": "form.domainGroup",
  "mac-group": "form.macGroup",
} as const satisfies Record<NATMatchGroupType, string>;

type MatchType = "address" | "group" | "fqdn";

/** What a side shows: the match choice, the group type it picks, and a port or a port group. */
interface SideView {
  type: MatchType;
  groupType: NATMatchGroupType;
  portType: "input" | "group";
}

function sideView(side: NATSideFields): SideView {
  return { ...sideMatch(side), portType: side.groups[PORT_GROUP] ? "group" : "input" };
}
type TranslationType = "masquerade" | "ip" | "cidr" | "range";

/** The translation choice a stored source rule address shows. */
function translationType(address: string): TranslationType {
  if (address === "masquerade") return "masquerade";
  if (address.includes("/")) return "cidr";
  if (address.includes("-")) return "range";
  return "ip";
}

const TRANSLATION_EXAMPLES: Record<Exclude<TranslationType, "masquerade">, string> = {
  ip: "203.0.113.10",
  cidr: "192.0.2.0/24",
  range: "192.0.2.10-192.0.2.20",
};

export interface NATRuleDialogProps {
  kind: NATRuleKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: SourceNATRule | DestinationNATRule | null;
  /** The number a new rule gets; null when none is free. */
  ruleNumber: number | null;
  capabilities: NATCapabilities | null;
  /** Configured firewall groups for the group pickers; null while they are not loaded. */
  groups: GroupsConfigResponse | null;
  fqdnSupported: boolean;
  /** Posts the save under the rule's number; throws a rejected commit. */
  save: (fields: NATRuleFields, ruleNumber: number) => Promise<unknown>;
  onSuccess: () => void;
}

interface NATSideEditorProps {
  side: NATSide;
  fields: NATSideFields;
  match: SideView;
  portsAllowed: boolean;
  fqdnSupported: boolean;
  groups: GroupsConfigResponse | null;
  onChange: (fields: NATSideFields, match: SideView) => void;
}

/** The source or destination match of a rule: an address, a firewall group or an FQDN, and a port or port group. */
function NATSideEditor({ side, fields, match, portsAllowed, fqdnSupported, groups, onChange }: NATSideEditorProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const idPrefix = side === "source" ? "source" : "dest";
  const groupNames = (type: string) => (groups ? GROUP_NAMES[type](groups).map((group) => group.name) : []);
  const groupValue = fields.groups[match.groupType] ?? "";
  const shownValue = match.type === "address" ? fields.address : match.type === "group" ? groupValue : "";
  const portGroup = fields.groups[PORT_GROUP] ?? "";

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
                const groupType = v as NATMatchGroupType;
                onChange(withGroupType(fields, match.groupType, groupType), { ...match, groupType });
              }}
            >
              <SelectTrigger id={`${idPrefix}-group-type`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NAT_MATCH_GROUP_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>{t(GROUP_LABELS[type])}</SelectItem>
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
            <NamedListSelect
              id={`${idPrefix}-port-group`}
              value={portGroup}
              names={groupNames(PORT_GROUP)}
              onValueChange={(name) => onChange({ ...fields, groups: { ...fields.groups, [PORT_GROUP]: name } }, match)}
            />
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
  const values = capabilities?.values;

  // Seeded once per open: the page remounts the dialog with a new key.
  const [fields, setFields] = useState<NATRuleFields>(() => ruleFields(kind, existing));
  const [match, setMatch] = useState(() => ({
    source: sideView(fields.source),
    destination: sideView(fields.destination),
  }));
  const [translation, setTranslation] = useState<TranslationType>(() => translationType(fields.translationAddress));
  const [backendName, setBackendName] = useState("");
  const [backendWeight, setBackendWeight] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NATRuleFields>) => setFields((current) => ({ ...current, ...patch }));
  const portsAllowed = isPortProtocol(fields.protocol);
  const interfaceValue = fields.interfaceKind === "name" ? fields.interfaceName : fields.interfaceGroup;
  const setInterfaceValue = (value: string) =>
    update(fields.interfaceKind === "name" ? { interfaceName: value } : { interfaceGroup: value });
  const interfaceGroups = groups ? groups.interface_groups.map((group) => group.name) : [];
  const hashOptions = [...new Set([...(values?.load_balance_hashes ?? []), ...fields.hashes])];

  const modal = isSource ? "sourceModal" : "destModal";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const submitted = { ...fields, backends: withPendingBackend(fields.backends, backendName, backendWeight) };
    const target = existing ? existing.rule_number : ruleNumber;
    if (target === null) {
      setError(t("cgnat.problems.ruleNumbersExhausted", { min: NAT_FIRST_RULE, max: NAT_RANGES.rule.max }));
      return;
    }
    const issue = natRuleProblem(kind, existing, submitted, { fqdnSupported });
    if (issue) {
      setError(t(`problems.${issue.problem}`, issue.params));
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
            {existing ? t(`${modal}.editTitle`, { number: String(existing.rule_number) }) : t(`${modal}.createTitle`)}
          </DialogTitle>
          <DialogDescription>{isEdit ? t(`${modal}.editDescription`) : t(`${modal}.createDescription`)}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              <FormErrorLine message={error} />

              <div className="flex items-center gap-2 bg-muted/30 border border-muted rounded-md px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  {isEdit ? t("form.ruleNumber") : t("form.ruleNumberAuto")}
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
                        onValueChange={(v) => {
                          const next = v as TranslationType;
                          setTranslation(next);
                          if (next === "masquerade") update({ translationAddress: "masquerade" });
                          else if (translation === "masquerade") update({ translationAddress: "" });
                        }}
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="masquerade" id="trans-masquerade" />
                          <Label htmlFor="trans-masquerade">{t("sourceModal.masqueradeOption")}</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="ip" id="trans-ip" />
                          <Label htmlFor="trans-ip">{t("sourceModal.ipAddress")}</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="cidr" id="trans-cidr" />
                          <Label htmlFor="trans-cidr">{t("sourceModal.cidrBlock")}</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="range" id="trans-range" />
                          <Label htmlFor="trans-range">{t("sourceModal.ipRange")}</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  )}

                  {(!isSource || translation !== "masquerade") && (
                    <div className="space-y-2">
                      <Label htmlFor="translation-address">{t("fields.translationAddress")}</Label>
                      <Input
                        id="translation-address"
                        value={fields.translationAddress}
                        onChange={(e) => update({ translationAddress: e.target.value })}
                        placeholder={t("form.example", {
                          value: isSource && translation !== "masquerade" ? TRANSLATION_EXAMPLES[translation] : "192.168.1.10",
                        })}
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

                  {!isSource && portsAllowed && (
                    <div className="space-y-2">
                      <Label htmlFor="redirect-port">{t("fields.redirectPort")}</Label>
                      <Input
                        id="redirect-port"
                        value={fields.redirectPort}
                        onChange={(e) => update({ redirectPort: e.target.value })}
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
                        names={values?.address_mappings ?? []}
                        onValueChange={(addressMapping) => update({ addressMapping })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="translation-port-mapping">{t("form.portMapping")}</Label>
                      <NamedListSelect
                        id="translation-port-mapping"
                        value={fields.portMapping}
                        names={values?.port_mappings ?? []}
                        onValueChange={(portMapping) => update({ portMapping })}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="protocol">{t("fields.protocol")}</Label>
                    <NamedListSelect
                      id="protocol"
                      value={fields.protocol}
                      names={values?.protocols ?? []}
                      noneLabel={tc("defaultPlaceholder", { value: "all" })}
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
                      names={values?.packet_types ?? []}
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
                        <Input
                          aria-label={t("form.backendWeightOf", { name: backend.name })}
                          inputMode="numeric"
                          value={backend.weight}
                          onChange={(e) =>
                            update({
                              backends: fields.backends.map((row, i) => (i === index ? { ...row, weight: e.target.value } : row)),
                            })
                          }
                          placeholder={tc("rangePlaceholder", NAT_RANGES.weight)}
                          className="w-32 font-mono"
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
                          value={backendName}
                          onChange={(e) => setBackendName(e.target.value)}
                          placeholder={t("form.example", { value: "192.168.1.20" })}
                          className="font-mono"
                        />
                      </div>
                      <div className="w-32 space-y-1">
                        <Label htmlFor="load-balance-weight" className="text-xs">{t("form.backendWeight")}</Label>
                        <Input
                          id="load-balance-weight"
                          inputMode="numeric"
                          value={backendWeight}
                          onChange={(e) => setBackendWeight(e.target.value)}
                          placeholder={tc("rangePlaceholder", NAT_RANGES.weight)}
                          className="font-mono"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={tc("addValue", { label: t("form.backends") })}
                        disabled={!backendName.trim()}
                        onClick={() => {
                          update({ backends: withPendingBackend(fields.backends, backendName, backendWeight) });
                          setBackendName("");
                          setBackendWeight("");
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
