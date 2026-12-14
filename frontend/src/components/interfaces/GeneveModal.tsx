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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Layers, Loader2 } from "lucide-react";
import { geneveService, type GeneveInterface, type GeneveCapabilities } from "@/lib/api/geneve";
import {
  ADJUST_MSS_RANGE,
  ARP_CACHE_TIMEOUT_RANGE,
  BASE_REACHABLE_TIME_RANGE,
  CLAMP_MSS_TO_PMTU,
  DAD_TRANSMITS_RANGE,
  DEFAULT_PORT,
  DESCRIPTION_MAX,
  MTU_RANGE,
  NO_DRAFTS,
  PORT_RANGE,
  TOS_RANGE,
  TTL_RANGE,
  VNI_RANGE,
  geneveForm,
  geneveProblem,
  geneveSupports,
  geneveValues,
  withDrafts,
  type GeneveDrafts,
  type GeneveForm,
  type GeneveProblem,
  type GeneveProblemKey,
  type NumericRange,
} from "@/lib/api/geneve-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";

type GeneveTab = "general" | "addresses" | "ip" | "ipv6" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<GeneveProblemKey, GeneveTab> = {
  nameRequired: "general",
  namePattern: "general",
  nameExists: "general",
  descriptionTooLong: "general",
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
  ipAdjustMssRange: "ip",
  arpCacheTimeoutRange: "ip",
  ipv6AdjustMssRange: "ipv6",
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

/** adjust-mss mode: none, the clamp keyword, or a typed number. */
const mssMode = (value: string) => (!value ? "none" : value === CLAMP_MSS_TO_PMTU ? "keyword" : "custom");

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
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<GeneveForm>(() => geneveForm(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<GeneveDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<GeneveTab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Custom" with a still-empty value would read back as "none" without these.
  const [ipMssCustom, setIpMssCustom] = useState(() => mssMode(form.ip_adjust_mss) === "custom");
  const [ipv6MssCustom, setIpv6MssCustom] = useState(() => mssMode(form.ipv6_adjust_mss) === "custom");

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
  const problemText = (p: GeneveProblem) =>
    p.key === "nameRequired" ? tc("interfaceNameRequired") : t(`modal.errors.${p.key}`, p.values);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = geneveProblem(original, saved, capabilities, { others, bridgeMember });
    if (issue) {
      setTab(PROBLEM_TAB[issue.key]);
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
      setError(thrownMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const identifierSupported = geneveSupports(capabilities, "ipv6_address_interface_identifier");
  const none = { label: tc("none"), value: "" };
  const sourceValidationLabels = { strict: t("ip.strict"), loose: t("ip.loose"), disable: t("ip.disable") };
  const dfLabels = { set: t("advanced.dfSet"), unset: t("advanced.dfUnset"), inherit: t("advanced.dfInherit") };
  const acceptDadLabels = { "0": t("ipv6.acceptDad0"), "1": t("ipv6.acceptDad1"), "2": t("ipv6.acceptDad2") };
  const rangeText = (range: NumericRange) =>
    range.max === undefined ? t("modal.minPlaceholder", { min: range.min }) : tc("rangePlaceholder", { min: range.min, max: range.max });

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range: NumericRange,
    opts: { required?: boolean; placeholder?: string } = {},
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label} {opts.required ? <span className="text-destructive">*</span> : null}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={opts.placeholder ?? rangeText(range)}
        inputMode="numeric"
      />
    </div>
  );

  const checkField = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );

  /** adjust-mss: none, clamp-mss-to-pmtu, or a number in ADJUST_MSS_RANGE. */
  const adjustMssField = (
    id: string,
    value: string,
    custom: boolean,
    setCustom: (custom: boolean) => void,
    onChange: (value: string) => void,
  ) => {
    const mode = custom ? "custom" : mssMode(value.trim());
    return (
      <div className="space-y-2">
        <Label htmlFor={id}>{t("ip.adjustMss")}</Label>
        <Select
          value={mode}
          onValueChange={(v) => {
            setCustom(v === "custom");
            onChange(v === "keyword" ? CLAMP_MSS_TO_PMTU : "");
          }}
        >
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{tc("none")}</SelectItem>
            <SelectItem value="keyword">{t("ip.mssClamp")}</SelectItem>
            <SelectItem value="custom">{t("ip.mssCustom")}</SelectItem>
          </SelectContent>
        </Select>
        {mode === "custom" && (
          <Input
            id={`${id}Value`}
            aria-label={t("ip.mssCustom")}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={rangeText(ADJUST_MSS_RANGE)}
            inputMode="numeric"
          />
        )}
      </div>
    );
  };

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

          <div className="mt-4">
            <FormErrorLine message={error} />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as GeneveTab)} className="mt-2">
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
                  disabled={isEdit}
                  className={isEdit ? "bg-muted" : undefined}
                />
                {isEdit && <p className="text-xs text-muted-foreground">{t("general.nameLocked")}</p>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="geneve-description">{tc("description")}</Label>
                <Input
                  id="geneve-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX}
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
                {numberField("geneve-vni", "VNI", form.vni, (vni) => update({ vni }), VNI_RANGE, { required: true })}
                {numberField("geneve-port", tc("port"), form.port, (port) => update({ port }), PORT_RANGE, {
                  placeholder: t("general.portPlaceholder", { port: DEFAULT_PORT }),
                })}
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("geneve-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), MTU_RANGE)}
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
                {adjustMssField("geneve-ipAdjustMss", form.ip_adjust_mss, ipMssCustom, setIpMssCustom,
                  (ip_adjust_mss) => update({ ip_adjust_mss }))}
                {numberField(
                  "geneve-ipArpCacheTimeout",
                  t("ip.arpCacheTimeout"),
                  form.ip_arp_cache_timeout,
                  (ip_arp_cache_timeout) => update({ ip_arp_cache_timeout }),
                  ARP_CACHE_TIMEOUT_RANGE,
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
                {adjustMssField("geneve-ipv6AdjustMss", form.ipv6_adjust_mss, ipv6MssCustom, setIpv6MssCustom,
                  (ipv6_adjust_mss) => update({ ipv6_adjust_mss }))}
                {numberField(
                  "geneve-ipv6BaseReachableTime",
                  t("ipv6.baseReachableTime"),
                  form.ipv6_base_reachable_time,
                  (ipv6_base_reachable_time) => update({ ipv6_base_reachable_time }),
                  BASE_REACHABLE_TIME_RANGE,
                )}
              </div>

              {numberField(
                "geneve-ipv6DupAddrDetectTransmits",
                t("ipv6.dadTransmitCount"),
                form.ipv6_dup_addr_detect_transmits,
                (ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits }),
                DAD_TRANSMITS_RANGE,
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
                    (parameters_ip_tos) => update({ parameters_ip_tos }), TOS_RANGE)}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {numberField("geneve-parametersTtl", "TTL", form.parameters_ip_ttl,
                    (parameters_ip_ttl) => update({ parameters_ip_ttl }), TTL_RANGE)}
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
