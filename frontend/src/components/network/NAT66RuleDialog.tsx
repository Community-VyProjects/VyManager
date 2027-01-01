"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { FIRST_RULE } from "@/lib/rule-list";
import {
  nat66Service,
  type NAT66SourceRule,
  type NAT66DestinationRule,
  type NAT66Capabilities,
} from "@/lib/api/nat66";
import { NAT_MASQUERADE } from "@/lib/api/nat-save-ops";
import {
  emptySide,
  groupKey,
  nat66RuleProblem,
  sideFields,
  type NAT66RuleFields,
  type NAT66RuleType,
  type NAT66SideFields,
} from "@/lib/api/nat66-save-ops";
import { isPortProtocol } from "@/lib/validators/port-protocol";
import type { FirewallGroup, GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { caughtMessage } from "@/lib/api-error";

interface NAT66RuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ruleType: NAT66RuleType;
  editingRule?: NAT66SourceRule | NAT66DestinationRule | null;
  capabilities: NAT66Capabilities;
  /** Configured firewall groups for the group pickers; null while they are not loaded. */
  groupsConfig: GroupsConfigResponse | null;
  /** The number a new rule gets; null when every number is in use. */
  nextRuleNumber: string | null;
  onSuccess: () => void;
}

/** IPv6 firewall groups a nat66 group match can name, per CLI group type. */
const GROUP_OPTIONS: Record<string, (config: GroupsConfigResponse) => FirewallGroup[]> = {
  "address-group": (config) => config.ipv6_address_groups,
  "domain-group": (config) => config.domain_groups,
  "mac-group": (config) => config.mac_groups,
  "network-group": (config) => config.ipv6_network_groups,
  "port-group": (config) => config.port_groups,
};

const GROUP_LABELS = {
  "address-group": "ruleDialog.ipv6AddressGroup",
  "domain-group": "ruleDialog.domainGroup",
  "mac-group": "ruleDialog.macGroup",
  "network-group": "ruleDialog.ipv6NetworkGroup",
  "port-group": "ruleDialog.portGroup",
} as const;

const NO_GROUP_TYPES: string[] = [];

