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
  interfaceForm,
  interfaceProblem,
  maxDnsRetrySupported,
  peerRequiredOnCreate,
  wireguardRange,
  type InterfaceForm,
} from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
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
    if (generatedPublicKey) {
      await navigator.clipboard.writeText(generatedPublicKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const write = modalWriteKind(existing);
    const issue = interfaceProblem(existing ?? null, form, capabilities, interfaces);
    if (issue) {
      setError(problemText(issue));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && existing) {
        await wireguardService.updateInterface(existing, form, capabilities);
      } else {
        await wireguardService.createInterface(form, capabilities);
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
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="basic">{t("interfaceModal.tabBasic")}</TabsTrigger>
                <TabsTrigger value="advanced">{t("interfaceModal.tabAdvanced")}</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="space-y-4 mt-4">
                {isEdit && (
                  <div className={`flex items-center space-x-2 rounded-lg border p-3 ${form.disabled ? 'border-amber-500/50 bg-amber-500/5' : ''}`}>
                    <Checkbox
                      id="wg-disabled"
                      checked={form.disabled}
                      onCheckedChange={(checked) => update({ disabled: checked === true })}
                    />
                    <div className="flex-1">
                      <Label htmlFor="wg-disabled" className="cursor-pointer">
                        {t("interfaceModal.disableInterface")}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {t("interfaceModal.disableInterfaceHint")}
                      </p>
                    </div>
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
                  <p className="text-xs text-muted-foreground">
                    {isEdit
                      ? t("interfaceModal.nameLocked")
                      : t("interfaceModal.nameFormat")}
                  </p>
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
                  <p className="text-xs text-muted-foreground">
                    {isEdit
                      ? t("interfaceModal.privateKeyEditHint")
                      : t("interfaceModal.privateKeyCreateHint")}
                  </p>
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

                <div className="space-y-2">
                  <Label htmlFor="wg-addresses">
                    {isEdit ? t("interfaceModal.addresses") : t("interfaceModal.addressesOptional")}
                  </Label>
                  <Input
                    id="wg-addresses"
                    value={form.addresses}
                    onChange={(e) => update({ addresses: e.target.value })}
                    placeholder="10.0.0.1/24, fd00::1/64"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("interfaceModal.addressesHint")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wg-port">{t("interfaceModal.listenPort")}</Label>
                  {numberInput("wg-port", form.port, (port) => update({ port }), wireguardRange(capabilities, "port"))}
                </div>
              </TabsContent>

              <TabsContent value="advanced" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="wg-mtu">{t("interfaceModal.mtuOptional")}</Label>
                  {numberInput("wg-mtu", form.mtu, (mtu) => update({ mtu }), wireguardRange(capabilities, "mtu"))}
                  <p className="text-xs text-muted-foreground">
                    {t("interfaceModal.mtuHint")}
                  </p>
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

                <div className="space-y-2 rounded-lg border p-3">
                  <Label htmlFor="wg-mss">{t("interfaceModal.mssClamping")}</Label>
                  <Select value={form.mssMode} onValueChange={(mssMode) => update({ mssMode })}>
                    <SelectTrigger id="wg-mss">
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
                  {form.mssMode === MSS_CUSTOM && (
                    <Input
                      id="wg-mssValue"
                      aria-label={t("interfaceModal.mssCustom")}
                      inputMode="numeric"
                      value={form.mssCustom}
                      onChange={(e) => update({ mssCustom: e.target.value })}
                      placeholder={rangeHint(wireguardRange(capabilities, "adjust_mss"))}
                    />
                  )}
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
