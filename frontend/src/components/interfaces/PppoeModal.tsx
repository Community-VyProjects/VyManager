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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { AdjustMssField } from "@/components/interfaces/AdjustMssField";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { pppoeService, type PppoeCapabilities, type PppoeInterface } from "@/lib/api/pppoe";
import {
  nextPdInstance,
  pppoeDefault,
  pppoeDhcpv6Address,
  pppoeForm,
  pppoeProblem,
  pppoeSupports,
  pppoeValues,
  type PppoeForm,
  type PppoePdInstanceForm,
  type PppoePdInterfaceForm,
  type PppoeProblem,
  type PppoeProblemKey,
} from "@/lib/api/pppoe-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import { useProblemLists } from "@/components/network/EthernetSubInterfaceFields";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import type { NumberRange } from "@/lib/validators/number-range";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

type PppoeTab = "basic" | "ppp" | "routing" | "ip" | "ipv6" | "dhcpv6" | "mirror";

/** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
const PROBLEM_TAB: Record<Exclude<PppoeProblemKey, "capabilitiesMissing">, PppoeTab> = {
  nameRequired: "basic",
  namePattern: "basic",
  nameExists: "basic",
  descriptionQuote: "basic",
  descriptionTooLong: "basic",
  descriptionMultiline: "basic",
  sourceInterfaceRequired: "basic",
  accessConcentratorInvalid: "basic",
  serviceNameInvalid: "basic",
  redirectSelf: "basic",
  authenticationIncomplete: "ppp",
  usernameNotAscii: "ppp",
  usernameTooLong: "ppp",
  secretIsMask: "ppp",
  secretContainsMask: "ppp",
  passwordNotAscii: "ppp",
  passwordTooLong: "ppp",
  mtuRange: "ppp",
  mruRange: "ppp",
  mruAboveMtu: "ppp",
  localAddressInvalid: "ppp",
  remoteAddressInvalid: "ppp",
  holdoffRange: "ppp",
  idleTimeoutRange: "ppp",
  hostUniqInvalid: "ppp",
  onDemandWithVrf: "routing",
  defaultRouteDistanceRange: "routing",
  ipAdjustMssInvalid: "ip",
  ipv6AdjustMssInvalid: "ipv6",
  interfaceIdentifierInvalid: "ipv6",
  duidInvalid: "dhcpv6",
  pdInstanceRequired: "dhcpv6",
  pdInstanceRange: "dhcpv6",
  pdInstanceDuplicate: "dhcpv6",
  pdLengthRange: "dhcpv6",
  pdInterfaceRequired: "dhcpv6",
  pdInterfaceDuplicate: "dhcpv6",
  pdAddressRange: "dhcpv6",
  pdSlaIdRange: "dhcpv6",
  mirrorSelf: "mirror",
  mirrorWithRedirect: "mirror",
};

interface PppoeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: PppoeCapabilities | null;
  /** Names of the configured PPPoE interfaces. */
  existingInterfaces: string[];
  existing?: PppoeInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function PppoeModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingInterfaces,
  existing,
}: PppoeModalProps) {
  const t = useTranslations("pppoe");
  const tc = useTranslations("common");
  const te = useTranslations("ethernet");
  const rangeLabels = {
    mtuRange: "MTU",
    mruRange: "MRU",
    holdoffRange: t("ppp.holdoff"),
    idleTimeoutRange: t("ppp.idleTimeout"),
    defaultRouteDistanceRange: t("routing.defaultRouteDistance"),
  };
  const list = useProblemLists();
  const ranges = capabilities?.ranges;
  const isEdit = !!existing;
  const original = existing ?? null;

  // The form as loaded: its prefix-delegation ids stay reserved while the edit lasts.
  const [loaded] = useState<PppoeForm>(() => pppoeForm(original, existingInterfaces));
  const [form, setForm] = useState<PppoeForm>(loaded);
  const [tab, setTab] = useState<PppoeTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // An interface cannot run over, mirror to or redirect to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<PppoeForm>) => setForm((f) => ({ ...f, ...patch }));

  const updatePd = (index: number, patch: Partial<PppoePdInstanceForm>) =>
    setForm((f) => ({ ...f, pd: f.pd.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));

  const updatePdInterface = (index: number, ifaceIndex: number, patch: Partial<PppoePdInterfaceForm>) =>
    setForm((f) => ({
      ...f,
      pd: f.pd.map((row, i) =>
        i === index
          ? { ...row, interfaces: row.interfaces.map((iface, j) => (j === ifaceIndex ? { ...iface, ...patch } : iface)) }
          : row,
      ),
    }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: PppoeProblem) => {
    if (isDescriptionProblem(p.problem) || isMirrorProblem(p.problem)) return tc(p.problem, p.params);
    if (p.problem === "nameRequired") return tc("interfaceNameRequired");
    if (isSecretMaskProblem(p.problem)) return tc(p.problem, { field: t("ppp.password") });
    if (p.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (p.problem === "ipAdjustMssInvalid" || p.problem === "ipv6AdjustMssInvalid") {
      return te(`errors.${p.problem}`, { ...p.params, ...list(p.lists) });
    }
    if (isFieldRange(rangeLabels, p.problem)) return tc("rangeError", { field: rangeLabels[p.problem], ...p.params });
    return t(`modal.errors.${p.problem}`, p.params);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = pppoeProblem(original, form, capabilities, { existingNames: existingInterfaces });
    if (issue) {
      if (issue.problem !== "capabilitiesMissing") setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await pppoeService.updateInterface(original, form, capabilities);
      else await pppoeService.createInterface(form, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const dhcpv6Address = pppoeDhcpv6Address(capabilities);
  const identifierSupported = pppoeSupports(capabilities, "ipv6_address_interface_identifier");
  const noRequestDnsSupported = pppoeSupports(capabilities, "dhcpv6_no_request_dns");
  const noRequestDomainNameSupported = pppoeSupports(capabilities, "dhcpv6_no_request_domain_name");
  const none = { label: tc("none"), value: "" };
  const sourceValidationLabels = {
    strict: t("ip.sourceValidationOptions.strict"),
    loose: t("ip.sourceValidationOptions.loose"),
    disable: t("ip.sourceValidationOptions.disable"),
  };
  /** The device default when it is known; without one the field shows its range. */
  const defaultText = (leaf: keyof PppoeCapabilities["defaults"]) => {
    const value = pppoeDefault(capabilities, leaf);
    return value ? tc("defaultPlaceholder", { value }) : undefined;
  };

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range: NumberRange | undefined,
    opts: { placeholder?: string; labelClassName?: string } = {},
  ) => (
    <NumberField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      range={range}
      placeholder={opts.placeholder}
      labelClassName={opts.labelClassName}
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
            <DialogTitle>{isEdit ? t("modal.editTitle") : t("modal.createTitle")}</DialogTitle>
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

          <Tabs value={tab} onValueChange={(v) => setTab(v as PppoeTab)} className="mt-4">
            <TabsList className="grid w-full grid-cols-7">
              <TabsTrigger value="basic">{t("tabs.basic")}</TabsTrigger>
              <TabsTrigger value="ppp">PPP</TabsTrigger>
              <TabsTrigger value="routing">{t("tabs.routing")}</TabsTrigger>
              <TabsTrigger value="ip">IP</TabsTrigger>
              <TabsTrigger value="ipv6">IPv6</TabsTrigger>
              <TabsTrigger value="dhcpv6">DHCPv6</TabsTrigger>
              <TabsTrigger value="mirror">{t("tabs.mirror")}</TabsTrigger>
            </TabsList>

            {/* Basic */}
            <TabsContent value="basic" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pppoe-name">
                    {t("basic.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                  </Label>
                  <Input
                    id="pppoe-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="pppoe0"
                    disabled={lockedName.disabled}
                    className={lockedName.disabled ? "bg-muted" : undefined}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pppoe-desc">{tc("description")}</Label>
                  <Input
                    id="pppoe-desc"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={tc("optionalDescription")}
                    maxLength={DESCRIPTION_MAX_BYTES}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pppoe-source">
                  {tc("sourceInterface")} <span className="text-destructive">*</span>
                </Label>
                <InterfaceSelect
                  id="pppoe-source"
                  value={form.source_interface}
                  onValueChange={(source_interface) => update({ source_interface })}
                  filter={notSelf}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pppoe-ac">{t("basic.accessConcentrator")}</Label>
                  <Input
                    id="pppoe-ac"
                    value={form.access_concentrator}
                    onChange={(e) => update({ access_concentrator: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pppoe-service">{t("basic.serviceName")}</Label>
                  <Input
                    id="pppoe-service"
                    value={form.service_name}
                    onChange={(e) => update({ service_name: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pppoe-vrf">VRF</Label>
                  <VrfSelect id="pppoe-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pppoe-redirect">{t("basic.redirectInterface")}</Label>
                  <InterfaceSelect
                    id="pppoe-redirect"
                    value={form.redirect}
                    onValueChange={(redirect) => update({ redirect })}
                    filter={notSelf}
                    noneOption={none}
                  />
                </div>
              </div>

              {checkField("pppoe-disable", t("basic.disableInterface"), form.disabled, (disabled) => update({ disabled }))}
            </TabsContent>

            {/* PPP */}
            <TabsContent value="ppp" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pppoe-user">{t("ppp.username")}</Label>
                  <Input
                    id="pppoe-user"
                    value={form.username}
                    onChange={(e) => update({ username: e.target.value })}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pppoe-pass">{t("ppp.password")}</Label>
                  <SecretInput
                    id="pppoe-pass"
                    value={form.password}
                    onChange={(e) => update({ password: e.target.value })}
                  />
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-4">
                {numberField("pppoe-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), ranges?.mtu, { placeholder: defaultText("mtu") })}
                {numberField("pppoe-mru", "MRU", form.mru, (mru) => update({ mru }), ranges?.mru)}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pppoe-local">{t("ppp.localAddress")}</Label>
                  <Input
                    id="pppoe-local"
                    value={form.local_address}
                    onChange={(e) => update({ local_address: e.target.value })}
                    placeholder={t("modal.examplePlaceholder", { value: "10.0.0.1" })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pppoe-remote">{t("ppp.remoteAddress")}</Label>
                  <Input
                    id="pppoe-remote"
                    value={form.remote_address}
                    onChange={(e) => update({ remote_address: e.target.value })}
                    placeholder={t("modal.examplePlaceholder", { value: "10.0.0.2" })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                {numberField("pppoe-holdoff", t("ppp.holdoff"), form.holdoff, (holdoff) => update({ holdoff }),
                  ranges?.holdoff)}
                {numberField("pppoe-idle", t("ppp.idleTimeout"), form.idle_timeout,
                  (idle_timeout) => update({ idle_timeout }), ranges?.idle_timeout)}
                <div className="space-y-2">
                  <Label htmlFor="pppoe-hostuniq">{t("ppp.hostUniq")}</Label>
                  <Input
                    id="pppoe-hostuniq"
                    value={form.host_uniq}
                    onChange={(e) => update({ host_uniq: e.target.value })}
                    className="font-mono"
                  />
                </div>
              </div>
            </TabsContent>

            {/* Routing */}
            <TabsContent value="routing" className="space-y-4 mt-4">
              {checkField("pppoe-on-demand", t("routing.connectOnDemand"), form.connect_on_demand,
                (connect_on_demand) => update({ connect_on_demand }))}
              {checkField("pppoe-no-default-route", t("routing.noDefaultRoute"), form.no_default_route,
                (no_default_route) => update({ no_default_route }))}
              {numberField("pppoe-drd", t("routing.defaultRouteDistance"), form.default_route_distance,
                (default_route_distance) => update({ default_route_distance }),
                ranges?.default_route_distance, { placeholder: defaultText("default_route_distance") })}
              {checkField("pppoe-no-peer-dns", t("routing.noPeerDns"), form.no_peer_dns,
                (no_peer_dns) => update({ no_peer_dns }))}
            </TabsContent>

            {/* IP */}
            <TabsContent value="ip" className="space-y-4 mt-4">
              <AdjustMssField
                id="pppoe-ip-mss"
                value={form.ip_adjust_mss}
                onChange={(ip_adjust_mss) => update({ ip_adjust_mss })}
                range={ranges?.adjust_mss}
                keywords={capabilities?.values.adjust_mss_keywords}
              />
              {checkField("pppoe-ip-disable-forwarding", t("ip.disableIpv4Forwarding"), form.ip_disable_forwarding,
                (ip_disable_forwarding) => update({ ip_disable_forwarding }))}
              <div className="space-y-2">
                <Label htmlFor="pppoe-srcval">{t("ip.sourceValidation")}</Label>
                <NamedListSelect
                  id="pppoe-srcval"
                  value={form.ip_source_validation}
                  names={pppoeValues(capabilities, "source_validation")}
                  labels={sourceValidationLabels}
                  noneLabel={tc("notSet")}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>
            </TabsContent>

            {/* IPv6 */}
            <TabsContent value="ipv6" className="space-y-4 mt-4">
              {checkField("pppoe-ipv6-autoconf", t("ipv6.addressAutoconf"), form.ipv6_address_autoconf,
                (ipv6_address_autoconf) => update({ ipv6_address_autoconf }))}
              {dhcpv6Address && checkField(
                "pppoe-address-dhcpv6",
                t("ipv6.requestDhcpv6Address"),
                form.addresses.includes(dhcpv6Address),
                (on) => update({
                  addresses: on
                    ? [...form.addresses, dhcpv6Address]
                    : form.addresses.filter((value) => value !== dhcpv6Address),
                }),
              )}
              <AdjustMssField
                id="pppoe-ipv6-mss"
                value={form.ipv6_adjust_mss}
                onChange={(ipv6_adjust_mss) => update({ ipv6_adjust_mss })}
                range={ranges?.adjust_mss}
                keywords={capabilities?.values.adjust_mss_keywords}
              />
              {checkField("pppoe-ipv6-disable-forwarding", t("ipv6.disableIpv6Forwarding"), form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }))}
              {identifierSupported && (
                <div className="space-y-2">
                  <Label htmlFor="pppoe-ipv6-iid">{t("ipv6.interfaceIdentifier")}</Label>
                  <Input
                    id="pppoe-ipv6-iid"
                    value={form.ipv6_address_interface_identifier}
                    onChange={(e) => update({ ipv6_address_interface_identifier: e.target.value })}
                    placeholder="::1"
                    className="font-mono"
                  />
                </div>
              )}
            </TabsContent>

            {/* DHCPv6 */}
            <TabsContent value="dhcpv6" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="pppoe-duid">DUID</Label>
                <Input
                  id="pppoe-duid"
                  value={form.dhcpv6_duid}
                  onChange={(e) => update({ dhcpv6_duid: e.target.value })}
                  placeholder={t("modal.examplePlaceholder", { value: "00:01:00:01:27:71:db:f0:00:50:56:bf:c5:6d" })}
                  className="font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                {checkField("pppoe-dhcpv6-no-release", t("dhcpv6.noRelease"), form.dhcpv6_no_release,
                  (dhcpv6_no_release) => update({ dhcpv6_no_release }))}
                {checkField("pppoe-dhcpv6-rapid-commit", t("dhcpv6.rapidCommit"), form.dhcpv6_rapid_commit,
                  (dhcpv6_rapid_commit) => update({ dhcpv6_rapid_commit }))}
                {checkField("pppoe-dhcpv6-temporary", t("dhcpv6.temporaryAddress"), form.dhcpv6_temporary,
                  (dhcpv6_temporary) => update({ dhcpv6_temporary }))}
                {checkField("pppoe-dhcpv6-parameters-only", t("dhcpv6.parametersOnly"), form.dhcpv6_parameters_only,
                  (dhcpv6_parameters_only) => update({ dhcpv6_parameters_only }))}
                {noRequestDnsSupported && checkField("pppoe-dhcpv6-no-request-dns", t("dhcpv6.noRequestDns"),
                  form.dhcpv6_no_request_dns, (dhcpv6_no_request_dns) => update({ dhcpv6_no_request_dns }))}
                {noRequestDomainNameSupported && checkField(
                  "pppoe-dhcpv6-no-request-domain-name",
                  t("dhcpv6.noRequestDomainName"),
                  form.dhcpv6_no_request_domain_name,
                  (dhcpv6_no_request_domain_name) => update({ dhcpv6_no_request_domain_name }),
                )}
              </div>

              <Separator />

              <div className="flex items-center justify-between">
                <p className="font-medium">{t("dhcpv6.prefixDelegation")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      pd: [...f.pd, { instance: nextPdInstance(f.pd, loaded.pd, capabilities), length: "", interfaces: [] }],
                    }))
                  }
                >
                  <Plus className="h-4 w-4 mr-1" /> {t("dhcpv6.addPdInstance")}
                </Button>
              </div>

              {form.pd.length === 0 && (
                <p className="text-xs text-muted-foreground">{t("dhcpv6.noPdInstances")}</p>
              )}

              {form.pd.map((pd, idx) => (
                <div key={idx} className="rounded-lg border p-3 space-y-3 bg-muted/20">
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end">
                    {numberField(`pppoe-pd-${idx}-instance`, t("dhcpv6.instance"), pd.instance,
                      (instance) => updatePd(idx, { instance }), ranges?.pd_id)}
                    {numberField(`pppoe-pd-${idx}-length`, t("dhcpv6.prefixLength"), pd.length,
                      (length) => updatePd(idx, { length }), ranges?.pd_length, { placeholder: defaultText("dhcpv6_pd_length") })}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setForm((f) => ({ ...f, pd: f.pd.filter((_, i) => i !== idx) }))}
                      aria-label={t("dhcpv6.removePdInstance")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">{t("dhcpv6.delegatedInterfaces")}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          updatePd(idx, { interfaces: [...pd.interfaces, { name: "", address: "", sla_id: "" }] })
                        }
                      >
                        <Plus className="h-3 w-3 mr-1" /> {tc("addInterface")}
                      </Button>
                    </div>
                    {pd.interfaces.length === 0 && (
                      <p className="text-xs text-muted-foreground">{t("dhcpv6.noDelegatedInterfaces")}</p>
                    )}
                    {pd.interfaces.map((di, ifaceIdx) => (
                      <div key={ifaceIdx} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
                        <div className="space-y-2">
                          <Label htmlFor={`pppoe-pd-${idx}-if-${ifaceIdx}-name`} className="text-xs">
                            {t("dhcpv6.interface")}
                          </Label>
                          <InterfaceSelect
                            id={`pppoe-pd-${idx}-if-${ifaceIdx}-name`}
                            value={di.name}
                            onValueChange={(name) => updatePdInterface(idx, ifaceIdx, { name })}
                          />
                        </div>
                        {numberField(`pppoe-pd-${idx}-if-${ifaceIdx}-address`, t("dhcpv6.address"), di.address,
                          (address) => updatePdInterface(idx, ifaceIdx, { address }), ranges?.pd_interface_address, { labelClassName: "text-xs" })}
                        {numberField(`pppoe-pd-${idx}-if-${ifaceIdx}-sla`, "SLA ID", di.sla_id,
                          (sla_id) => updatePdInterface(idx, ifaceIdx, { sla_id }), ranges?.pd_sla_id, { labelClassName: "text-xs" })}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            updatePd(idx, { interfaces: pd.interfaces.filter((_, j) => j !== ifaceIdx) })
                          }
                          aria-label={t("dhcpv6.removeDelegatedInterface")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </TabsContent>

            {/* Mirror */}
            <TabsContent value="mirror" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="pppoe-mirror-in">{t("mirror.ingress")}</Label>
                <InterfaceSelect
                  id="pppoe-mirror-in"
                  value={form.mirror_ingress}
                  onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                  filter={notSelf}
                  noneOption={none}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pppoe-mirror-out">{t("mirror.egress")}</Label>
                <InterfaceSelect
                  id="pppoe-mirror-out"
                  value={form.mirror_egress}
                  onValueChange={(mirror_egress) => update({ mirror_egress })}
                  filter={notSelf}
                  noneOption={none}
                />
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
