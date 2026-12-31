"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { listedNames } from "@/lib/named-list-select-options";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { AdjustMssField } from "@/components/interfaces/AdjustMssField";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import { KeywordValueField } from "@/components/interfaces/KeywordValueField";
import { Loader2, Waypoints } from "lucide-react";
import { tunnelService, type TunnelInterface, type TunnelCapabilities } from "@/lib/api/tunnel";
import {
  ENCAPLIMIT_NONE,
  NO_DRAFTS,
  TCLASS_BOUNDS,
  tunnelControls,
  tunnelDefault,
  tunnelForm,
  tunnelIpv6Endpoints,
  tunnelProblem,
  tunnelRemoteOptional,
  tunnelValues,
  withDrafts,
  type TunnelDrafts,
  type TunnelForm,
  type TunnelProblem,
  type TunnelProblemKey,
  valueKey,
} from "@/lib/api/tunnel-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import { FLOWLABEL_BOUNDS, FLOWLABEL_INHERIT } from "@/lib/validators/flowlabel";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import { isFieldRange } from "@/lib/save-issue";

type TunnelTab = "general" | "addresses" | "parameters" | "ip" | "ipv6" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<TunnelProblemKey, TunnelTab> = {
  capabilitiesMissing: "general",
  nameRequired: "general",
  namePattern: "general",
  nameExists: "general",
  encapsulationRequired: "general",
  sourceRequired: "general",
  sourceAddressRequired: "general",
  sourceAddressInvalid: "general",
  remoteRequired: "general",
  remoteInvalid: "general",
  endpointsInUse: "general",
  descriptionQuote: "general",
  descriptionTooLong: "general",
  descriptionMultiline: "general",
  mtuRange: "general",
  addressInvalid: "addresses",
  eui64Invalid: "addresses",
  mtuNeedsIpv6Off: "general",
  tosRange: "parameters",
  ttlRange: "parameters",
  keyRange: "parameters",
  keyRequired: "parameters",
  anySourceNeedsKey: "parameters",
  noPmtuDiscoveryNeedsTtl: "parameters",
  ignoreDfNeedsNoPmtuDiscovery: "parameters",
  encaplimitInvalid: "parameters",
  hoplimitRange: "parameters",
  flowlabelInvalid: "parameters",
  tclassInvalid: "parameters",
  erspanIndexRange: "parameters",
  erspanHwIdRange: "parameters",
  erspanVersion1Fields: "parameters",
  erspanVersion2NeedsDirection: "parameters",
  sixrdPrefixInvalid: "parameters",
  sixrdRelayPrefixInvalid: "parameters",
  ipAdjustMssInvalid: "ip",
  arpCacheTimeoutRange: "ip",
  ipv6AdjustMssInvalid: "ipv6",
  baseReachableTimeRange: "ipv6",
  dadTransmitsRange: "ipv6",
  mirrorSelf: "advanced",
  mirrorWithRedirect: "advanced",
};

