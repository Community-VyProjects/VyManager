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
import { Cable, Loader2 } from "lucide-react";
import { l2tpv3Service, type L2TPv3Interface, type L2TPv3Capabilities } from "@/lib/api/l2tpv3";
import {
  ADJUST_MSS_RANGE,
  ARP_CACHE_TIMEOUT_RANGE,
  BASE_REACHABLE_TIME_RANGE,
  CLAMP_MSS_TO_PMTU,
  DAD_TRANSMITS_RANGE,
  DESCRIPTION_MAX,
  ID_RANGE,
  MTU_RANGE,
  NO_DRAFTS,
  PORT_RANGE,
  l2tpv3Default,
  l2tpv3Form,
  l2tpv3Problem,
  l2tpv3Supports,
  l2tpv3Values,
  withDrafts,
  type L2TPv3Drafts,
  type L2TPv3Form,
  type L2TPv3Problem,
  type L2TPv3ProblemKey,
  type NumericRange,
} from "@/lib/api/l2tpv3-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";

type L2TPv3Tab = "general" | "addresses" | "ip" | "ipv6" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<L2TPv3ProblemKey, L2TPv3Tab> = {
  nameRequired: "general",
  namePattern: "general",
  nameExists: "general",
  descriptionTooLong: "general",
  remoteRequired: "general",
  remoteInvalid: "general",
  sourceAddressRequired: "general",
  sourceAddressInvalid: "general",
  addressFamilyMixed: "general",
  tunnelIdRequired: "general",
  tunnelIdRange: "general",
  tunnelIdInUse: "general",
  peerTunnelIdRequired: "general",
  peerTunnelIdRange: "general",
  sessionIdRequired: "general",
  sessionIdRange: "general",
  peerSessionIdRequired: "general",
  peerSessionIdRange: "general",
  destinationPortRange: "general",
  sourcePortRange: "general",
  sourceEndpointInUse: "general",
  mtuRange: "general",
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
  mirrorSelf: "advanced",
};

/** adjust-mss mode: none, the clamp keyword, or a typed number. */
const mssMode = (value: string) => (!value ? "none" : value === CLAMP_MSS_TO_PMTU ? "keyword" : "custom");

