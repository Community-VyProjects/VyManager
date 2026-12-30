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
import { Lock, Loader2 } from "lucide-react";
import { vtiService, type VtiInterface, type VtiCapabilities } from "@/lib/api/vti";
import {
  NO_DRAFTS,
  vtiDefault,
  vtiForm,
  vtiProblem,
  vtiValues,
  withDrafts,
  type VtiDrafts,
  type VtiForm,
  type VtiProblem,
  type VtiProblemKey,
  valueKey,
} from "@/lib/api/vti-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import type { NumberRange } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import { isFieldRange } from "@/lib/save-issue";

type VtiTab = "general" | "addresses" | "ip" | "ipv6" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<VtiProblemKey, VtiTab> = {
  capabilitiesMissing: "general",
  nameRequired: "general",
  namePattern: "general",
  nameExists: "general",
  descriptionQuote: "general",
  descriptionTooLong: "general",
  descriptionMultiline: "general",
  mtuRange: "general",
  addressInvalid: "addresses",
  eui64Invalid: "addresses",
  mtuNeedsIpv6Off: "general",
  ipAdjustMssInvalid: "ip",
  arpCacheTimeoutRange: "ip",
  ipv6AdjustMssInvalid: "ipv6",
  baseReachableTimeRange: "ipv6",
  dadTransmitsRange: "ipv6",
  mirrorSelf: "advanced",
  mirrorWithRedirect: "advanced",
};