export function NAT66RuleDialog({
  open,
  onOpenChange,
  ruleType,
  editingRule,
  capabilities,
  groupsConfig,
  nextRuleNumber,
  onSuccess,
}: NAT66RuleDialogProps) {
  const t = useTranslations("nat66");
  const tc = useTranslations("common");
  const isEditing = !!editingRule;
  const isSource = ruleType === "source";
  const matchKey = isSource ? "prefix" : "address";
  const groupsSupported = capabilities.features.groups.supported;
  const groupTypes = useMemo(
    () => (groupsSupported ? capabilities.features.groups.group_types : NO_GROUP_TYPES),
    [groupsSupported, capabilities]
  );
  const protocols = capabilities.protocols;

  // Seeded once per open: the page remounts the dialog with a new key.
  const sourceRule = isSource ? (editingRule as NAT66SourceRule | null | undefined) : null;
  const destinationRule = isSource ? null : (editingRule as NAT66DestinationRule | null | undefined);
  const storedTranslation = editingRule?.translation?.address ?? "";
  const [description, setDescription] = useState(editingRule?.description ?? "");
  const [protocol, setProtocol] = useState(editingRule?.protocol ?? "");
  const [interfaceName, setInterfaceName] = useState(
    (isSource ? sourceRule?.outbound_interface : destinationRule?.inbound_interface) ?? ""
  );
  const [source, setSource] = useState<NAT66SideFields>(() =>
    editingRule ? sideFields(editingRule.source, matchKey) : emptySide()
  );
  const [destination, setDestination] = useState<NAT66SideFields>(() =>
    editingRule ? sideFields(editingRule.destination, matchKey) : emptySide()
  );
  const translationKeywords = isSource ? capabilities.source_translation_keywords : [];
  const startTranslation = editingRule || !isSource ? storedTranslation : NAT_MASQUERADE;
  const startsKeyword = translationKeywords.includes(startTranslation);
  const [translationType, setTranslationType] = useState(startsKeyword ? startTranslation : "address");
  const [translationAddress, setTranslationAddress] = useState(startsKeyword ? "" : startTranslation);
  const [translationPort, setTranslationPort] = useState(editingRule?.translation?.port ?? "");
  const [disable, setDisable] = useState(editingRule?.disable ?? false);
  const [exclude, setExclude] = useState(editingRule?.exclude ?? false);
  const [log, setLog] = useState(editingRule?.log ?? false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showPortFields = isPortProtocol(protocol);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const fields: NAT66RuleFields = {
      description,
      protocol,
      interfaceName,
      source,
      destination,
      translationAddress: translationType === "address" ? translationAddress : translationType,
      translationPort,
      disable,
      exclude,
      log,
    };
    const target = editingRule ? editingRule.rule_number : nextRuleNumber;
    if (target === null) {
      setError(t("page.ruleNumbersExhausted", { min: FIRST_RULE, max: capabilities.ranges.rule_number.max }));
      return;
    }
    const problem = nat66RuleProblem(fields, editingRule ?? null);
    if (problem) {
      setError(typeof problem === "string" ? t(`ruleDialog.${problem}`) : tc(problem.problem, problem.params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingRule) {
        await nat66Service.updateRule(ruleType, editingRule, fields, groupTypes);
      } else {
        await nat66Service.createRule(ruleType, target, fields, groupTypes);
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSaving(false);
    }
  };

  /** Esc or an overlay click does not close the dialog while a save is still running. */
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const groupLabel = (type: string) =>
    type in GROUP_LABELS ? t(GROUP_LABELS[type as keyof typeof GROUP_LABELS]) : type;

  const renderSide = (
    side: NAT66RuleType,
    fields: NAT66SideFields,
    setFields: (fields: NAT66SideFields) => void
  ) => {
    const isSourceSide = side === "source";
    const matchLabel = isSource
      ? isSourceSide ? t("page.sourcePrefix") : t("ruleDialog.destinationPrefix")
      : isSourceSide ? tc("sourceAddress") : t("ruleDialog.destinationAddress");
    return (
      <>
        <div className="space-y-2">
          <Label htmlFor={`nat66-${side}-match`}>{matchLabel}</Label>
          <Input
            id={`nat66-${side}-match`}
            value={fields.match}
            onChange={(e) => setFields({ ...fields, match: e.target.value })}
            placeholder={isSource ? (isSourceSide ? "fd00::/64" : "fd01::/64") : (isSourceSide ? "fd00::1" : "fd01::1")}
            className="font-mono"
          />
        </div>

        {showPortFields && (
          <div className="space-y-2">
            <Label htmlFor={`nat66-${side}-port`}>
              {isSourceSide ? t("ruleDialog.sourcePort") : t("ruleDialog.destinationPort")}
            </Label>
            <Input
              id={`nat66-${side}-port`}
              value={fields.port}
              onChange={(e) => setFields({ ...fields, port: e.target.value })}
              placeholder={isSourceSide ? t("ruleDialog.sourcePortPlaceholder") : t("ruleDialog.destinationPortPlaceholder")}
              className="font-mono"
            />
          </div>
        )}

        {groupTypes
          .filter((type) => type !== "port-group" || showPortFields)
          .map((type) => {
            const key = groupKey(type);
            const names = (groupsConfig && GROUP_OPTIONS[type] ? GROUP_OPTIONS[type](groupsConfig) : []).map(
              (group) => group.name
            );
            return (
              <div key={type} className="space-y-2">
                <Label htmlFor={`nat66-${side}-${type}`}>{groupLabel(type)}</Label>
                <NamedListSelect
                  id={`nat66-${side}-${type}`}
                  value={fields.groups[key] ?? ""}
                  names={names}
                  onValueChange={(value) => setFields({ ...fields, groups: { ...fields.groups, [key]: value } })}
                />
              </div>
            );
          })}
      </>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {editingRule
              ? t("ruleDialog.editTitle", { type: ruleType, number: editingRule.rule_number })
              : t("ruleDialog.createTitle", { type: ruleType })}
          </DialogTitle>
          <DialogDescription>
            {isSource
              ? t("ruleDialog.descriptionSource")
              : t("ruleDialog.descriptionDestination")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              {/* Rule Number (Auto-calculated) */}
              <div className="space-y-2 bg-muted/30 border border-muted rounded-lg p-4">
                <p className="text-sm font-medium">{t("ruleDialog.ruleNumberAuto")}</p>
                <div className="text-2xl font-mono font-bold text-primary">
                  {editingRule ? editingRule.rule_number : nextRuleNumber ?? "—"}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-2">
                <Label htmlFor="nat66-desc">{tc("description")}</Label>
                <Textarea
                  id="nat66-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("ruleDialog.descriptionPlaceholder")}
                  rows={2}
                />
              </div>

              <Tabs defaultValue="basic" className="w-full">
                <TabsList className="grid w-full grid-cols-4">
                  <TabsTrigger value="basic">{t("ruleDialog.tabBasic")}</TabsTrigger>
                  <TabsTrigger value="source">{t("page.tabSource")}</TabsTrigger>
                  <TabsTrigger value="destination">{t("page.tabDestination")}</TabsTrigger>
                  <TabsTrigger value="advanced">{t("ruleDialog.tabAdvanced")}</TabsTrigger>
                </TabsList>

                {/* Basic Tab */}
                <TabsContent value="basic" className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="nat66-iface">
                      {isSource ? t("ruleDialog.outboundInterface") : t("ruleDialog.inboundInterface")}
                    </Label>
                    <InterfaceSelect
                      value={interfaceName}
                      onValueChange={setInterfaceName}
                      id="nat66-iface"
                      placeholder={tc("selectInterface")}
                      noneOption={{ label: tc("none"), value: "" }}
                    />
                  </div>

                  {isSource && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium" id="nat66-translation-type">{t("ruleDialog.translationType")}</p>
                      <RadioGroup aria-labelledby="nat66-translation-type" value={translationType} onValueChange={setTranslationType}>
                        {translationKeywords.map((keyword) => (
                          <div key={keyword} className="flex items-center space-x-2">
                            <RadioGroupItem value={keyword} id={`nat66-trans-${keyword}`} />
                            <Label htmlFor={`nat66-trans-${keyword}`}>
                              {keyword === NAT_MASQUERADE ? t("ruleDialog.masquerade") : keyword}
                            </Label>
                          </div>
                        ))}
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="address" id="nat66-trans-addr-radio" />
                          <Label htmlFor="nat66-trans-addr-radio">{t("ruleDialog.ipv6Address")}</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  )}

                  {translationType === "address" && (
                    <div className="space-y-2">
                      <Label htmlFor="nat66-trans-addr">
                        {t("ruleDialog.translationAddress")}
                      </Label>
                      <Input
                        id="nat66-trans-addr"
                        value={translationAddress}
                        onChange={(e) => setTranslationAddress(e.target.value)}
                        placeholder="fd02::1"
                        className="font-mono"
                      />
                    </div>
                  )}

                  {showPortFields && (
                    <div className="space-y-2">
                      <Label htmlFor="nat66-trans-port">{t("ruleDialog.translationPort")}</Label>
                      <Input
                        id="nat66-trans-port"
                        value={translationPort}
                        onChange={(e) => setTranslationPort(e.target.value)}
                        placeholder={t("ruleDialog.translationPortPlaceholder")}
                        className="font-mono"
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="nat66-protocol">{t("page.protocol")}</Label>
                    <NamedListSelect
                      id="nat66-protocol"
                      value={protocol}
                      names={protocols}
                      noneLabel={tc("defaultPlaceholder", { value: tc("shown.all") })}
                      onValueChange={setProtocol}
                    />
                  </div>
                </TabsContent>

                <TabsContent value="source" className="space-y-4">
                  {renderSide("source", source, setSource)}
                </TabsContent>

                <TabsContent value="destination" className="space-y-4">
                  {renderSide("destination", destination, setDestination)}
                </TabsContent>

                {/* Advanced Tab */}
                <TabsContent value="advanced" className="space-y-4">
                  <div className="space-y-4">
                    <p className="text-sm font-medium">{t("ruleDialog.ruleFlags")}</p>
                    <div className="space-y-2">
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="nat66-disable"
                          checked={disable}
                          onCheckedChange={(checked) => setDisable(checked === true)}
                        />
                        <Label htmlFor="nat66-disable" className="text-sm font-normal">
                          {t("ruleDialog.disableRule")}
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="nat66-exclude"
                          checked={exclude}
                          onCheckedChange={(checked) => setExclude(checked === true)}
                        />
                        <Label htmlFor="nat66-exclude" className="text-sm font-normal">
                          {t("ruleDialog.excludeFromNat")}
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="nat66-log"
                          checked={log}
                          onCheckedChange={(checked) => setLog(checked === true)}
                        />
                        <Label htmlFor="nat66-log" className="text-sm font-normal">
                          {t("ruleDialog.enableLogging")}
                        </Label>
                      </div>
                    </div>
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
              {saving ? (isEditing ? tc("saving") : tc("creating")) : (isEditing ? tc("save") : t("ruleDialog.createRule"))}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
