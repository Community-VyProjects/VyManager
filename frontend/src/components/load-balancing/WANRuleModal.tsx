"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { caughtMessage } from "@/lib/api-error";
import { descriptionIssue } from "@/lib/validators/description";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, Loader2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { wholeText } from "@/lib/validators/number-range";
import { lbService, WANRule, WANRuleInterface, WANInterfaceHealth, LBCapabilities } from "@/lib/api/load-balancing";
import { wanRuleIdTaken, wanRuleRangeProblem, weightWithoutInterface } from "@/lib/api/load-balancing-wan-ops";

// ============================================================================
// Form types
// ============================================================================

interface IfaceForm {
  interface: string;
  weight: string;
}

interface FormState {
  rule_id: string;
  description: string;
  inbound_interface: string;
  protocol: string;
  failover: boolean;
  per_packet_balancing: boolean;
  exclude: boolean;
  interfaces: IfaceForm[];
  limit_burst: string;
  limit_period: string;
  limit_rate: string;
  limit_threshold: string;
  source_address: string;
  source_port: string;
  source_address_group: string;
  source_network_group: string;
  source_domain_group: string;
  source_port_group: string;
  destination_address: string;
  destination_port: string;
  destination_address_group: string;
  destination_network_group: string;
  destination_domain_group: string;
  destination_port_group: string;
}

const emptyForm = (): FormState => ({
  rule_id: "", description: "", inbound_interface: "", protocol: "",
  failover: false, per_packet_balancing: false, exclude: false,
  interfaces: [{ interface: "", weight: "" }],
  limit_burst: "", limit_period: "", limit_rate: "", limit_threshold: "",
  source_address: "", source_port: "",
  source_address_group: "", source_network_group: "", source_domain_group: "", source_port_group: "",
  destination_address: "", destination_port: "",
  destination_address_group: "", destination_network_group: "", destination_domain_group: "", destination_port_group: "",
});

function ruleToForm(r: WANRule): FormState {
  return {
    rule_id: r.rule_id,
    description: r.description ?? "",
    inbound_interface: r.inbound_interface ?? "",
    protocol: r.protocol ?? "",
    failover: r.failover,
    per_packet_balancing: r.per_packet_balancing,
    exclude: r.exclude,
    interfaces: r.interfaces.length > 0
      ? r.interfaces.map((i) => ({ interface: i.interface, weight: i.weight ?? "" }))
      : [{ interface: "", weight: "" }],
    limit_burst: r.limit?.burst ?? "",
    limit_period: r.limit?.period ?? "",
    limit_rate: r.limit?.rate ?? "",
    limit_threshold: r.limit?.threshold ?? "",
    source_address: r.source?.address ?? "",
    source_port: r.source?.port ?? "",
    source_address_group: r.source?.group?.address_group ?? "",
    source_network_group: r.source?.group?.network_group ?? "",
    source_domain_group: r.source?.group?.domain_group ?? "",
    source_port_group: r.source?.group?.port_group ?? "",
    destination_address: r.destination?.address ?? "",
    destination_port: r.destination?.port ?? "",
    destination_address_group: r.destination?.group?.address_group ?? "",
    destination_network_group: r.destination?.group?.network_group ?? "",
    destination_domain_group: r.destination?.group?.domain_group ?? "",
    destination_port_group: r.destination?.group?.port_group ?? "",
  };
}

function formGroup(address: string, network: string, domain: string, port: string) {
  if (!address && !network && !domain && !port) return null;
  return {
    address_group: address || null,
    network_group: network || null,
    domain_group: domain || null,
    port_group: port || null,
  };
}

