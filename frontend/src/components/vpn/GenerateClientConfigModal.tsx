"use client";

import { useEffect, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  AlertCircle,
  Smartphone,
  Loader2,
  Copy,
  Check,
  Download,
  Sparkles,
  Eye,
  EyeOff,
  Key,
} from "lucide-react";
import {
  wireguardService,
  type WireGuardCapabilities,
  type WireGuardInterface,
} from "@/lib/api/wireguard";
import {
  CLIENT_KEEPALIVE,
  clientConfigProblem,
  clientEndpointPort,
  clientPeerForm,
  wireguardRange,
  type ClientConfigInput,
} from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { useWireGuardProblemText } from "./wireguard-problem";

interface GenerateClientConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: WireGuardInterface | null;
  capabilities: WireGuardCapabilities | null;
}

/** The next host after the interface's first IPv4 address, counting its peers. */
function suggestedClientAddress(iface: WireGuardInterface | null): string {
  const match = iface?.addresses[0]?.match(/^(\d+\.\d+\.\d+\.)(\d+)(\/\d+)?$/);
  if (!iface || !match) return "";
  const next = parseInt(match[2], 10) + iface.peer_count + 1;
  return next <= 254 ? `${match[1]}${next}/32` : "";
}

/**
 * Seeded from props on mount; the page remounts it (a new `key`) on every
 * open, so each open starts from a clean form.
 */
