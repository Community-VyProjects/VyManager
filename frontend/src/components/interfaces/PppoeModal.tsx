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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { pppoeService, type PppoeCapabilities, type PppoeInterface } from "@/lib/api/pppoe";
import {
  ADJUST_MSS_RANGE,
  CLAMP_MSS_TO_PMTU,
  DEFAULT_ROUTE_DISTANCE_RANGE,
  DESCRIPTION_MAX,
  HOLDOFF_RANGE,
  IDLE_TIMEOUT_RANGE,
  MASKED_SECRET,
  MRU_RANGE,
  MTU_RANGE,
  PD_LENGTH_RANGE,
  SLA_ID_RANGE,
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
import { thrownMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import type { NumberRange } from "@/lib/validators/number-range";

type PppoeTab = "basic" | "ppp" | "routing" | "ip" | "ipv6" | "dhcpv6" | "mirror";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<PppoeProblemKey, PppoeTab> = {
  nameRequired: "basic",
  namePattern: "basic",
  nameExists: "basic",
  descriptionTooLong: "basic",
  sourceInterfaceRequired: "basic",
  accessConcentratorInvalid: "basic",
  serviceNameInvalid: "basic",
  redirectSelf: "basic",
  authenticationIncomplete: "ppp",
  usernameNotAscii: "ppp",
  usernameTooLong: "ppp",
  passwordMask: "ppp",
  passwordContainsMask: "ppp",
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
  ipAdjustMssRange: "ip",
  ipv6AdjustMssRange: "ipv6",
  interfaceIdentifierInvalid: "ipv6",
  duidInvalid: "dhcpv6",
  pdInstanceRequired: "dhcpv6",
  pdInstanceInvalid: "dhcpv6",
  pdInstanceDuplicate: "dhcpv6",
  pdLengthRange: "dhcpv6",
  pdInterfaceRequired: "dhcpv6",
  pdInterfaceDuplicate: "dhcpv6",
  pdAddressInvalid: "dhcpv6",
  pdSlaIdRange: "dhcpv6",
  mirrorSelf: "mirror",
  mirrorWithRedirect: "mirror",
};

/** adjust-mss mode: none, the clamp keyword, or a typed number. */
const mssMode = (value: string) => (!value ? "none" : value === CLAMP_MSS_TO_PMTU ? "keyword" : "custom");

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
  const isEdit = !!existing;
  const original = existing ?? null;

  // The form as loaded: its prefix-delegation ids stay reserved while the edit lasts.
  const [loaded] = useState<PppoeForm>(() => pppoeForm(original, existingInterfaces));
  const [form, setForm] = useState<PppoeForm>(loaded);
  const [ipMssCustom, setIpMssCustom] = useState(() => mssMode(form.ip_adjust_mss) === "custom");
  const [ipv6MssCustom, setIpv6MssCustom] = useState(() => mssMode(form.ipv6_adjust_mss) === "custom");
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
  const problemText = (p: PppoeProblem) =>
    p.key === "nameRequired" ? tc("interfaceNameRequired") : t(`modal.errors.${p.key}`, p.values);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = pppoeProblem(original, form, capabilities, { existingNames: existingInterfaces });
    if (issue) {
      setTab(PROBLEM_TAB[issue.key]);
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
      setError(thrownMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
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
  const rangeText = (range: NumberRange) => tc("rangePlaceholder", { min: range.min, max: range.max });
  /** The device default as the placeholder, or the range until capabilities load. */
  const defaultText = (leaf: keyof PppoeCapabilities["defaults"], range: NumberRange) => {
    const value = pppoeDefault(capabilities, leaf);
    return value ? t("modal.defaultPlaceholder", { value }) : rangeText(range);
  };

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
    labelClassName?: string,
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id} className={labelClassName}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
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

          <div className="mt-4">
            <FormErrorLine message={error} />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as PppoeTab)} className="mt-2">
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
                    maxLength={DESCRIPTION_MAX}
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
                  <Input
                    id="pppoe-pass"
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onFocus={(e) => {
                      // Typing or pasting over the mask replaces it.
                      if (e.target.value === MASKED_SECRET) e.target.select();
                    }}
                    onChange={(e) => update({ password: e.target.value })}
                  />
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-4">
                {numberField("pppoe-mtu", "MTU", form.mtu, (mtu) => update({ mtu }), defaultText("mtu", MTU_RANGE))}
                {numberField("pppoe-mru", "MRU", form.mru, (mru) => update({ mru }), rangeText(MRU_RANGE))}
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
                  rangeText(HOLDOFF_RANGE))}
                {numberField("pppoe-idle", t("ppp.idleTimeout"), form.idle_timeout,
                  (idle_timeout) => update({ idle_timeout }), rangeText(IDLE_TIMEOUT_RANGE))}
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
                defaultText("default_route_distance", DEFAULT_ROUTE_DISTANCE_RANGE))}
              {checkField("pppoe-no-peer-dns", t("routing.noPeerDns"), form.no_peer_dns,
                (no_peer_dns) => update({ no_peer_dns }))}
            </TabsContent>

            {/* IP */}
            <TabsContent value="ip" className="space-y-4 mt-4">
              {adjustMssField("pppoe-ip-mss", form.ip_adjust_mss, ipMssCustom, setIpMssCustom,
                (ip_adjust_mss) => update({ ip_adjust_mss }))}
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
              {adjustMssField("pppoe-ipv6-mss", form.ipv6_adjust_mss, ipv6MssCustom, setIpv6MssCustom,
                (ipv6_adjust_mss) => update({ ipv6_adjust_mss }))}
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
                      pd: [...f.pd, { instance: nextPdInstance(f.pd, loaded.pd), length: "", interfaces: [] }],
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
                      (instance) => updatePd(idx, { instance }), "")}
                    {numberField(`pppoe-pd-${idx}-length`, t("dhcpv6.prefixLength"), pd.length,
                      (length) => updatePd(idx, { length }), defaultText("dhcpv6_pd_length", PD_LENGTH_RANGE))}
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
                          (address) => updatePdInterface(idx, ifaceIdx, { address }), "", "text-xs")}
                        {numberField(`pppoe-pd-${idx}-if-${ifaceIdx}-sla`, "SLA ID", di.sla_id,
                          (sla_id) => updatePdInterface(idx, ifaceIdx, { sla_id }), rangeText(SLA_ID_RANGE), "text-xs")}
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