function formToRule(f: FormState): WANRule {
  const ifaces: WANRuleInterface[] = f.interfaces
    .filter((i) => i.interface.trim())
    .map((i) => ({ interface: i.interface.trim(), weight: i.weight || null }));

  const srcGroup = formGroup(
    f.source_address_group, f.source_network_group, f.source_domain_group, f.source_port_group,
  );
  const dstGroup = formGroup(
    f.destination_address_group, f.destination_network_group, f.destination_domain_group, f.destination_port_group,
  );
  const hasSrc = !!(f.source_address || f.source_port || srcGroup);
  const hasDst = !!(f.destination_address || f.destination_port || dstGroup);
  const hasLimit = !!(f.limit_burst || f.limit_period || f.limit_rate || f.limit_threshold);

  return {
    rule_id: f.rule_id.trim(),
    description: f.description || null,
    inbound_interface: f.inbound_interface || null,
    protocol: f.protocol || null,
    failover: f.failover,
    per_packet_balancing: f.per_packet_balancing,
    exclude: f.exclude,
    interfaces: ifaces,
    limit: hasLimit ? {
      burst: f.limit_burst || null,
      period: f.limit_period || null,
      rate: f.limit_rate || null,
      threshold: f.limit_threshold || null,
    } : null,
    source: hasSrc ? {
      address: f.source_address || null,
      port: f.source_port || null,
      group: srcGroup,
    } : null,
    destination: hasDst ? {
      address: f.destination_address || null,
      port: f.destination_port || null,
      group: dstGroup,
    } : null,
  };
}

const RANGE_LABELS = {
  rule_id: "ruleModal.ruleId",
  weight: "ruleModal.weight",
  burst: "ruleModal.burst",
  rate: "ruleModal.rate",
} as const;

// ============================================================================
// Props
// ============================================================================

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rule?: WANRule | null;
  /** The configured rule numbers, which a new rule may not reuse. */
  existingIds: string[];
  interfaceHealth: WANInterfaceHealth[];
  capabilities: LBCapabilities | null;
  onSuccess: () => void;
}

// ============================================================================
// Component
// ============================================================================