export function GenerateClientConfigModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
  capabilities,
}: GenerateClientConfigModalProps) {
  const t = useTranslations("wireguardTools");
  const tw = useTranslations("wireguard");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();

  const emptyInput = (): ClientConfigInput => ({
    name: "",
    publicKey: "",
    address: suggestedClientAddress(interfaceData),
    endpoint: "",
    endpointPort: "",
  });
  const [input, setInput] = useState<ClientConfigInput>(emptyInput);
  const update = (patch: Partial<ClientConfigInput>) => setInput((i) => ({ ...i, ...patch }));
  const [clientPrivateKey, setClientPrivateKey] = useState("");
  const [dns, setDns] = useState("");

  // Server public key, read when the dialog opens.
  const [serverPublicKey, setServerPublicKey] = useState<string | null>(null);
  const [loadingServerKey, setLoadingServerKey] = useState(true);
  const [serverKeyError, setServerKeyError] = useState<string | null>(null);

  const [config, setConfig] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [step, setStep] = useState<"input" | "result">("input");

  const interfaceName = interfaceData?.name ?? null;
  useEffect(() => {
    if (!open || !interfaceName) return;
    let cancelled = false;
    wireguardService
      .getInterfacePublicKey(interfaceName)
      .then((result) => {
        if (cancelled) return;
        setServerPublicKey(result?.public_key || null);
        setServerKeyError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setServerPublicKey(null);
        setServerKeyError(thrownMessage(err, t("generateClient.serverKeyLoadFailed")));
      })
      .finally(() => {
        if (!cancelled) setLoadingServerKey(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, interfaceName, t]);

  // A close while the peer is being added would drop a failed save's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleGenerateClientKey = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await wireguardService.generateKeypair();
      setClientPrivateKey(result.private_key);
      update({ publicKey: result.public_key });
    } catch (err) {
      setError(thrownMessage(err, t("generateClient.generateKeypairFailed")));
    } finally {
      setGenerating(false);
    }
  };

  const buildClientConfig = (iface: WireGuardInterface, serverKey: string): string => {
    let interfaceSection = `[Interface]
PrivateKey = ${clientPrivateKey.trim()}
Address = ${input.address.trim()}`;
    if (dns.trim()) {
      interfaceSection += `\nDNS = ${dns.trim()}`;
    }
    return `${interfaceSection}

[Peer]
PublicKey = ${serverKey}
Endpoint = ${input.endpoint.trim()}:${clientEndpointPort(iface, input)}
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = ${CLIENT_KEEPALIVE}`;
  };

  const handleGenerate = async (event: FormEvent) => {
    event.preventDefault();
    if (!interfaceData) return;
    const issue = clientConfigProblem(interfaceData, input, capabilities, !!serverPublicKey);
    if (issue || !serverPublicKey) {
      if (issue) setError(problemText(issue));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await wireguardService.createPeer(
        interfaceData.name,
        clientPeerForm(input.name, input.publicKey, input.address),
        capabilities,
      );
    } catch (err) {
      setError(thrownMessage(err, t("generateClient.createPeerFailed")));
      return;
    } finally {
      setLoading(false);
    }
    setConfig(buildClientConfig(interfaceData, serverPublicKey));
    setStep("result");
    onSuccess();
  };

  // Next client: a clean form against the reloaded interface.
  const handleAddAnother = () => {
    setInput({ ...emptyInput(), endpoint: input.endpoint, endpointPort: input.endpointPort });
    setClientPrivateKey("");
    setDns("");
    setConfig(null);
    setError(null);
    setShowPrivateKey(false);
    setStep("input");
  };

  const handleCopy = async () => {
    if (!config) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(config);
      } else {
        // Fallback for non-HTTPS or older browsers
        const textArea = document.createElement("textarea");
        textArea.value = config;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        textArea.style.top = "-999999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  };

  const handleDownload = () => {
    if (!config) return;
    const blob = new Blob([config], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${input.name.trim()}.conf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!interfaceData) return null;
  const portRange = wireguardRange(capabilities, "port");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-primary" />
            {t("generateClient.title", { interface: interfaceData.name })}
          </DialogTitle>
          <DialogDescription>
            {step === "input"
              ? t("generateClient.inputDescription")
              : t("generateClient.resultDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleGenerate} className="flex flex-col flex-1 min-h-0 gap-4">
          <ScrollArea className="flex-1 min-h-0 pr-4">
            {step === "input" ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="config-client-name">{t("generateClient.clientName")}</Label>
                  <Input
                    id="config-client-name"
                    value={input.name}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="my-phone"
                    maxLength={capabilities?.limits.peer_name_max}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("generateClient.clientNameHint")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="config-client-key">{t("generateClient.clientKeys")}</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="config-client-key"
                        type={showPrivateKey ? "text" : "password"}
                        autoComplete="new-password"
                        value={clientPrivateKey}
                        onChange={(e) => setClientPrivateKey(e.target.value)}
                        placeholder={t("generateClient.privateKeyPlaceholder")}
                        className="pr-10 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-0 top-0 h-full px-3"
                        onClick={() => setShowPrivateKey(!showPrivateKey)}
                        aria-label={showPrivateKey ? tw("keyVisibility.hide") : tw("keyVisibility.show")}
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
                      onClick={handleGenerateClientKey}
                      disabled={generating || loading}
                      className="gap-2"
                    >
                      {generating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {t("generateClient.generate")}
                    </Button>
                  </div>
                  {input.publicKey && (
                    <div className="rounded bg-muted p-2 mt-2">
                      <p className="text-xs text-muted-foreground mb-1">{t("generateClient.publicKeyLabel")}</p>
                      <p className="font-mono text-xs break-all">{input.publicKey}</p>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="config-server">{t("generateClient.serverEndpoint")}</Label>
                  <Input
                    id="config-server"
                    value={input.endpoint}
                    onChange={(e) => update({ endpoint: e.target.value })}
                    placeholder={t("generateClient.serverEndpointPlaceholder")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("generateClient.serverEndpointHint")}
                  </p>
                </div>

                {!interfaceData.port && (
                  <div className="space-y-2">
                    <Label htmlFor="config-server-port">{t("generateClient.serverPort")}</Label>
                    <Input
                      id="config-server-port"
                      inputMode="numeric"
                      value={input.endpointPort}
                      onChange={(e) => update({ endpointPort: e.target.value })}
                      placeholder={portRange ? tc("rangePlaceholder", { ...portRange }) : undefined}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="config-client-addr">{t("generateClient.clientAddress")}</Label>
                  <Input
                    id="config-client-addr"
                    value={input.address}
                    onChange={(e) => update({ address: e.target.value })}
                    placeholder="10.0.0.2/32"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("generateClient.clientAddressHint")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="config-dns">{t("generateClient.dnsServers")}</Label>
                  <Input
                    id="config-dns"
                    value={dns}
                    onChange={(e) => setDns(e.target.value)}
                    placeholder="1.1.1.1, 8.8.8.8"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("generateClient.dnsServersHint")}
                  </p>
                </div>

                <div className="rounded-lg border p-3 bg-muted/30">
                  <div className="flex items-center gap-2">
                    <Key className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{t("generateClient.serverPublicKey")}</span>
                    {loadingServerKey ? (
                      <span className="text-xs text-muted-foreground flex items-center gap-1 ml-auto">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {tc("loading")}
                      </span>
                    ) : serverPublicKey ? (
                      <span className="text-xs text-green-600 ml-auto flex items-center gap-1">
                        <Check className="h-3 w-3" />
                        {t("generateClient.retrieved")}
                      </span>
                    ) : (
                      <span className="text-xs text-amber-600 ml-auto flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {t("generateClient.notAvailable")}
                      </span>
                    )}
                  </div>
                  {serverPublicKey && (
                    <p className="text-xs font-mono text-muted-foreground mt-2 truncate">
                      {serverPublicKey}
                    </p>
                  )}
                  {!loadingServerKey && serverKeyError && (
                    <p className="text-xs text-destructive mt-2 whitespace-pre-wrap">{serverKeyError}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex justify-center">
                  <div className="rounded-lg border bg-white p-4">
                    {config ? (
                      <QRCodeSVG value={config} size={192} level="H" />
                    ) : (
                      <div className="h-48 w-48 flex items-center justify-center bg-muted rounded">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                      </div>
                    )}
                  </div>
                </div>
                <p className="text-sm text-center text-muted-foreground">
                  {t("generateClient.scanQr")}
                </p>

                <div className="rounded-lg bg-green-500/10 border border-green-500/20 p-3">
                  <p className="text-sm text-green-700 font-medium">{t("generateClient.readyTitle")}</p>
                  <p className="text-xs text-green-600 mt-1">
                    {t("generateClient.readyDescription")}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>{t("generateClient.configFile")}</Label>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCopy}
                        className="h-7 gap-1 text-xs"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3" />
                            {t("generateClient.copied")}
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            {t("generateClient.copy")}
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleDownload}
                        className="h-7 gap-1 text-xs"
                      >
                        <Download className="h-3 w-3" />
                        {t("generateClient.download")}
                      </Button>
                    </div>
                  </div>
                  <pre className="rounded-lg bg-muted p-3 text-xs font-mono overflow-auto max-h-40">
                    {config}
                  </pre>
                </div>
              </div>
            )}
          </ScrollArea>

          <FormErrorLine message={error} />

          <DialogFooter>
            {step === "input" ? (
              <>
                <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
                  {tc("cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={loading || loadingServerKey || !serverPublicKey}
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {tc("creating")}
                    </>
                  ) : loadingServerKey ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {tc("loading")}
                    </>
                  ) : (
                    t("generateClient.addClient")
                  )}
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={handleAddAnother}>
                  {t("generateClient.addAnother")}
                </Button>
                <Button type="button" onClick={() => handleOpenChange(false)}>{t("generateClient.done")}</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
