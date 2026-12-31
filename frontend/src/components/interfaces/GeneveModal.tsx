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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { AdjustMssField } from "@/components/interfaces/AdjustMssField";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import { Layers, Loader2 } from "lucide-react";
import { geneveService, type GeneveInterface, type GeneveCapabilities } from "@/lib/api/geneve";
import {
  NO_DRAFTS,
  geneveForm,
  geneveProblem,
  geneveSupports,
  geneveDefault,
  geneveValues,
  withDrafts,
  type GeneveDrafts,
  type GeneveForm,
  type GeneveProblem,
  type GeneveProblemKey,
} from "@/lib/api/geneve-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import { isFieldRange } from "@/lib/save-issue";

type GeneveTab = "general" | "addresses" | "ip" | "ipv6" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<GeneveProblemKey, GeneveTab> = {
  capabilitiesMissing: "general",
  nameRequired: "general",
  namePattern: "general",
  nameExists: "general",
  descriptionQuote: "general",
  descriptionTooLong: "general",
  descriptionMultiline: "general",
  remoteRequired: "general",
  remoteInvalid: "general",
  vniRequired: "general",
  vniRange: "general",
  portRange: "general",
  mtuRange: "general",
  macInvalid: "general",
  bridgeMemberVrf: "general",
  addressInvalid: "addresses",
  bridgeMemberAddress: "addresses",
  eui64Invalid: "addresses",
  interfaceIdentifierInvalid: "addresses",
  mtuNeedsIpv6Off: "general",
  ipAdjustMssInvalid: "ip",
  arpCacheTimeoutRange: "ip",
  ipv6AdjustMssInvalid: "ipv6",
  baseReachableTimeRange: "ipv6",
  dadTransmitsRange: "ipv6",
  tosRange: "advanced",
  ttlRange: "advanced",
  flowlabelInvalid: "advanced",
  flowlabelNeedsIpv6Remote: "advanced",
  innerprotoWithNoLinkLocal: "advanced",
  mirrorSelf: "advanced",
  mirrorWithRedirect: "advanced",
};