interface TunnelModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: TunnelCapabilities | null;
  /** The other configured tunnels (all of them on create). */
  others: TunnelInterface[];
  existing?: TunnelInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function TunnelModal({ open, onOpenChange, onSuccess, capabilities, others, existing }: TunnelModalProps) {
  const t = useTranslations("tunnel");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const rangeLabels = {
    mtuRange: "MTU",
    tosRange: "TOS",
    ttlRange: "TTL",
    keyRange: t("parameters.key"),
    hoplimitRange: t("parameters.hopLimit"),
    arpCacheTimeoutRange: t("ip.arpCacheTimeout"),
    baseReachableTimeRange: t("ipv6.baseReachableTime"),
    dadTransmitsRange: t("ipv6.dadTransmitCount"),
  };
  /** Fields of the ERSPAN section, whose own labels do not name it. */
  const erspanLabels = {
    erspanIndexRange: t("parameters.index"),
    erspanHwIdRange: t("parameters.hardwareId"),
  };
  const list = useProblemLists();
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<TunnelForm>(() => tunnelForm(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<TunnelDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<TunnelTab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // A tunnel cannot use itself as its source or mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const shown = tunnelControls(form.encapsulation);
  const ipv6Endpoints = tunnelIpv6Endpoints(form.encapsulation);
  const remoteRequired = !!form.encapsulation && !tunnelRemoteOptional(form.encapsulation);

  const update = (patch: Partial<TunnelForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: TunnelProblem) => {
    if (isDescriptionProblem(p.problem) || isMirrorProblem(p.problem)) return tc(p.problem, p.params);
    if (p.problem === "nameRequired") return tc("interfaceNameRequired");
    if (p.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (p.problem === "ipAdjustMssInvalid" || p.problem === "ipv6AdjustMssInvalid") {
      return te(`errors.${p.problem}`, { ...p.params, ...list(p.lists) });
    }
    if (isFieldRange(erspanLabels, p.problem)) {
      const error = tc("rangeError", { field: erspanLabels[p.problem], ...p.params });
      return tc("rowError", { name: t("parameters.erspan"), error });
    }
    if (isFieldRange(rangeLabels, p.problem)) return tc("rangeError", { field: rangeLabels[p.problem], ...p.params });
    return t(`modal.errors.${p.problem}`, { ...p.params, ...list(p.lists) });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = tunnelProblem(original, saved, capabilities, { others });
    if (issue) {
      setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await tunnelService.updateInterface(original, saved);
      else await tunnelService.createInterface(saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const none = { label: tc("none"), value: "" };
  const sourceValidationLabels = { strict: t("ip.strict"), loose: t("ip.loose"), disable: t("ip.disable") };
  const acceptDadLabels = { "0": t("ipv6.acceptDad0"), "1": t("ipv6.acceptDad1"), "2": t("ipv6.acceptDad2") };
  const directionLabels = { ingress: t("parameters.ingress"), egress: t("parameters.egress") };
  const ranges = capabilities?.ranges;
  /** The served bounds; nothing until capabilities load. */
  const rangeText = (range: NumberRange | undefined) => range && tc("rangePlaceholder", { min: range.min, max: range.max });
  const defaultText = (value: string) => (value ? tc("defaultPlaceholder", { value }) : undefined);
  const endpointExample = ipv6Endpoints ? "2001:db8::1" : "192.0.2.1";

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range: NumberRange | undefined,
    opts: { placeholder?: string } = {},
  ) => (
    <NumberField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      range={range}
      placeholder={opts.placeholder}
    />
  );

  const checkField = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Waypoints className="h-5 w-5" />
              {isEdit ? t("modal.editTitle") : t("modal.createTitle")}
            </DialogTitle>
            <DialogDescription>
              {isEdit ? (
                t.rich("modal.editDescription", {
                  name: existing.name,
                  code: (chunks) => (
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">
                      {chunks}
                    </code>
                  ),
                })
              ) : (
                t("modal.createDescription")
              )}
            </DialogDescription>
          </DialogHeader>

          <Tabs value={tab} onValueChange={(v) => setTab(v as TunnelTab)} className="mt-4">
            <TabsList className="grid w-full grid-cols-6">
              <TabsTrigger value="general">{t("tabs.general")}</TabsTrigger>
              <TabsTrigger value="addresses">{t("tabs.addresses")}</TabsTrigger>
              <TabsTrigger value="parameters">{t("tabs.parameters")}</TabsTrigger>
              <TabsTrigger value="ip">{t("tabs.ipSettings")}</TabsTrigger>
              <TabsTrigger value="ipv6">{t("tabs.ipv6Settings")}</TabsTrigger>
              <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tunnel-name">{t("general.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
                  <Input
                    id="tunnel-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="tun0"
                    disabled={lockedName.disabled}
                    className={lockedName.disabled ? "bg-muted" : undefined}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tunnel-encapsulation">{t("general.encapsulation")} <span className="text-destructive">*</span></Label>
                  <Select value={form.encapsulation} onValueChange={(encapsulation) => update({ encapsulation })}>
                    <SelectTrigger id="tunnel-encapsulation" className="font-mono">
                      <SelectValue placeholder={t("general.selectEncapsulation")} />
                    </SelectTrigger>
                    <SelectContent>
                      {listedNames(tunnelValues(capabilities, "encapsulation"), form.encapsulation).map((value) => (
                        <SelectItem key={value} value={value} className="font-mono">{value}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tunnel-sourceAddress">{tc("sourceAddress")}</Label>
                  <Input
                    id="tunnel-sourceAddress"
                    value={form.source_address}
                    onChange={(e) => update({ source_address: e.target.value })}
                    placeholder={endpointExample}
                  />
                </div>
                {shown.sourceInterface && (
                  <div className="space-y-2">
                    <Label htmlFor="tunnel-sourceInterface">{tc("sourceInterface")}</Label>
                    <InterfaceSelect
                      id="tunnel-sourceInterface"
                      value={form.source_interface}
                      onValueChange={(source_interface) => update({ source_interface })}
                      filter={notSelf}
                      noneOption={none}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="tunnel-remote">{t("general.remoteAddress")} {remoteRequired ? <span className="text-destructive">*</span> : null}</Label>
                <Input
                  id="tunnel-remote"
                  value={form.remote}
                  onChange={(e) => update({ remote: e.target.value })}
                  placeholder={endpointExample}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tunnel-description">{tc("description")}</Label>
                <Input
                  id="tunnel-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX_BYTES}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("tunnel-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), ranges?.mtu, {
                  placeholder: defaultText(tunnelDefault(capabilities, "mtu")),
                })}
                <div className="space-y-2">
                  <Label htmlFor="tunnel-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="tunnel-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>
              </div>

              <div className="space-y-3">
                {checkField("tunnel-disable", t("general.disableInterface"), form.disable, (disable) => update({ disable }))}
                {checkField("tunnel-disableLinkDetect", t("general.disableLinkDetect"), form.disable_link_detect,
                  (disable_link_detect) => update({ disable_link_detect }))}
                {checkField("tunnel-enableMulticast", t("general.enableMulticast"), form.enable_multicast,
                  (enable_multicast) => update({ enable_multicast }))}
              </div>
            </TabsContent>

            {/* Addresses Tab */}
            <TabsContent value="addresses" className="space-y-4 mt-4">
              <MultiValueInput
                id="tunnel-addresses"
                label={t("addresses.ipAddresses")}
                values={form.addresses}
                onChange={(addresses) => update({ addresses })}
                draft={drafts.addresses}
                onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
                compareKey={valueKey}
                placeholder="192.0.2.1/30"
                addLabel={tc("addValue", { label: t("addresses.ipAddresses") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              <MultiValueInput
                id="tunnel-eui64"
                label={t("addresses.eui64Prefixes")}
                values={form.ipv6_address_eui64}
                onChange={(ipv6_address_eui64) => update({ ipv6_address_eui64 })}
                draft={drafts.ipv6_address_eui64}
                onDraftChange={(ipv6_address_eui64) => setDrafts((d) => ({ ...d, ipv6_address_eui64 }))}
                compareKey={valueKey}
                placeholder="2001:db8::/64"
                addLabel={tc("addValue", { label: t("addresses.eui64Prefixes") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              {checkField(
                "tunnel-autoconf",
                t("addresses.autoconf"),
                form.ipv6_address_autoconf,
                (ipv6_address_autoconf) => update({ ipv6_address_autoconf }),
              )}
              {checkField(
                "tunnel-noDefaultLinkLocal",
                t("addresses.noDefaultLinkLocal"),
                form.ipv6_address_no_default_link_local,
                (ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local }),
              )}
            </TabsContent>

            {/* Parameters Tab */}
            <TabsContent value="parameters" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                {numberField("tunnel-tos", "TOS", form.parameters_ip_tos,
                  (parameters_ip_tos) => update({ parameters_ip_tos }), ranges?.parameters_ip_tos)}
                {numberField("tunnel-ttl", "TTL", form.parameters_ip_ttl,
                  (parameters_ip_ttl) => update({ parameters_ip_ttl }), ranges?.parameters_ip_ttl, {
                    placeholder: defaultText(tunnelDefault(capabilities, "parameters_ip_ttl")),
                  })}
                {shown.key &&
                  numberField("tunnel-key", t("parameters.key"), form.parameters_ip_key,
                    (parameters_ip_key) => update({ parameters_ip_key }), ranges?.parameters_ip_key)}
              </div>

              {(shown.noPmtuDiscovery || shown.ignoreDf) && (
                <div className="space-y-3">
                  {shown.noPmtuDiscovery &&
                    checkField("tunnel-noPmtuDiscovery", t("parameters.noPmtuDiscovery"),
                      form.parameters_ip_no_pmtu_discovery,
                      (parameters_ip_no_pmtu_discovery) => update({ parameters_ip_no_pmtu_discovery }))}
                  {shown.ignoreDf &&
                    checkField("tunnel-ignoreDf", t("parameters.ignoreDf"), form.parameters_ip_ignore_df,
                      (parameters_ip_ignore_df) => update({ parameters_ip_ignore_df }))}
                </div>
              )}

              {shown.erspan && (
                <div className="space-y-3" role="group" aria-labelledby="tunnel-erspanTitle">
                  <h4 id="tunnel-erspanTitle" className="text-sm font-medium text-foreground">{t("parameters.erspan")}</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="tunnel-erspanVersion">{t("parameters.version")}</Label>
                      <NamedListSelect
                        id="tunnel-erspanVersion"
                        value={form.parameters_erspan_version}
                        names={tunnelValues(capabilities, "erspan_version")}
                        noneLabel={defaultText(tunnelDefault(capabilities, "parameters_erspan_version")) ?? tc("default")}
                        onValueChange={(parameters_erspan_version) => update({ parameters_erspan_version })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="tunnel-erspanDirection">{t("parameters.direction")}</Label>
                      <NamedListSelect
                        id="tunnel-erspanDirection"
                        value={form.parameters_erspan_direction}
                        names={tunnelValues(capabilities, "erspan_direction")}
                        labels={directionLabels}
                        onValueChange={(parameters_erspan_direction) => update({ parameters_erspan_direction })}
                      />
                    </div>
                    {numberField("tunnel-erspanHwId", t("parameters.hardwareId"), form.parameters_erspan_hw_id,
                      (parameters_erspan_hw_id) => update({ parameters_erspan_hw_id }), ranges?.parameters_erspan_hw_id)}
                    {numberField("tunnel-erspanIndex", t("parameters.index"), form.parameters_erspan_index,
                      (parameters_erspan_index) => update({ parameters_erspan_index }), ranges?.parameters_erspan_index)}
                  </div>
                </div>
              )}

              {shown.ipv6Parameters && (
                <div className="space-y-3" role="group" aria-labelledby="tunnel-ipv6ParametersTitle">
                  <h4 id="tunnel-ipv6ParametersTitle" className="text-sm font-medium text-foreground">
                    {t("parameters.ipv6")}
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <KeywordValueField
                      id="tunnel-encaplimit"
                      label={t("parameters.encapLimit")}
                      keywords={tunnelValues(capabilities, "encaplimit_keywords").map((k) => ({
                        value: k,
                        label: k === ENCAPLIMIT_NONE ? t("parameters.encapLimitNone") : k,
                      }))}
                      labels={{
                        none: defaultText(tunnelDefault(capabilities, "parameters_ipv6_encaplimit")) ?? tc("default"),
                        custom: t("parameters.encapLimitCustom"),
                      }}
                      placeholder={rangeText(ranges?.parameters_ipv6_encaplimit)}
                      value={form.parameters_ipv6_encaplimit}
                      onChange={(parameters_ipv6_encaplimit) => update({ parameters_ipv6_encaplimit })}
                      inputMode="numeric"
                    />
                    {numberField("tunnel-hoplimit", t("parameters.hopLimit"), form.parameters_ipv6_hoplimit,
                      (parameters_ipv6_hoplimit) => update({ parameters_ipv6_hoplimit }), ranges?.parameters_ipv6_hoplimit, {
                        placeholder: defaultText(tunnelDefault(capabilities, "parameters_ipv6_hoplimit")),
                      })}
                    <KeywordValueField
                      id="tunnel-flowlabel"
                      label={t("parameters.flowLabel")}
                      keywords={tunnelValues(capabilities, "flowlabel_keywords").map((k) => ({
                        value: k,
                        label: k === FLOWLABEL_INHERIT ? t("parameters.flowLabelInherit") : k,
                      }))}
                      labels={{
                        none: tc("none"),
                        custom: t("parameters.flowLabelCustom"),
                      }}
                      placeholder={tc("rangePlaceholder", FLOWLABEL_BOUNDS)}
                      value={form.parameters_ipv6_flowlabel}
                      onChange={(parameters_ipv6_flowlabel) => update({ parameters_ipv6_flowlabel })}
                      inputClassName="font-mono"
                    />
                    <div className="space-y-2">
                      <Label htmlFor="tunnel-tclass">{t("parameters.trafficClass")}</Label>
                      <Input
                        id="tunnel-tclass"
                        value={form.parameters_ipv6_tclass}
                        onChange={(e) => update({ parameters_ipv6_tclass: e.target.value })}
                        placeholder={tc("rangePlaceholder", TCLASS_BOUNDS)}
                        className="font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {shown.sixrd && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="tunnel-sixrdPrefix">{t("parameters.sixrdPrefix")}</Label>
                    <Input
                      id="tunnel-sixrdPrefix"
                      value={form.sixrd_prefix}
                      onChange={(e) => update({ sixrd_prefix: e.target.value })}
                      placeholder="2001:db8::/32"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="tunnel-sixrdRelayPrefix">{t("parameters.sixrdRelayPrefix")}</Label>
                    <Input
                      id="tunnel-sixrdRelayPrefix"
                      value={form.sixrd_relay_prefix}
                      onChange={(e) => update({ sixrd_relay_prefix: e.target.value })}
                      placeholder="192.0.2.0/24"
                    />
                  </div>
                </div>
              )}
            </TabsContent>

            {/* IP Settings Tab */}
            <TabsContent value="ip" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="tunnel-ipAdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ip_adjust_mss}
                  onChange={(ip_adjust_mss) => update({ ip_adjust_mss })}
                />
                {numberField(
                  "tunnel-ipArpCacheTimeout",
                  t("ip.arpCacheTimeout"),
                  form.ip_arp_cache_timeout,
                  (ip_arp_cache_timeout) => update({ ip_arp_cache_timeout }),
                  ranges?.arp_cache_timeout,
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="tunnel-ipSourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="tunnel-ipSourceValidation"
                  value={form.ip_source_validation}
                  names={tunnelValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>

              <div className="space-y-3">
                {checkField("tunnel-ipDisableArpFilter", t("ip.disableArpFilter"), form.ip_disable_arp_filter,
                  (ip_disable_arp_filter) => update({ ip_disable_arp_filter }))}
                {checkField("tunnel-ipDisableForwarding", t("ip.disableIpv4Forwarding"), form.ip_disable_forwarding,
                  (ip_disable_forwarding) => update({ ip_disable_forwarding }))}
                {checkField("tunnel-ipEnableArpAccept", t("ip.enableArpAccept"), form.ip_enable_arp_accept,
                  (ip_enable_arp_accept) => update({ ip_enable_arp_accept }))}
                {checkField("tunnel-ipEnableArpAnnounce", t("ip.enableArpAnnounce"), form.ip_enable_arp_announce,
                  (ip_enable_arp_announce) => update({ ip_enable_arp_announce }))}
                {checkField("tunnel-ipEnableArpIgnore", t("ip.enableArpIgnore"), form.ip_enable_arp_ignore,
                  (ip_enable_arp_ignore) => update({ ip_enable_arp_ignore }))}
                {checkField("tunnel-ipEnableDirectedBroadcast", t("ip.enableDirectedBroadcast"),
                  form.ip_enable_directed_broadcast,
                  (ip_enable_directed_broadcast) => update({ ip_enable_directed_broadcast }))}
                {checkField("tunnel-ipEnableProxyArp", t("ip.enableProxyArp"), form.ip_enable_proxy_arp,
                  (ip_enable_proxy_arp) => update({ ip_enable_proxy_arp }))}
                {checkField("tunnel-ipProxyArpPvlan", t("ip.proxyArpPvlan"), form.ip_proxy_arp_pvlan,
                  (ip_proxy_arp_pvlan) => update({ ip_proxy_arp_pvlan }))}
              </div>
            </TabsContent>

            {/* IPv6 Settings Tab */}
            <TabsContent value="ipv6" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="tunnel-ipv6AcceptDad">{t("ipv6.acceptDad")}</Label>
                <NamedListSelect
                  id="tunnel-ipv6AcceptDad"
                  value={form.ipv6_accept_dad}
                  names={tunnelValues(capabilities, "ipv6_accept_dad")}
                  labels={acceptDadLabels}
                  noneLabel={tc("default")}
                  onValueChange={(ipv6_accept_dad) => update({ ipv6_accept_dad })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="tunnel-ipv6AdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ipv6_adjust_mss}
                  onChange={(ipv6_adjust_mss) => update({ ipv6_adjust_mss })}
                />
                {numberField(
                  "tunnel-ipv6BaseReachableTime",
                  t("ipv6.baseReachableTime"),
                  form.ipv6_base_reachable_time,
                  (ipv6_base_reachable_time) => update({ ipv6_base_reachable_time }),
                  ranges?.base_reachable_time,
                )}
              </div>

              {numberField(
                "tunnel-ipv6DupAddrDetectTransmits",
                t("ipv6.dadTransmitCount"),
                form.ipv6_dup_addr_detect_transmits,
                (ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits }),
                ranges?.dup_addr_detect_transmits,
              )}

              <div className="space-y-2">
                <Label htmlFor="tunnel-ipv6SourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="tunnel-ipv6SourceValidation"
                  value={form.ipv6_source_validation}
                  names={tunnelValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ipv6_source_validation) => update({ ipv6_source_validation })}
                />
              </div>

              {checkField("tunnel-ipv6DisableForwarding", t("ipv6.disableIpv6Forwarding"), form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }))}
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("advanced.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="tunnel-mirrorIngress">{t("advanced.mirrorIngress")}</Label>
                  <InterfaceSelect
                    id="tunnel-mirrorIngress"
                    value={form.mirror_ingress}
                    onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tunnel-mirrorEgress">{t("advanced.mirrorEgress")}</Label>
                  <InterfaceSelect
                    id="tunnel-mirrorEgress"
                    value={form.mirror_egress}
                    onValueChange={(mirror_egress) => update({ mirror_egress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tunnel-redirect">{t("advanced.redirectTo")}</Label>
                  <InterfaceSelect
                    id="tunnel-redirect"
                    value={form.redirect}
                    onValueChange={(redirect) => update({ redirect })}
                    noneOption={none}
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>

          <div className="mt-4 empty:hidden">
            <FormErrorLine message={error} />
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                t("modal.createInterface")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