export function WANRuleModal({ open, onOpenChange, rule, existingIds, interfaceHealth, capabilities, onSuccess }: Props) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const isEdit = !!rule;
  const groupsSupported = capabilities?.features.wan_rule_groups?.supported === true;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchOpen, setMatchOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(rule ? ruleToForm(rule) : emptyForm());
      setError(null);
      setMatchOpen(false);
    }
  }, [open, rule]);

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  const setIface = <K extends keyof IfaceForm>(idx: number, key: K, val: IfaceForm[K]) =>
    setForm((f) => {
      const interfaces = [...f.interfaces];
      interfaces[idx] = { ...interfaces[idx], [key]: val };
      return { ...f, interfaces };
    });

  const addIface = () =>
    setForm((f) => ({ ...f, interfaces: [...f.interfaces, { interface: "", weight: "" }] }));

  const removeIface = (idx: number) =>
    setForm((f) => ({ ...f, interfaces: f.interfaces.filter((_, i) => i !== idx) }));

  const handleSubmit = async () => {
    if (!form.rule_id.trim()) { setError(t("ruleModal.ruleIdRequired")); return; }
    if (form.interfaces.filter((i) => i.interface.trim()).length === 0 && !form.exclude) {
      setError(t("ruleModal.interfaceRequired")); return;
    }
    const loose = weightWithoutInterface(form.interfaces);
    if (loose) {
      setError(tc("rowError", { name: `${t("ruleModal.weight")} ${loose}`, error: tc("interfaceNameRequired") }));
      return;
    }
    const described = descriptionIssue(form.description);
    if (described) {
      setError(tc(described.problem, described.params));
      return;
    }
    const data = formToRule(form);
    const problem = wanRuleRangeProblem(rule ?? null, data, capabilities?.ranges);
    if (problem?.problem === "capabilitiesMissing") {
      setError(tc("capabilitiesMissing"));
      return;
    }
    if (problem) {
      const label = t(RANGE_LABELS[problem.field]);
      setError(tc("rangeError", { field: problem.interface ? `${problem.interface}: ${label}` : label, ...problem.params }));
      return;
    }
    if (!rule && wanRuleIdTaken(data.rule_id, existingIds)) {
      setError(tc("alreadyConfigured", { name: `${t("ruleModal.ruleId")} ${wholeText(data.rule_id)}` }));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (isEdit && rule) {
        await lbService.updateWANRule(rule, data);
      } else {
        await lbService.createWANRule(data);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  // Outbound interfaces only take effect when they have interface-health.
  const healthInterfaceOptions = interfaceHealth.map((i) => ({ name: i.interface, type: "", description: null }));

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || !loading) onOpenChange(next); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("ruleModal.editTitle") : t("ruleModal.addTitle")}</DialogTitle>
          <DialogDescription>
            {t("ruleModal.description")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="min-w-0">
          <div className="space-y-4 py-2">
            {/* Basic */}
            <div className="grid grid-cols-2 gap-4">
              <NumberField
                id="wan-rule-id"
                className="space-y-1.5"
                label={t("ruleModal.ruleId")}
                required
                value={form.rule_id}
                onChange={(value) => set("rule_id", value)}
                range={capabilities?.ranges.wan_rule_id}
                placeholder="10"
                disabled={isEdit}
              />
              <div className="space-y-1.5">
                <Label>{tc("description")}</Label>
                <Input
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder={tc("optionalDescription")}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>{t("ruleModal.inboundInterface")}</Label>
                <InterfaceSelect
                  disabled={loading}
                  value={form.inbound_interface}
                  onValueChange={(v) => set("inbound_interface", v)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("ruleModal.protocol")}</Label>
                <Select
                  disabled={loading}
                  value={form.protocol || "_any"}
                  onValueChange={(v) => set("protocol", v === "_any" ? "" : v)}
                >
                  <SelectTrigger><SelectValue placeholder={t("ruleModal.any")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_any">{t("ruleModal.any")}</SelectItem>
                    <SelectItem value="tcp">TCP</SelectItem>
                    <SelectItem value="udp">UDP</SelectItem>
                    <SelectItem value="tcp_udp">TCP + UDP</SelectItem>
                    <SelectItem value="icmp">ICMP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Flags */}
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={form.failover} onCheckedChange={(c) => set("failover", !!c)} />
                {t("ruleModal.failoverMode")}
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={form.per_packet_balancing}
                  onCheckedChange={(c) => set("per_packet_balancing", !!c)}
                />
                {t("ruleModal.perPacketBalancing")}
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={form.exclude} onCheckedChange={(c) => set("exclude", !!c)} />
                {t("ruleModal.exclude")}
              </label>
            </div>

            <Separator />

            {/* Outbound Interfaces */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">{t("outboundInterfaces")}</Label>
                <Button type="button" variant="outline" size="sm" onClick={addIface}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {tc("add")}
                </Button>
              </div>

              {form.interfaces.map((iface, idx) => (
                <div key={idx} className="flex items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">{t("interface")}</Label>
                    <InterfaceSelect
                      disabled={loading}
                      className="h-8 text-sm"
                      value={iface.interface}
                      onValueChange={(v) => setIface(idx, "interface", v)}
                      interfaces={healthInterfaceOptions}
                    />
                  </div>
                  <NumberField
                    id={`wan-rule-weight-${idx}`}
                    className="w-20 space-y-1"
                    labelClassName="text-xs"
                    inputClassName="h-8 text-sm"
                    label={t("ruleModal.weight")}
                    value={iface.weight}
                    onChange={(value) => setIface(idx, "weight", value)}
                    range={capabilities?.ranges.wan_weight}
                    placeholder="1"
                  />
                  {form.interfaces.length > 1 && (
                    <Button
                      type="button" variant="ghost" size="sm"
                      className="h-8 w-8 p-0 text-destructive hover:text-destructive mb-0"
                      onClick={() => removeIface(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <Separator />

            <div className="space-y-3">
              <Label className="text-sm font-semibold">{t("ruleModal.rateLimit")}</Label>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  id="wan-rule-burst"
                  className="space-y-1.5"
                  labelClassName="text-sm"
                  label={t("ruleModal.burst")}
                  value={form.limit_burst}
                  onChange={(value) => set("limit_burst", value)}
                  range={capabilities?.ranges.wan_burst}
                  placeholder={tc("optional")}
                />
                <div className="space-y-1.5">
                  <Label className="text-sm">{t("ruleModal.period")}</Label>
                  <Input
                    value={form.limit_period}
                    onChange={(e) => set("limit_period", e.target.value)}
                    placeholder={tc("optional")}
                  />
                </div>
                <NumberField
                  id="wan-rule-rate"
                  className="space-y-1.5"
                  labelClassName="text-sm"
                  label={t("ruleModal.rate")}
                  value={form.limit_rate}
                  onChange={(value) => set("limit_rate", value)}
                  range={capabilities?.ranges.wan_rate}
                  placeholder={tc("optional")}
                />
                <div className="space-y-1.5">
                  <Label className="text-sm">{t("ruleModal.threshold")}</Label>
                  <Input
                    value={form.limit_threshold}
                    onChange={(e) => set("limit_threshold", e.target.value)}
                    placeholder={tc("optional")}
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Match criteria */}
            <Collapsible open={matchOpen} onOpenChange={setMatchOpen}>
              <CollapsibleTrigger className="flex w-full items-center justify-between py-1 text-sm font-semibold hover:text-foreground text-muted-foreground transition-colors">
                {t("ruleModal.matchCriteria")}
                <ChevronDown className={cn("h-4 w-4 transition-transform", matchOpen && "rotate-180")} />
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 pt-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("ruleModal.source")}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-sm">{t("ruleModal.addressNetwork")}</Label>
                    <Input
                      value={form.source_address}
                      onChange={(e) => set("source_address", e.target.value)}
                      placeholder="192.168.1.0/24"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">{tc("port")}</Label>
                    <Input
                      value={form.source_port}
                      onChange={(e) => set("source_port", e.target.value)}
                      placeholder="1024-65535"
                    />
                  </div>
                </div>
                {groupsSupported && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.addressGroup")}</Label>
                      <Input
                        value={form.source_address_group}
                        onChange={(e) => set("source_address_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.networkGroup")}</Label>
                      <Input
                        value={form.source_network_group}
                        onChange={(e) => set("source_network_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.domainGroup")}</Label>
                      <Input
                        value={form.source_domain_group}
                        onChange={(e) => set("source_domain_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.portGroup")}</Label>
                      <Input
                        value={form.source_port_group}
                        onChange={(e) => set("source_port_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                  </div>
                )}

                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide pt-1">{t("ruleModal.destination")}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-sm">{t("ruleModal.addressNetwork")}</Label>
                    <Input
                      value={form.destination_address}
                      onChange={(e) => set("destination_address", e.target.value)}
                      placeholder="0.0.0.0/0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">{tc("port")}</Label>
                    <Input
                      value={form.destination_port}
                      onChange={(e) => set("destination_port", e.target.value)}
                      placeholder="80,443"
                    />
                  </div>
                </div>
                {groupsSupported && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.addressGroup")}</Label>
                      <Input
                        value={form.destination_address_group}
                        onChange={(e) => set("destination_address_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.networkGroup")}</Label>
                      <Input
                        value={form.destination_network_group}
                        onChange={(e) => set("destination_network_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.domainGroup")}</Label>
                      <Input
                        value={form.destination_domain_group}
                        onChange={(e) => set("destination_domain_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">{t("ruleModal.portGroup")}</Label>
                      <Input
                        value={form.destination_port_group}
                        onChange={(e) => set("destination_port_group", e.target.value)}
                        placeholder={t("ruleModal.groupName")}
                      />
                    </div>
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("ruleModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