interface GeneveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: GeneveCapabilities | null;
  /** The other configured GENEVE interfaces (all of them on create). */
  others: GeneveInterface[];
  /** True when the edited interface is a bridge member (false on create). */
  bridgeMember: boolean;
  existing?: GeneveInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function GeneveModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  others,
  bridgeMember,
  existing,
}: GeneveModalProps) {
  const t = useTranslations("geneve");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const rangeLabels = {
    vniRange: "VNI",
    portRange: tc("port"),
    mtuRange: "MTU",
    tosRange: "TOS",
    ttlRange: "TTL",
    arpCacheTimeoutRange: t("ip.arpCacheTimeout"),
    baseReachableTimeRange: t("ipv6.baseReachableTime"),
    dadTransmitsRange: t("ipv6.dadTransmitCount"),
  };
  const list = useProblemLists();
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<GeneveForm>(() => geneveForm(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<GeneveDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<GeneveTab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // An interface cannot mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<GeneveForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: GeneveProblem) => {
    if (isDescriptionProblem(p.problem) || isMirrorProblem(p.problem)) return tc(p.problem, p.params);
    if (p.problem === "nameRequired") return tc("interfaceNameRequired");
    if (p.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (p.problem === "ipAdjustMssInvalid" || p.problem === "ipv6AdjustMssInvalid") {
      return te(`errors.${p.problem}`, { ...p.params, ...list(p.lists) });
    }
    if (isFieldRange(rangeLabels, p.problem)) return tc("rangeError", { field: rangeLabels[p.problem], ...p.params });
    return t(`modal.errors.${p.problem}`, p.params);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = geneveProblem(original, saved, capabilities, { others, bridgeMember });
    if (issue) {
      setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await geneveService.updateInterface(original, saved, capabilities);
      else await geneveService.createInterface(saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const identifierSupported = geneveSupports(capabilities, "ipv6_address_interface_identifier");
  const none = { label: tc("none"), value: "" };
  const sourceValidationLabels = { strict: t("ip.strict"), loose: t("ip.loose"), disable: t("ip.disable") };
  const dfLabels = { set: t("advanced.dfSet"), unset: t("advanced.dfUnset"), inherit: t("advanced.dfInherit") };
  const acceptDadLabels = { "0": t("ipv6.acceptDad0"), "1": t("ipv6.acceptDad1"), "2": t("ipv6.acceptDad2") };
  const ranges = capabilities?.ranges;
  const defaultPort = geneveDefault(capabilities, "port");

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range: NumberRange | undefined,
    opts: { required?: boolean; placeholder?: string } = {},
  ) => (
    <NumberField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      range={range}
      placeholder={opts.placeholder}
      required={opts.required}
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
              <Layers className="h-5 w-5" />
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

          <Tabs value={tab} onValueChange={(v) => setTab(v as GeneveTab)} className="mt-4">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="general">{t("tabs.general")}</TabsTrigger>
              <TabsTrigger value="addresses">{t("tabs.addresses")}</TabsTrigger>
              <TabsTrigger value="ip">{t("tabs.ipSettings")}</TabsTrigger>
              <TabsTrigger value="ipv6">{t("tabs.ipv6Settings")}</TabsTrigger>
              <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="geneve-name">{t("general.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
                <Input
                  id="geneve-name"
                  value={lockedName.value}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder="gnv0"
                  disabled={lockedName.disabled}
                  className={lockedName.disabled ? "bg-muted" : undefined}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="geneve-description">{tc("description")}</Label>
                <Input
                  id="geneve-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX_BYTES}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="geneve-remote">{t("general.remoteAddress")} <span className="text-destructive">*</span></Label>
                <Input
                  id="geneve-remote"
                  value={form.remote}
                  onChange={(e) => update({ remote: e.target.value })}
                  placeholder={t("general.remoteAddressPlaceholder")}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("geneve-vni", "VNI", form.vni, (vni) => update({ vni }), ranges?.vni, { required: true })}
                {numberField("geneve-port", tc("port"), form.port, (port) => update({ port }), ranges?.port, {
                  placeholder: defaultPort ? tc("defaultPlaceholder", { value: defaultPort }) : undefined,
                })}
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("geneve-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), ranges?.mtu)}
                <div className="space-y-2">
                  <Label htmlFor="geneve-vrf">VRF</Label>
                  <VrfSelect id="geneve-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="geneve-mac">{t("general.macAddress")}</Label>
                <Input
                  id="geneve-mac"
                  value={form.mac}
                  onChange={(e) => update({ mac: e.target.value })}
                  placeholder="00:11:22:33:44:55"
                  className="font-mono"
                />
              </div>

              {checkField("geneve-disable", t("general.disableInterface"), form.disable, (disable) => update({ disable }))}
            </TabsContent>

            {/* Addresses Tab */}
            <TabsContent value="addresses" className="space-y-4 mt-4">
              <MultiValueInput
                id="geneve-addresses"
                label={t("addresses.ipAddresses")}
                values={form.addresses}
                onChange={(addresses) => update({ addresses })}
                draft={drafts.addresses}
                onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
                placeholder="192.0.2.1/24"
                addLabel={tc("addValue", { label: t("addresses.ipAddresses") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              <MultiValueInput
                id="geneve-eui64"
                label={t("addresses.eui64Prefixes")}
                values={form.ipv6_address_eui64}
                onChange={(ipv6_address_eui64) => update({ ipv6_address_eui64 })}
                draft={drafts.ipv6_address_eui64}
                onDraftChange={(ipv6_address_eui64) => setDrafts((d) => ({ ...d, ipv6_address_eui64 }))}
                placeholder="2001:db8::/64"
                addLabel={tc("addValue", { label: t("addresses.eui64Prefixes") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              {checkField(
                "geneve-autoconf",
                t("addresses.autoconf"),
                form.ipv6_address_autoconf,
                (ipv6_address_autoconf) => update({ ipv6_address_autoconf }),
              )}
              {checkField(
                "geneve-noDefaultLinkLocal",
                t("addresses.noDefaultLinkLocal"),
                form.ipv6_address_no_default_link_local,
                (ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local }),
              )}

              {identifierSupported && (
                <div className="space-y-2">
                  <Label htmlFor="geneve-interfaceIdentifier">{t("addresses.interfaceIdentifier")}</Label>
                  <Input
                    id="geneve-interfaceIdentifier"
                    value={form.ipv6_address_interface_identifier}
                    onChange={(e) => update({ ipv6_address_interface_identifier: e.target.value })}
                    placeholder="::1"
                    className="font-mono"
                  />
                </div>
              )}
            </TabsContent>

            {/* IP Settings Tab */}
            <TabsContent value="ip" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="geneve-ipAdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ip_adjust_mss}
                  onChange={(ip_adjust_mss) => update({ ip_adjust_mss })}
                />
                {numberField(
                  "geneve-ipArpCacheTimeout",
                  t("ip.arpCacheTimeout"),
                  form.ip_arp_cache_timeout,
                  (ip_arp_cache_timeout) => update({ ip_arp_cache_timeout }),
                  ranges?.arp_cache_timeout,
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="geneve-ipSourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="geneve-ipSourceValidation"
                  value={form.ip_source_validation}
                  names={geneveValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>

              <div className="space-y-3">
                {checkField("geneve-ipDisableArpFilter", t("ip.disableArpFilter"), form.ip_disable_arp_filter,
                  (ip_disable_arp_filter) => update({ ip_disable_arp_filter }))}
                {checkField("geneve-ipDisableForwarding", t("ip.disableIpv4Forwarding"), form.ip_disable_forwarding,
                  (ip_disable_forwarding) => update({ ip_disable_forwarding }))}
                {checkField("geneve-ipEnableArpAccept", t("ip.enableArpAccept"), form.ip_enable_arp_accept,
                  (ip_enable_arp_accept) => update({ ip_enable_arp_accept }))}
                {checkField("geneve-ipEnableArpAnnounce", t("ip.enableArpAnnounce"), form.ip_enable_arp_announce,
                  (ip_enable_arp_announce) => update({ ip_enable_arp_announce }))}
                {checkField("geneve-ipEnableArpIgnore", t("ip.enableArpIgnore"), form.ip_enable_arp_ignore,
                  (ip_enable_arp_ignore) => update({ ip_enable_arp_ignore }))}
                {checkField("geneve-ipEnableDirectedBroadcast", t("ip.enableDirectedBroadcast"),
                  form.ip_enable_directed_broadcast,
                  (ip_enable_directed_broadcast) => update({ ip_enable_directed_broadcast }))}
                {checkField("geneve-ipEnableProxyArp", t("ip.enableProxyArp"), form.ip_enable_proxy_arp,
                  (ip_enable_proxy_arp) => update({ ip_enable_proxy_arp }))}
                {checkField("geneve-ipProxyArpPvlan", t("ip.proxyArpPvlan"), form.ip_proxy_arp_pvlan,
                  (ip_proxy_arp_pvlan) => update({ ip_proxy_arp_pvlan }))}
              </div>
            </TabsContent>

            {/* IPv6 Settings Tab */}
            <TabsContent value="ipv6" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="geneve-ipv6AcceptDad">{t("ipv6.acceptDad")}</Label>
                <NamedListSelect
                  id="geneve-ipv6AcceptDad"
                  value={form.ipv6_accept_dad}
                  names={geneveValues(capabilities, "ipv6_accept_dad")}
                  labels={acceptDadLabels}
                  noneLabel={tc("default")}
                  onValueChange={(ipv6_accept_dad) => update({ ipv6_accept_dad })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="geneve-ipv6AdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ipv6_adjust_mss}
                  onChange={(ipv6_adjust_mss) => update({ ipv6_adjust_mss })}
                />
                {numberField(
                  "geneve-ipv6BaseReachableTime",
                  t("ipv6.baseReachableTime"),
                  form.ipv6_base_reachable_time,
                  (ipv6_base_reachable_time) => update({ ipv6_base_reachable_time }),
                  ranges?.base_reachable_time,
                )}
              </div>

              {numberField(
                "geneve-ipv6DupAddrDetectTransmits",
                t("ipv6.dadTransmitCount"),
                form.ipv6_dup_addr_detect_transmits,
                (ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits }),
                ranges?.dup_addr_detect_transmits,
              )}

              <div className="space-y-2">
                <Label htmlFor="geneve-ipv6SourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="geneve-ipv6SourceValidation"
                  value={form.ipv6_source_validation}
                  names={geneveValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ipv6_source_validation) => update({ ipv6_source_validation })}
                />
              </div>

              {checkField("geneve-ipv6DisableForwarding", t("ipv6.disableIpv6Forwarding"), form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }))}
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              {/* Tunnel Parameters */}
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("advanced.tunnelParameters")}</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="geneve-parametersDf">{t("advanced.dontFragment")}</Label>
                    <NamedListSelect
                      id="geneve-parametersDf"
                      value={form.parameters_ip_df}
                      names={geneveValues(capabilities, "parameters_ip_df")}
                      labels={dfLabels}
                      noneLabel={tc("default")}
                      onValueChange={(parameters_ip_df) => update({ parameters_ip_df })}
                    />
                  </div>
                  {numberField("geneve-parametersTos", "TOS", form.parameters_ip_tos,
                    (parameters_ip_tos) => update({ parameters_ip_tos }), ranges?.parameters_ip_tos)}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {numberField("geneve-parametersTtl", "TTL", form.parameters_ip_ttl,
                    (parameters_ip_ttl) => update({ parameters_ip_ttl }), ranges?.parameters_ip_ttl)}
                  <div className="space-y-2">
                    <Label htmlFor="geneve-parametersFlowlabel">{t("advanced.flowLabel")}</Label>
                    <Input
                      id="geneve-parametersFlowlabel"
                      value={form.parameters_ipv6_flowlabel}
                      onChange={(e) => update({ parameters_ipv6_flowlabel: e.target.value })}
                      placeholder="0x12345"
                      className="font-mono"
                    />
                  </div>
                </div>
                {checkField("geneve-parametersInnerproto", t("advanced.innerProto"), form.parameters_ip_innerproto,
                  (parameters_ip_innerproto) => update({ parameters_ip_innerproto }))}
              </div>

              {/* Traffic Mirroring */}
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("advanced.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="geneve-mirrorIngress">{t("advanced.mirrorIngress")}</Label>
                  <InterfaceSelect
                    id="geneve-mirrorIngress"
                    value={form.mirror_ingress}
                    onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="geneve-mirrorEgress">{t("advanced.mirrorEgress")}</Label>
                  <InterfaceSelect
                    id="geneve-mirrorEgress"
                    value={form.mirror_egress}
                    onValueChange={(mirror_egress) => update({ mirror_egress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="geneve-redirect">{t("advanced.redirectTo")}</Label>
                  <InterfaceSelect
                    id="geneve-redirect"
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
