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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Separator } from "@/components/ui/separator";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import {
  AlertCircle,
  Key,
  Settings,
  Loader2,
  Copy,
  Check,
  Eye,
  EyeOff,
  Sparkles,
} from "lucide-react";
import {
  wireguardService,
  type WireGuardCapabilities,
  type WireGuardInterface,
  type WireGuardRange,
} from "@/lib/api/wireguard";
import {
  MSS_CUSTOM,
  MSS_NONE,
  NO_INTERFACE_DRAFTS,
  interfaceForm,
  interfaceProblem,
  interfaceWithDrafts,
  maxDnsRetrySupported,
  peerRequiredOnCreate,
  wireguardRange,
  type InterfaceDrafts,
  type InterfaceForm,
  type InterfaceIpForm,
  type InterfaceIpv6Form,
} from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { useWireGuardProblemText } from "./wireguard-problem";

interface InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: WireGuardCapabilities | null;
  /** Every configured WireGuard interface (names and listen ports in use). */
  interfaces: WireGuardInterface[];
  existing?: WireGuardInterface | null;
}

/** Seeded from props on mount; the page remounts it (a new `key`) on every open. */
export function InterfaceModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  interfaces,
  existing,
}: InterfaceModalProps) {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();
  const isEdit = modalIsEdit(existing);

  const [form, setForm] = useState<InterfaceForm>(() =>
    interfaceForm(existing ?? null, capabilities, interfaces.map((i) => i.name))
  );
  const update = (patch: Partial<InterfaceForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateIp = (patch: Partial<InterfaceIpForm>) => setForm((f) => ({ ...f, ip: { ...f.ip, ...patch } }));
  const updateIpv6 = (patch: Partial<InterfaceIpv6Form>) => setForm((f) => ({ ...f, ipv6: { ...f.ipv6, ...patch } }));
  const [drafts, setDrafts] = useState<InterfaceDrafts>(NO_INTERFACE_DRAFTS);
  const name = form.name;

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [generatedPublicKey, setGeneratedPublicKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const lockedName = lockedIdentity(existing, (i) => i.name, name);
  const peerRequired = !isEdit && peerRequiredOnCreate(capabilities);
  const mssKeywords = capabilities?.values.adjust_mss ?? [];
  const sourceValidationValues = capabilities?.values.source_validation ?? [];
  const acceptDadValues = capabilities?.values.accept_dad ?? [];
  const noneItem = { label: tc("none"), value: "" };
  // An interface cannot mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;
  const rangeHint = (range: WireGuardRange | undefined) => (range ? tc("rangePlaceholder", { ...range }) : undefined);

  // A close while the save runs would drop a failed save's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleGenerateKey = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await wireguardService.generateKeypair();
      update({ privateKey: result.private_key });
      setGeneratedPublicKey(result.public_key);
    } catch (err) {
      setError(thrownMessage(err, t("interfaceModal.generateKeypairFailed")));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyPublicKey = async () => {
    if (generatedPublicKey && (await copyText(generatedPublicKey))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const write = modalWriteKind(existing);
    const saved = interfaceWithDrafts(form, drafts);
    const issue = interfaceProblem(existing ?? null, saved, capabilities, interfaces);
    if (issue) {
      setError(problemText(issue));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && existing) {
        await wireguardService.updateInterface(existing, saved, capabilities);
      } else {
        await wireguardService.createInterface(saved, capabilities);
      }
    } catch (err) {
      setError(thrownMessage(err, isEdit ? t("interfaceModal.updateFailed") : t("interfaceModal.createFailed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const numberInput = (id: string, value: string, onChange: (value: string) => void, range?: WireGuardRange) => (
    <Input
      id={id}
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={rangeHint(range)}
    />
  );

  const numberField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    range?: WireGuardRange,
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {numberInput(id, value, onChange, range)}
    </div>
  );

  const checkField = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <div className="flex items-center space-x-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal cursor-pointer">{label}</Label>
    </div>
  );

  /** `adjust-mss`: default, a capability keyword, or a number in `ranges.adjust_mss`. */
  const mssField = (
    id: string,
    mode: string,
    custom: string,
    onChange: (patch: { mssMode?: string; mssCustom?: string }) => void,
  ) => (
    <div className="space-y-2 rounded-lg border p-3">
      <Label htmlFor={id}>{t("interfaceModal.mssClamping")}</Label>
      <Select value={mode} onValueChange={(mssMode) => onChange({ mssMode })}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={MSS_NONE}>{tc("default")}</SelectItem>
          {mssKeywords.map((keyword) => (
            <SelectItem key={keyword} value={keyword}>{keyword}</SelectItem>
          ))}
          <SelectItem value={MSS_CUSTOM}>{t("interfaceModal.mssCustom")}</SelectItem>
        </SelectContent>
      </Select>
      {mode === MSS_CUSTOM && (
        <Input
          id={`${id}Value`}
          aria-label={t("interfaceModal.mssCustom")}
          inputMode="numeric"
          value={custom}
          onChange={(e) => onChange({ mssCustom: e.target.value })}
          placeholder={rangeHint(wireguardRange(capabilities, "adjust_mss"))}
        />
      )}
    </div>
  );

  const valueSelect = (id: string, label: string, value: string, names: string[], onChange: (value: string) => void) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <NamedListSelect id={id} value={value} names={names} noneLabel={tc("default")} onValueChange={onChange} />
    </div>
  );

  const interfacePick = (id: string, label: string, value: string, onChange: (value: string) => void) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <InterfaceSelect id={id} value={value} onValueChange={onChange} filter={notSelf} noneOption={noneItem} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? (
              <Settings className="h-5 w-5 text-primary" />
            ) : (
              <Key className="h-5 w-5 text-primary" />
            )}
            {isEdit ? t("interfaceModal.editTitle", { name: existing.name }) : t("interfaceModal.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("interfaceModal.editDescription")
              : t("interfaceModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 gap-4">
          <ScrollArea className="flex-1 min-h-0 pr-4">
            <Tabs defaultValue="basic" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="basic">{t("interfaceModal.tabBasic")}</TabsTrigger>
                <TabsTrigger value="advanced">{t("interfaceModal.tabAdvanced")}</TabsTrigger>
                <TabsTrigger value="ip">{t("interfaceModal.tabIp")}</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="space-y-4 mt-4">
                {isEdit && (
                  <div className={`flex items-center space-x-2 rounded-lg border p-3 ${form.disabled ? 'border-amber-500/50 bg-amber-500/5' : ''}`}>
                    <Checkbox
                      id="wg-disabled"
                      checked={form.disabled}
                      onCheckedChange={(checked) => update({ disabled: checked === true })}
                    />
                    <Label htmlFor="wg-disabled" className="cursor-pointer">
                      {t("interfaceModal.disableInterface")}
                    </Label>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="wg-name">{t("interfaceModal.interfaceName")}</Label>
                  <Input
                    id="wg-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="wg0"
                    disabled={lockedName.disabled}
                    className={lockedName.disabled ? "bg-muted" : undefined}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wg-description">{t("interfaceModal.descriptionOptional")}</Label>
                  <Input
                    id="wg-description"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={t("interfaceModal.descriptionPlaceholder")}
                    maxLength={capabilities?.limits.description_max}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wg-privateKey">{t("interfaceModal.privateKey")}</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="wg-privateKey"
                        type={showPrivateKey ? "text" : "password"}
                        autoComplete="new-password"
                        value={form.privateKey}
                        onChange={(e) => {
                          update({ privateKey: e.target.value });
                          setGeneratedPublicKey(null);
                        }}
                        placeholder={
                          isEdit
                            ? t("interfaceModal.keepKeyPlaceholder")
                            : t("interfaceModal.privateKeyPlaceholder")
                        }
                        className="pr-10 font-mono text-sm"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-0 top-0 h-full px-3"
                        onClick={() => setShowPrivateKey(!showPrivateKey)}
                        aria-label={showPrivateKey ? t("keyVisibility.hide") : t("keyVisibility.show")}
                      >
                        {showPrivateKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleGenerateKey}
                      disabled={generating || loading}
                      className="gap-2"
                    >
                      {generating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {isEdit ? t("interfaceModal.regenerate") : t("interfaceModal.generate")}
                    </Button>
                  </div>
                </div>

                {generatedPublicKey && (
                  <div className="rounded-lg bg-green-500/10 border border-green-500/20 p-3">
                    <div className="flex items-center justify-between mb-1">
                      <Label className="text-sm font-medium text-green-600">
                        {isEdit
                          ? t("interfaceModal.newPublicKeyShare")
                          : t("interfaceModal.publicKeyShare")}
                      </Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleCopyPublicKey}
                        className="h-7 gap-1 text-xs"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3" />
                            {t("interfaceModal.copied")}
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            {t("interfaceModal.copy")}
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="font-mono text-xs text-green-700 break-all">
                      {generatedPublicKey}
                    </p>
                  </div>
                )}

                <MultiValueInput
                  id="wg-addresses"
                  label={isEdit ? t("interfaceModal.addresses") : t("interfaceModal.addressesOptional")}
                  values={form.addresses}
                  onChange={(addresses) => update({ addresses })}
                  draft={drafts.addresses}
                  onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
                  placeholder="10.0.0.1/24"
                />

                <div className="space-y-2">
                  <Label htmlFor="wg-port">{t("interfaceModal.listenPort")}</Label>
                  {numberInput("wg-port", form.port, (port) => update({ port }), wireguardRange(capabilities, "port"))}
                </div>
              </TabsContent>

              <TabsContent value="advanced" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="wg-mtu">{t("interfaceModal.mtuOptional")}</Label>
                  {numberInput("wg-mtu", form.mtu, (mtu) => update({ mtu }), wireguardRange(capabilities, "mtu"))}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wg-fwmark">{t("interfaceModal.fwmarkOptional")}</Label>
                  {numberInput("wg-fwmark", form.fwmark, (fwmark) => update({ fwmark }), wireguardRange(capabilities, "fwmark"))}
                </div>

                {maxDnsRetrySupported(capabilities) && (
                  <div className="space-y-2">
                    <Label htmlFor="wg-maxDnsRetry">{t("interfaceModal.maxDnsRetryOptional")}</Label>
                    {numberInput(
                      "wg-maxDnsRetry",
                      form.maxDnsRetry,
                      (maxDnsRetry) => update({ maxDnsRetry }),
                      wireguardRange(capabilities, "max_dns_retry"),
                    )}
                  </div>
                )}

                <div className="flex items-center space-x-2 rounded-lg border p-3">
                  <Checkbox
                    id="wg-perClientThread"
                    checked={form.perClientThread}
                    onCheckedChange={(checked) => update({ perClientThread: checked === true })}
                  />
                  <Label htmlFor="wg-perClientThread" className="cursor-pointer">
                    {t("interfaceModal.perClientThread")}
                  </Label>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wg-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="wg-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
                </div>

                <Separator />

                <h4 className="text-sm font-medium">{t("interfaceModal.mirror")}</h4>
                <div className="grid grid-cols-2 gap-4">
                  {interfacePick("wg-mirrorIngress", t("interfaceModal.mirrorIngress"), form.mirrorIngress,
                    (mirrorIngress) => update({ mirrorIngress }))}
                  {interfacePick("wg-mirrorEgress", t("interfaceModal.mirrorEgress"), form.mirrorEgress,
                    (mirrorEgress) => update({ mirrorEgress }))}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="wg-redirect">{t("interfaceModal.redirect")}</Label>
                  <InterfaceSelect
                    id="wg-redirect"
                    value={form.redirect}
                    onValueChange={(redirect) => update({ redirect })}
                    noneOption={noneItem}
                  />
                </div>
              </TabsContent>

              <TabsContent value="ip" className="space-y-4 mt-4">
                <h4 className="text-sm font-medium">{t("interfaceModal.ipv4Settings")}</h4>
                {mssField("wg-mss", form.mssMode, form.mssCustom, update)}
                <div className="grid grid-cols-2 gap-4">
                  {numberField("wg-arpCacheTimeout", t("interfaceModal.arpCacheTimeout"), form.ip.arpCacheTimeout,
                    (arpCacheTimeout) => updateIp({ arpCacheTimeout }), wireguardRange(capabilities, "arp_cache_timeout"))}
                  {valueSelect("wg-ipSourceValidation", t("interfaceModal.sourceValidation"), form.ip.sourceValidation,
                    sourceValidationValues, (sourceValidation) => updateIp({ sourceValidation }))}
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {checkField("wg-ipDisableArpFilter", t("interfaceModal.disableArpFilter"), form.ip.disableArpFilter,
                    (disableArpFilter) => updateIp({ disableArpFilter }))}
                  {checkField("wg-ipDisableForwarding", t("interfaceModal.disableForwarding"), form.ip.disableForwarding,
                    (disableForwarding) => updateIp({ disableForwarding }))}
                  {checkField("wg-ipEnableArpAccept", t("interfaceModal.enableArpAccept"), form.ip.enableArpAccept,
                    (enableArpAccept) => updateIp({ enableArpAccept }))}
                  {checkField("wg-ipEnableArpAnnounce", t("interfaceModal.enableArpAnnounce"), form.ip.enableArpAnnounce,
                    (enableArpAnnounce) => updateIp({ enableArpAnnounce }))}
                  {checkField("wg-ipEnableArpIgnore", t("interfaceModal.enableArpIgnore"), form.ip.enableArpIgnore,
                    (enableArpIgnore) => updateIp({ enableArpIgnore }))}
                  {checkField("wg-ipEnableDirectedBroadcast", t("interfaceModal.enableDirectedBroadcast"),
                    form.ip.enableDirectedBroadcast, (enableDirectedBroadcast) => updateIp({ enableDirectedBroadcast }))}
                  {checkField("wg-ipEnableProxyArp", t("interfaceModal.enableProxyArp"), form.ip.enableProxyArp,
                    (enableProxyArp) => updateIp({ enableProxyArp }))}
                  {checkField("wg-ipProxyArpPvlan", t("interfaceModal.proxyArpPvlan"), form.ip.proxyArpPvlan,
                    (proxyArpPvlan) => updateIp({ proxyArpPvlan }))}
                </div>

                <Separator />

                <h4 className="text-sm font-medium">{t("interfaceModal.ipv6Settings")}</h4>
                {mssField("wg-ipv6Mss", form.ipv6.mssMode, form.ipv6.mssCustom, updateIpv6)}
                <div className="grid grid-cols-2 gap-4">
                  {valueSelect("wg-ipv6AcceptDad", t("interfaceModal.acceptDad"), form.ipv6.acceptDad, acceptDadValues,
                    (acceptDad) => updateIpv6({ acceptDad }))}
                  {numberField("wg-ipv6DadTransmits", t("interfaceModal.dadTransmits"), form.ipv6.dadTransmits,
                    (dadTransmits) => updateIpv6({ dadTransmits }), wireguardRange(capabilities, "dad_transmits"))}
                  {numberField("wg-ipv6BaseReachableTime", t("interfaceModal.baseReachableTime"),
                    form.ipv6.baseReachableTime, (baseReachableTime) => updateIpv6({ baseReachableTime }),
                    wireguardRange(capabilities, "base_reachable_time"))}
                  {valueSelect("wg-ipv6SourceValidation", t("interfaceModal.sourceValidation"), form.ipv6.sourceValidation,
                    sourceValidationValues, (sourceValidation) => updateIpv6({ sourceValidation }))}
                </div>
                <MultiValueInput
                  id="wg-ipv6Eui64"
                  label={t("interfaceModal.eui64Prefix")}
                  values={form.ipv6.eui64}
                  onChange={(eui64) => updateIpv6({ eui64 })}
                  draft={drafts.eui64}
                  onDraftChange={(eui64) => setDrafts((d) => ({ ...d, eui64 }))}
                  placeholder="2001:db8::/64"
                />
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {checkField("wg-ipv6Autoconf", t("interfaceModal.addressAutoconf"), form.ipv6.autoconf,
                    (autoconf) => updateIpv6({ autoconf }))}
                  {checkField("wg-ipv6NoDefaultLinkLocal", t("interfaceModal.noDefaultLinkLocal"),
                    form.ipv6.noDefaultLinkLocal, (noDefaultLinkLocal) => updateIpv6({ noDefaultLinkLocal }))}
                  {checkField("wg-ipv6DisableForwarding", t("interfaceModal.disableForwarding"), form.ipv6.disableForwarding,
                    (disableForwarding) => updateIpv6({ disableForwarding }))}
                </div>
              </TabsContent>
            </Tabs>
          </ScrollArea>

          {peerRequired && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 p-3">
              <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-700">
                {t.rich("interfaceModal.peerRequiredNotice", {
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </p>
            </div>
          )}

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading || peerRequired}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                t("interfaceModal.createInterface")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