interface VtiModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: VtiCapabilities | null;
  /** The other configured VTI interfaces (all of them on create). */
  others: VtiInterface[];
  existing?: VtiInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function VtiModal({ open, onOpenChange, onSuccess, capabilities, others, existing }: VtiModalProps) {
  const t = useTranslations("vti");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const rangeLabels = {
    mtuRange: "MTU",
    arpCacheTimeoutRange: t("ip.arpCacheTimeout"),
    baseReachableTimeRange: t("ipv6.baseReachableTime"),
    dadTransmitsRange: t("ipv6.dadTransmitCount"),
  };
  const list = useProblemLists();
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<VtiForm>(() => vtiForm(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<VtiDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<VtiTab>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // An interface cannot mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<VtiForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: VtiProblem) => {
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
    const issue = vtiProblem(original, saved, capabilities, { others });
    if (issue) {
      setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await vtiService.updateInterface(original, saved);
      else await vtiService.createInterface(saved);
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
  const ranges = capabilities?.ranges;
  const defaultMtu = vtiDefault(capabilities, "mtu");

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
              <Lock className="h-5 w-5" />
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

          <Tabs value={tab} onValueChange={(v) => setTab(v as VtiTab)} className="mt-4">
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
                <Label htmlFor="vti-name">{t("general.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
                <Input
                  id="vti-name"
                  value={lockedName.value}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder="vti0"
                  disabled={lockedName.disabled}
                  className={lockedName.disabled ? "bg-muted" : undefined}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="vti-description">{tc("description")}</Label>
                <Input
                  id="vti-description"
                  value={form.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={tc("optionalDescription")}
                  maxLength={DESCRIPTION_MAX_BYTES}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                {numberField("vti-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), ranges?.mtu, {
                  placeholder: defaultMtu ? tc("defaultPlaceholder", { value: defaultMtu }) : undefined,
                })}
                <div className="space-y-2">
                  <Label htmlFor="vti-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="vti-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>
              </div>

              {checkField("vti-disable", t("general.disableInterface"), form.disable, (disable) => update({ disable }))}
            </TabsContent>

            {/* Addresses Tab */}
            <TabsContent value="addresses" className="space-y-4 mt-4">
              <MultiValueInput
                id="vti-addresses"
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
                id="vti-eui64"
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
                "vti-autoconf",
                t("addresses.autoconf"),
                form.ipv6_address_autoconf,
                (ipv6_address_autoconf) => update({ ipv6_address_autoconf }),
              )}
              {checkField(
                "vti-noDefaultLinkLocal",
                t("addresses.noDefaultLinkLocal"),
                form.ipv6_address_no_default_link_local,
                (ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local }),
              )}
            </TabsContent>

            {/* IP Settings Tab */}
            <TabsContent value="ip" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="vti-ipAdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ip_adjust_mss}
                  onChange={(ip_adjust_mss) => update({ ip_adjust_mss })}
                />
                {numberField(
                  "vti-ipArpCacheTimeout",
                  t("ip.arpCacheTimeout"),
                  form.ip_arp_cache_timeout,
                  (ip_arp_cache_timeout) => update({ ip_arp_cache_timeout }),
                  ranges?.arp_cache_timeout,
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="vti-ipSourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="vti-ipSourceValidation"
                  value={form.ip_source_validation}
                  names={vtiValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>

              <div className="space-y-3">
                {checkField("vti-ipDisableArpFilter", t("ip.disableArpFilter"), form.ip_disable_arp_filter,
                  (ip_disable_arp_filter) => update({ ip_disable_arp_filter }))}
                {checkField("vti-ipDisableForwarding", t("ip.disableIpv4Forwarding"), form.ip_disable_forwarding,
                  (ip_disable_forwarding) => update({ ip_disable_forwarding }))}
                {checkField("vti-ipEnableArpAccept", t("ip.enableArpAccept"), form.ip_enable_arp_accept,
                  (ip_enable_arp_accept) => update({ ip_enable_arp_accept }))}
                {checkField("vti-ipEnableArpAnnounce", t("ip.enableArpAnnounce"), form.ip_enable_arp_announce,
                  (ip_enable_arp_announce) => update({ ip_enable_arp_announce }))}
                {checkField("vti-ipEnableArpIgnore", t("ip.enableArpIgnore"), form.ip_enable_arp_ignore,
                  (ip_enable_arp_ignore) => update({ ip_enable_arp_ignore }))}
                {checkField("vti-ipEnableDirectedBroadcast", t("ip.enableDirectedBroadcast"),
                  form.ip_enable_directed_broadcast,
                  (ip_enable_directed_broadcast) => update({ ip_enable_directed_broadcast }))}
                {checkField("vti-ipEnableProxyArp", t("ip.enableProxyArp"), form.ip_enable_proxy_arp,
                  (ip_enable_proxy_arp) => update({ ip_enable_proxy_arp }))}
                {checkField("vti-ipProxyArpPvlan", t("ip.proxyArpPvlan"), form.ip_proxy_arp_pvlan,
                  (ip_proxy_arp_pvlan) => update({ ip_proxy_arp_pvlan }))}
              </div>
            </TabsContent>

            {/* IPv6 Settings Tab */}
            <TabsContent value="ipv6" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="vti-ipv6AcceptDad">{t("ipv6.acceptDad")}</Label>
                <NamedListSelect
                  id="vti-ipv6AcceptDad"
                  value={form.ipv6_accept_dad}
                  names={vtiValues(capabilities, "ipv6_accept_dad")}
                  labels={acceptDadLabels}
                  noneLabel={tc("default")}
                  onValueChange={(ipv6_accept_dad) => update({ ipv6_accept_dad })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <AdjustMssField
                  id="vti-ipv6AdjustMss"
                  range={ranges?.adjust_mss}
                  keywords={capabilities?.values.adjust_mss_keywords}
                  value={form.ipv6_adjust_mss}
                  onChange={(ipv6_adjust_mss) => update({ ipv6_adjust_mss })}
                />
                {numberField(
                  "vti-ipv6BaseReachableTime",
                  t("ipv6.baseReachableTime"),
                  form.ipv6_base_reachable_time,
                  (ipv6_base_reachable_time) => update({ ipv6_base_reachable_time }),
                  ranges?.base_reachable_time,
                )}
              </div>

              {numberField(
                "vti-ipv6DupAddrDetectTransmits",
                t("ipv6.dadTransmitCount"),
                form.ipv6_dup_addr_detect_transmits,
                (ipv6_dup_addr_detect_transmits) => update({ ipv6_dup_addr_detect_transmits }),
                ranges?.dup_addr_detect_transmits,
              )}

              <div className="space-y-2">
                <Label htmlFor="vti-ipv6SourceValidation">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="vti-ipv6SourceValidation"
                  value={form.ipv6_source_validation}
                  names={vtiValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  onValueChange={(ipv6_source_validation) => update({ ipv6_source_validation })}
                />
              </div>

              {checkField("vti-ipv6DisableForwarding", t("ipv6.disableIpv6Forwarding"), form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }))}
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("advanced.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="vti-mirrorIngress">{t("advanced.mirrorIngress")}</Label>
                  <InterfaceSelect
                    id="vti-mirrorIngress"
                    value={form.mirror_ingress}
                    onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vti-mirrorEgress">{t("advanced.mirrorEgress")}</Label>
                  <InterfaceSelect
                    id="vti-mirrorEgress"
                    value={form.mirror_egress}
                    onValueChange={(mirror_egress) => update({ mirror_egress })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vti-redirect">{t("advanced.redirectTo")}</Label>
                  <InterfaceSelect
                    id="vti-redirect"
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
