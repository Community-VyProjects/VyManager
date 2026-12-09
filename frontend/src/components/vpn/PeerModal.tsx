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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  UserPlus,
  UserCog,
  Loader2,
  Eye,
  EyeOff,
  Sparkles,
  Ban,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  wireguardService,
  type WireGuardCapabilities,
  type WireGuardInterface,
  type WireGuardPeer,
  type WireGuardRange,
} from "@/lib/api/wireguard";
import {
  MASKED_SECRET,
  hostNameSupported,
  peerForm,
  peerProblem,
  wireguardRange,
  type PeerForm,
} from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { useWireGuardProblemText } from "./wireguard-problem";

interface PeerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: WireGuardInterface | null;
  /** The interface's own public key, when the page could read it. */
  interfacePublicKey: string | null;
  capabilities: WireGuardCapabilities | null;
  existing?: WireGuardPeer | null;
}

/** Seeded from props on mount; the page remounts it (a new `key`) on every open. */
export function PeerModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
  interfacePublicKey,
  capabilities,
  existing,
}: PeerModalProps) {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();
  const isEdit = modalIsEdit(existing);
  const showHostName = hostNameSupported(capabilities);

  const [form, setForm] = useState<PeerForm>(() => peerForm(existing ?? null));
  const update = (patch: Partial<PeerForm>) => setForm((f) => ({ ...f, ...patch }));
  const name = form.name;

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPresharedKey, setShowPresharedKey] = useState(false);

  const lockedName = lockedIdentity(existing, (p) => p.name, name);
  const rangeHint = (range: WireGuardRange | undefined) => (range ? tc("rangePlaceholder", { ...range }) : undefined);

  // A close while the save runs would drop a failed save's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleGeneratePSK = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await wireguardService.generatePSK();
      if (result.preshared_key) {
        update({ presharedKey: result.preshared_key });
      }
    } catch (err) {
      setError(thrownMessage(err, t("peerModal.generatePskFailed")));
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!interfaceData) return;
    const write = modalWriteKind(existing);
    const issue = peerProblem(existing ?? null, form, capabilities, interfaceData.peers, interfacePublicKey);
    if (issue) {
      setError(problemText(issue));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && existing) {
        await wireguardService.updatePeer(interfaceData.name, existing, form, capabilities);
      } else {
        await wireguardService.createPeer(interfaceData.name, form, capabilities);
      }
    } catch (err) {
      setError(thrownMessage(err, isEdit ? t("peerModal.updateFailed") : t("peerModal.addFailed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  if (!interfaceData) return null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? (
              <UserCog className="h-5 w-5 text-primary" />
            ) : (
              <UserPlus className="h-5 w-5 text-primary" />
            )}
            {isEdit ? t("peerModal.editTitle", { name: existing.name }) : t("peerModal.addTitle", { interface: interfaceData.name })}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("peerModal.editDescription", { interface: interfaceData.name })
              : t("peerModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 gap-4">
          <ScrollArea className="flex-1 min-h-0 pr-4">
            <Tabs defaultValue="basic" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="basic">{t("peerModal.tabBasic")}</TabsTrigger>
                <TabsTrigger value="endpoint">{t("peerModal.tabEndpoint")}</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="peer-name">{t("peerModal.peerName")}</Label>
                  <Input
                    id="peer-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="my-laptop"
                    disabled={lockedName.disabled}
                    className={lockedName.disabled ? "bg-muted" : undefined}
                    maxLength={capabilities?.limits.peer_name_max}
                  />
                  {!isEdit && (
                    <p className="text-xs text-muted-foreground">
                      {t("peerModal.nameHint")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="peer-description">
                    {isEdit ? tc("description") : t("peerModal.descriptionOptional")}
                  </Label>
                  <Input
                    id="peer-description"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={isEdit ? t("peerModal.descriptionPlaceholderEdit") : t("peerModal.descriptionPlaceholder")}
                    maxLength={capabilities?.limits.description_max}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="peer-public-key">{t("peerModal.publicKey")}</Label>
                  <Input
                    id="peer-public-key"
                    value={form.publicKey}
                    onChange={(e) => update({ publicKey: e.target.value })}
                    placeholder={
                      isEdit ? t("peerModal.publicKeyPlaceholderEdit") : t("peerModal.publicKeyPlaceholder")
                    }
                    className="font-mono text-sm"
                  />
                  {!isEdit && (
                    <p className="text-xs text-muted-foreground">
                      {t("peerModal.publicKeyHint")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="peer-allowed-ips">{t("peerModal.allowedIps")}</Label>
                  <Input
                    id="peer-allowed-ips"
                    value={form.allowedIps}
                    onChange={(e) => update({ allowedIps: e.target.value })}
                    placeholder="10.0.0.2/32, 192.168.1.0/24"
                  />
                  <p className="text-xs text-muted-foreground">
                    {isEdit
                      ? t("peerModal.allowedIpsHintEdit")
                      : t("peerModal.allowedIpsHint")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="peer-psk">
                    {isEdit ? t("peerModal.presharedKey") : t("peerModal.presharedKeyOptional")}
                  </Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="peer-psk"
                        type={showPresharedKey ? "text" : "password"}
                        autoComplete="new-password"
                        value={form.presharedKey}
                        onChange={(e) => update({ presharedKey: e.target.value })}
                        placeholder={
                          isEdit
                            ? t("peerModal.keepKeyPlaceholder")
                            : t("peerModal.pskPlaceholder")
                        }
                        className="pr-10 font-mono text-sm"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-0 top-0 h-full px-3"
                        onClick={() => setShowPresharedKey(!showPresharedKey)}
                        aria-label={showPresharedKey ? t("keyVisibility.hide") : t("keyVisibility.show")}
                      >
                        {showPresharedKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleGeneratePSK}
                      disabled={generating || loading}
                      className="gap-2"
                    >
                      {generating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {form.presharedKey === MASKED_SECRET ? t("peerModal.replace") : t("peerModal.generate")}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {isEdit
                      ? t("peerModal.pskHintEdit")
                      : t("peerModal.pskHint")}
                  </p>
                </div>
              </TabsContent>

              <TabsContent value="endpoint" className="space-y-4 mt-4">
                {!isEdit && (
                  <div className="rounded-lg bg-muted/50 border p-3 mb-4">
                    <p className="text-sm text-muted-foreground">
                      {t("peerModal.endpointNotice")}
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="peer-address">{t("peerModal.endpointAddress")}</Label>
                  <Input
                    id="peer-address"
                    value={form.address}
                    onChange={(e) => update({ address: e.target.value })}
                    placeholder="203.0.113.1"
                  />
                </div>

                {showHostName && (
                  <div className="space-y-2">
                    <Label htmlFor="peer-hostname">{t("peerModal.endpointHostname")}</Label>
                    <Input
                      id="peer-hostname"
                      value={form.hostName}
                      onChange={(e) => update({ hostName: e.target.value })}
                      placeholder="vpn.example.com"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="peer-port">{t("peerModal.endpointPort")}</Label>
                  <Input
                    id="peer-port"
                    inputMode="numeric"
                    value={form.port}
                    onChange={(e) => update({ port: e.target.value })}
                    placeholder={rangeHint(wireguardRange(capabilities, "peer_port"))}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="peer-keepalive">{t("peerModal.keepalive")}</Label>
                  <Input
                    id="peer-keepalive"
                    inputMode="numeric"
                    value={form.persistentKeepalive}
                    onChange={(e) => update({ persistentKeepalive: e.target.value })}
                    placeholder={rangeHint(wireguardRange(capabilities, "persistent_keepalive"))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {isEdit
                      ? t("peerModal.keepaliveHintEdit")
                      : t("peerModal.keepaliveHint")}
                  </p>
                </div>

                <div className="flex items-center space-x-3 pt-2">
                  <Checkbox
                    id="peer-disabled"
                    checked={form.disabled}
                    onCheckedChange={(checked) => update({ disabled: checked === true })}
                  />
                  <Label htmlFor="peer-disabled" className="flex items-center gap-2 cursor-pointer">
                    <Ban className="h-4 w-4 text-muted-foreground" />
                    {t("peerModal.disablePeer")}
                  </Label>
                </div>
              </TabsContent>
            </Tabs>
          </ScrollArea>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : t("peerModal.adding")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                t("peerModal.addPeer")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