interface L2TPv3ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: L2TPv3Capabilities | null;
  /** The other configured L2TPv3 interfaces (all of them on create). */
  others: L2TPv3Interface[];
  /** True when the edited interface is a bridge member (false on create). */
  bridgeMember: boolean;
  existing?: L2TPv3Interface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function L2TPv3Modal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  others,
  bridgeMember,
  existing,
}: L2TPv3ModalProps) {
  const t = useTranslations("l2tpv3");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<L2TPv3Form>(() => l2tpv3Form(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<L2TPv3Drafts>(NO_DRAFTS);
  const [tab, setTab] = useState<L2TPv3Tab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Custom" with a still-empty value would read back as "none" without these.
  const [ipMssCustom, setIpMssCustom] = useState(() => mssMode(form.ip_adjust_mss) === "custom");
  const [ipv6MssCustom, setIpv6MssCustom] = useState(() => mssMode(form.ipv6_adjust_mss) === "custom");

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // The device cannot change these two ids of an existing interface.
  const lockedTunnelId = lockedIdentity(existing, (i) => i.tunnel_id, form.tunnel_id);
  const lockedSessionId = lockedIdentity(existing, (i) => i.session_id, form.session_id);
  // An interface cannot mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<L2TPv3Form>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: L2TPv3Problem) =>
    p.key === "nameRequired" ? tc("interfaceNameRequired") : t(`modal.errors.${p.key}`, p.values);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = l2tpv3Problem(original, saved, capabilities, { others, bridgeMember });
    if (issue) {
      setTab(PROBLEM_TAB[issue.key]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await l2tpv3Service.updateInterface(original, saved, capabilities);
      else await l2tpv3Service.createInterface(saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const identifierSupported = l2tpv3Supports(capabilities, "ipv6_address_interface_identifier");
  const none = { label: tc("none"), value: "" };
  const sourceValidationLabels = { strict: t("modal.ip.strict"), loose: t("modal.ip.loose"), disable: t("modal.ip.disable") };
  const acceptDadLabels = { "0": t("modal.ipv6.dad0"), "1": t("modal.ipv6.dad1"), "2": t("modal.ipv6.dad2") };
  const defaultEncapsulation = l2tpv3Default(capabilities, "encapsulation");
  const rangeText = (range: NumericRange) =>
    range.max === undefined ? t("modal.minPlaceholder", { min: range.min }) : tc("rangePlaceholder", { min: range.min, max: range.max });
  /** The device default when it is known, else the range. */
  const defaultText = (leaf: "mtu" | "destination_port" | "source_port", range: NumericRange) => {
    const value = l2tpv3Default(capabilities, leaf);
    return value ? t("modal.defaultPlaceholder", { value }) : rangeText(range);
  };

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range: NumericRange,
    opts: { required?: boolean; placeholder?: string; disabled?: boolean } = {},
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label} {opts.required ? <span className="text-destructive">*</span> : null}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={opts.placeholder ?? rangeText(range)}
        inputMode="numeric"
        disabled={opts.disabled}
        className={opts.disabled ? "bg-muted" : undefined}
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
        <Label htmlFor={id}>{t("modal.ip.adjustMss")}</Label>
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
            <SelectItem value="keyword">{t("modal.ip.mssClamp")}</SelectItem>
            <SelectItem value="custom">{t("modal.ip.mssCustom")}</SelectItem>
          </SelectContent>
        </Select>
        {mode === "custom" && (
          <Input
            id={`${id}Value`}
            aria-label={t("modal.ip.mssCustom")}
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
              <Cable className="h-5 w-5" />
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

          <Tabs value={tab} onValueChange={(v) => setTab(v as L2TPv3Tab)} className="mt-2">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="general">{t("modal.tabs.general")}</TabsTrigger>
              <TabsTrigger value="addresses">{t("modal.tabs.addresses")}</TabsTrigger>
              <TabsTrigger value="ip">{t("modal.tabs.ip")}</TabsTrigger>
              <TabsTrigger value="ipv6">{t("modal.tabs.ipv6")}</TabsTrigger>
              <TabsTrigger value="advanced">{t("modal.tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="l2tpv3-name">{t("modal.general.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
                <Input
                  id="l2tpv3-name"
                  value={lockedName.value}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder="l2tpeth0"
                  disabled={lockedName.disabled}
                  className={lockedName.disabled ? "bg-muted" : undefined}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="l2tpv3-description">{tc("description")}</Label>
                <Input
                  id="l2tpv3-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-remote">{t("modal.general.remoteAddress")} <span className="text-destructive">*</span></Label>
                  <Input
                    id="l2tpv3-remote"
                    value={form.remote}
                    onChange={(e) => update({ remote: e.target.value })}
                    placeholder={t("modal.general.remotePlaceholder")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-sourceAddress">{t("modal.general.sourceAddress")} <span className="text-destructive">*</span></Label>
                  <Input
                    id="l2tpv3-sourceAddress"
                    value={form.source_address}
                    onChange={(e) => update({ source_address: e.target.value })}
                    placeholder={t("modal.general.sourcePlaceholder")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("l2tpv3-tunnelId", t("modal.general.tunnelId"), lockedTunnelId.value,
                  (tunnel_id) => update({ tunnel_id }), ID_RANGE,
                  { required: !isEdit, disabled: lockedTunnelId.disabled })}
                {numberField("l2tpv3-peerTunnelId", t("modal.general.peerTunnelId"), form.peer_tunnel_id,
                  (peer_tunnel_id) => update({ peer_tunnel_id }), ID_RANGE, { required: true })}
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("l2tpv3-sessionId", t("modal.general.sessionId"), lockedSessionId.value,
                  (session_id) => update({ session_id }), ID_RANGE,
                  { required: !isEdit, disabled: lockedSessionId.disabled })}
                {numberField("l2tpv3-peerSessionId", t("modal.general.peerSessionId"), form.peer_session_id,
                  (peer_session_id) => update({ peer_session_id }), ID_RANGE, { required: true })}
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-encapsulation">{t("modal.general.encapsulation")}</Label>
                  <NamedListSelect
                    id="l2tpv3-encapsulation"
                    value={form.encapsulation}
                    names={l2tpv3Values(capabilities, "encapsulation")}
                    noneLabel={
                      defaultEncapsulation
                        ? t("modal.general.encapsulationDefault", { value: defaultEncapsulation })
                        : tc("default")
                    }
                    onValueChange={(encapsulation) => update({ encapsulation })}
                  />
                </div>
                {numberField("l2tpv3-destinationPort", t("modal.general.destinationPort"), form.destination_port,
                  (destination_port) => update({ destination_port }), PORT_RANGE,
                  { placeholder: defaultText("destination_port", PORT_RANGE) })}
                {numberField("l2tpv3-sourcePort", t("modal.general.sourcePort"), form.source_port,
                  (source_port) => update({ source_port }), PORT_RANGE,
                  { placeholder: defaultText("source_port", PORT_RANGE) })}
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("l2tpv3-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), MTU_RANGE,
                  { placeholder: defaultText("mtu", MTU_RANGE) })}
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-vrf">VRF</Label>
                  <VrfSelect id="l2tpv3-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>
              </div>

              {checkField("l2tpv3-disable", t("modal.general.disableInterface"), form.disable, (disable) => update({ disable }))}
            </TabsContent>

            {/* Addresses Tab */}
            <TabsContent value="addresses" className="space-y-4 mt-4">
              <MultiValueInput
                id="l2tpv3-addresses"
                label={t("modal.addresses.ipAddresses")}
                values={form.addresses}
                onChange={(addresses) => update({ addresses })}
                draft={drafts.addresses}
                onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
                placeholder="192.0.2.1/24"
                addLabel={tc("addValue", { label: t("modal.addresses.ipAddresses") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              <MultiValueInput
                id="l2tpv3-eui64"
                label={t("modal.addresses.eui64Prefixes")}
                values={form.ipv6_address_eui64}
                onChange={(ipv6_address_eui64) => update({ ipv6_address_eui64 })}
                draft={drafts.ipv6_address_eui64}
                onDraftChange={(ipv6_address_eui64) => setDrafts((d) => ({ ...d, ipv6_address_eui64 }))}
                placeholder="2001:db8::/64"
                addLabel={tc("addValue", { label: t("modal.addresses.eui64Prefixes") })}
                removeLabel={(value) => tc("removeValue", { value })}
              />

              {checkField(
                "l2tpv3-autoconf",
                t("modal.addresses.autoconf"),
                form.ipv6_address_autoconf,
                (ipv6_address_autoconf) => update({ ipv6_address_autoconf }),
              )}
              {checkField(
                "l2tpv3-noDefaultLinkLocal",
                t("modal.addresses.noDefaultLinkLocal"),
                form.ipv6_address_no_default_link_local,
                (ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local }),
              )}

              {identifierSupported && (
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-interfaceIdentifier">{t("modal.addresses.interfaceIdentifier")}</Label>
                  <Input
                    id="l2tpv3-interfaceIdentifier"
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
                {adjustMssField("l2tpv3-ipAdjustMss", form.ip_adjust_mss, ipMssCustom, setIpMssCustom,
                  (ip_adjust_mss) => update({ ip_adjust_mss }))}
                {numberField(
                  "l2tpv3-ipArpCacheTimeout",
                  t("modal.ip.arpCacheTimeout"),
                  form.ip_arp_cache_timeout,
                  (ip_arp_cache_timeout) => update({ ip_arp_cache_timeout }),
                  ARP_CACHE_TIMEOUT_RANGE,
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="l2tpv3-ipSourceValidation">{t("modal.ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="l2tpv3-ipSourceValidation"
                  value={form.ip_source_validation}
                  names={l2tpv3Values(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>

              <div className="space-y-3">
                {checkField("l2tpv3-ipDisableArpFilter", t("modal.ip.disableArpFilter"), form.ip_disable_arp_filter,
                  (ip_disable_arp_filter) => update({ ip_disable_arp_filter }))}
                {checkField("l2tpv3-ipDisableForwarding", t("modal.ip.disableForwarding"), form.ip_disable_forwarding,
                  (ip_disable_forwarding) => update({ ip_disable_forwarding }))}
                {checkField("l2tpv3-ipEnableArpAccept", t("modal.ip.enableArpAccept"), form.ip_enable_arp_accept,
                  (ip_enable_arp_accept) => update({ ip_enable_arp_accept }))}
                {checkField("l2tpv3-ipEnableArpAnnounce", t("modal.ip.enableArpAnnounce"), form.ip_enable_arp_announce,
                  (ip_enable_arp_announce) => update({ ip_enable_arp_announce }))}
                {checkField("l2tpv3-ipEnableArpIgnore", t("modal.ip.enableArpIgnore"), form.ip_enable_arp_ignore,
                  (ip_enable_arp_ignore) => update({ ip_enable_arp_ignore }))}
                {checkField("l2tpv3-ipEnableDirectedBroadcast", t("modal.ip.enableDirectedBroadcast"),
                  form.ip_enable_directed_broadcast,
                  (ip_enable_directed_broadcast) => update({ ip_enable_directed_broadcast }))}
                {checkField("l2tpv3-ipEnableProxyArp", t("modal.ip.enableProxyArp"), form.ip_enable_proxy_arp,
                  (ip_enable_proxy_arp) => update({ ip_enable_proxy_arp }))}
                {checkField("l2tpv3-ipProxyArpPvlan", t("modal.ip.proxyArpPvlan"), form.ip_proxy_arp_pvlan,
                  (ip_proxy_arp_pvlan) => update({ ip_proxy_arp_pvlan }))}
              </div>
            </TabsContent>

            {/* IPv6 Settings Tab */}
            <TabsContent value="ipv6" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="l2tpv3-ipv6AcceptDad">{t("modal.ipv6.acceptDad")}</Label>
                <NamedListSelect
                  id="l2tpv3-ipv6AcceptDad"
                  value={form.ipv6_accept_dad}
                  names={l2tpv3Values(capabilities, "ipv6_accept_dad")}
                  labels={acceptDadLabels}
                  noneLabel={tc("default")}
                  onValueChange={(ipv6_accept_dad) => update({ ipv6_accept_dad })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                {adjustMssField("l2tpv3-ipv6AdjustMss", form.ipv6_adjust_mss, ipv6MssCustom, setIpv6MssCustom,
                  (ipv6_adjust_mss) => update({ ipv6_adjust_mss }))}
                {numberField(
                  "l2tpv3-ipv6BaseReachableTime",
                  t("modal.ipv6.baseReachableTime"),
                  form.ipv6_base_reachable_time,
                  (ipv6_base_reachable_time) => update({ ipv6_base_reachable_time }),
                  BASE_REACHABLE_TIME_RANGE,
                )}
              </div>

              {numberField(
                "l2tpv3-ipv6DupAddrDetectTransmits",
                t("modal.ipv6.dadTransmits"),
                form.ipv6_dup_addr_detect_transmits,
                (ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits }),
                DAD_TRANSMITS_RANGE,
              )}

              <div className="space-y-2">
                <Label htmlFor="l2tpv3-ipv6SourceValidation">{t("modal.ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="l2tpv3-ipv6SourceValidation"
                  value={form.ipv6_source_validation}
                  names={l2tpv3Values(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ipv6_source_validation) => update({ ipv6_source_validation })}
                />
              </div>

              {checkField("l2tpv3-ipv6DisableForwarding", t("modal.ipv6.disableForwarding"), form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }))}
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.advanced.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-mirrorIngress">{t("modal.advanced.mirrorIngress")}</Label>
                  <InterfaceSelect
                    id="l2tpv3-mirrorIngress"
                    value={form.mirror_ingress}
                    onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="l2tpv3-mirrorEgress">{t("modal.advanced.mirrorEgress")}</Label>
                  <InterfaceSelect
                    id="l2tpv3-mirrorEgress"
                    value={form.mirror_egress}
                    onValueChange={(mirror_egress) => update({ mirror_egress })}
                    filter={notSelf}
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
