"use client";

import { useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Wand2, Loader2, Check, Copy, ArrowRight, ArrowLeft, Server, Users, Sparkles, ShieldCheck, Download } from "lucide-react";
import { wireguardService, type WireGuardCapabilities, type WireGuardInterface } from "@/lib/api/wireguard";
import {
  CLIENT_KEEPALIVE,
  createProblem,
  nextInterfaceName,
  peerRequiredOnCreate,
  quickSetupClientProblem,
  quickSetupForms,
  quickSetupServerProblem,
  wireguardRange,
  type QuickSetupInput,
} from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { useWireGuardProblemText } from "./wireguard-problem";

interface QuickSetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: WireGuardCapabilities | null;
  /** Every configured WireGuard interface (names and listen ports in use). */
  interfaces: WireGuardInterface[];
}

type WizardStep = "welcome" | "server" | "client" | "complete";

interface SetupResult {
  interfaceName: string;
  interfaceAddress: string;
  port: string;
  serverPublicKey: string;
  clientConfig?: string;
  clientName?: string;
}

/** First port from 51820 up that no configured interface listens on. */
function nextListenPort(interfaces: WireGuardInterface[]): string {
  const used = new Set(interfaces.map((i) => i.port).filter((p): p is string => !!p));
  let port = 51820;
  while (used.has(String(port))) port += 1;
  return String(port);
}

/** Seeded from props on mount; the page remounts it (a new `key`) on every open. */
export function QuickSetupWizard({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  interfaces,
}: QuickSetupWizardProps) {
  const t = useTranslations("wireguardTools");
  const problemText = useWireGuardProblemText();
  const tc = useTranslations("common");
  const peerRequired = peerRequiredOnCreate(capabilities);

  const [step, setStep] = useState<WizardStep>("welcome");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState<QuickSetupInput>(() => ({
    interfaceName: nextInterfaceName(interfaces.map((i) => i.name)),
    serverAddress: "10.10.0.1/24",
    listenPort: nextListenPort(interfaces),
    publicEndpoint: "",
    createClient: true,
    clientName: "my-device",
    clientAddress: "10.10.0.2/32",
  }));
  const update = (patch: Partial<QuickSetupInput>) => setInput((i) => ({ ...i, ...patch }));

  const [result, setResult] = useState<SetupResult | null>(null);
  const [copied, setCopied] = useState<"server" | "client" | null>(null);

  // A close while the setup runs would drop a failed save's error; a close
  // after it finished reloads the page, whichever way the dialog is closed.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    if (!next && step === "complete") onSuccess();
    onOpenChange(next);
  };

  const getProgress = (): number => {
    switch (step) {
      case "welcome":
        return 0;
      case "server":
        return 33;
      case "client":
        return 66;
      case "complete":
        return 100;
    }
  };

  const buildClientConfig = (serverPublicKey: string, clientPrivateKey: string): string => `[Interface]
PrivateKey = ${clientPrivateKey}
Address = ${input.clientAddress.trim()}

[Peer]
PublicKey = ${serverPublicKey}
Endpoint = ${input.publicEndpoint.trim()}:${input.listenPort.trim()}
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = ${CLIENT_KEEPALIVE}`;

  const runSetup = async () => {
    setLoading(true);
    setError(null);
    try {
      const serverKeypair = await wireguardService.generateKeypair();
      if (!serverKeypair.private_key || !serverKeypair.public_key) {
        throw new Error(t("quickSetup.serverKeypairFailed"));
      }
      // The client peer goes in the same commit as the interface (1.4 needs one).
      let clientKeypair: { private_key: string; public_key: string } | null = null;
      if (input.createClient) {
        clientKeypair = await wireguardService.generateKeypair();
        if (!clientKeypair.private_key || !clientKeypair.public_key) {
          throw new Error(t("quickSetup.clientKeypairFailed"));
        }
      }

      const { iface, peers } = quickSetupForms(
        input,
        serverKeypair.private_key,
        clientKeypair?.public_key ?? null,
        capabilities,
      );
      const issue = createProblem(iface, peers, capabilities, interfaces);
      if (issue) throw new Error(problemText(issue));
      await wireguardService.createInterface(iface, capabilities, peers);

      setResult({
        interfaceName: input.interfaceName.trim(),
        interfaceAddress: input.serverAddress.trim(),
        port: input.listenPort.trim(),
        serverPublicKey: serverKeypair.public_key,
        ...(clientKeypair
          ? {
              clientConfig: buildClientConfig(serverKeypair.public_key, clientKeypair.private_key),
              clientName: input.clientName.trim(),
            }
          : {}),
      });
      setStep("complete");
    } catch (err) {
      setError(thrownMessage(err, t("quickSetup.setupFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleNext = async () => {
    setError(null);
    if (step === "welcome") {
      setStep("server");
    } else if (step === "server") {
      const issue = quickSetupServerProblem(input, capabilities, interfaces);
      if (issue) {
        setError(problemText(issue));
        return;
      }
      if (input.createClient) {
        setStep("client");
      } else {
        await runSetup();
      }
    } else if (step === "client") {
      const issue = quickSetupClientProblem(input, capabilities);
      if (issue) {
        setError(problemText(issue));
        return;
      }
      await runSetup();
    }
  };

  const handleBack = () => {
    setError(null);
    if (step === "server") {
      setStep("welcome");
    } else if (step === "client") {
      setStep("server");
    }
  };

  const handleCopy = async (type: "server" | "client") => {
    const text = type === "server" ? result?.serverPublicKey : result?.clientConfig;
    if (text) {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  const handleDownloadConfig = () => {
    if (result?.clientConfig && result?.clientName) {
      const blob = new Blob([result.clientConfig], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${result.clientName}.conf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const portRange = wireguardRange(capabilities, "port");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-primary" />
            {t("quickSetup.title")}
          </DialogTitle>
          <DialogDescription>
            {step === "welcome" && t("quickSetup.welcomeDescription")}
            {step === "server" && t("quickSetup.serverDescription")}
            {step === "client" && t("quickSetup.clientDescription")}
            {step === "complete" && t("quickSetup.completeDescription")}
          </DialogDescription>
        </DialogHeader>

        <Progress value={getProgress()} className="h-1" />

        <ScrollArea className="flex-1 min-h-0 pr-4">
          {step === "welcome" && (
            <div className="space-y-4 py-4">
              <div className="rounded-lg bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/20 p-6 text-center">
                <Sparkles className="h-12 w-12 mx-auto text-primary mb-4" />
                <h3 className="text-lg font-semibold mb-2">
                  {t("quickSetup.welcomeTitle")}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {t("quickSetup.welcomeText")}
                </p>
              </div>

              <div className="grid gap-3">
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Server className="h-5 w-5 text-primary mt-0.5" />
                  <div>
                    <p className="font-medium text-sm">{t("quickSetup.featureServer")}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("quickSetup.featureServerText")}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Users className="h-5 w-5 text-primary mt-0.5" />
                  <div>
                    <p className="font-medium text-sm">{t("quickSetup.featureClient")}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("quickSetup.featureClientText")}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <ShieldCheck className="h-5 w-5 text-primary mt-0.5" />
                  <div>
                    <p className="font-medium text-sm">{t("quickSetup.featureSecure")}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("quickSetup.featureSecureText")}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === "server" && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="wizard-interface">{t("quickSetup.interfaceName")}</Label>
                <Input
                  id="wizard-interface"
                  value={input.interfaceName}
                  onChange={(e) => update({ interfaceName: e.target.value })}
                  placeholder="wg0"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="wizard-server-addr">{t("quickSetup.serverAddress")}</Label>
                <Input
                  id="wizard-server-addr"
                  value={input.serverAddress}
                  onChange={(e) => update({ serverAddress: e.target.value })}
                  placeholder="10.10.0.1/24"
                />
                <p className="text-xs text-muted-foreground">
                  {t("quickSetup.serverAddressHint")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="wizard-port">{t("quickSetup.listenPort")}</Label>
                <Input
                  id="wizard-port"
                  inputMode="numeric"
                  value={input.listenPort}
                  onChange={(e) => update({ listenPort: e.target.value })}
                  placeholder={portRange ? tc("rangePlaceholder", { ...portRange }) : undefined}
                />
              </div>

              <div className="flex items-center space-x-2 rounded-lg border p-3">
                <Checkbox
                  id="wizard-create-client"
                  checked={input.createClient}
                  onCheckedChange={(checked) => update({ createClient: checked === true })}
                  disabled={peerRequired}
                />
                <div className="flex-1">
                  <Label htmlFor="wizard-create-client" className="cursor-pointer">
                    {t("quickSetup.createClient")}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {peerRequired
                      ? t("quickSetup.peerRequiredHint")
                      : t("quickSetup.createClientHint")}
                  </p>
                </div>
              </div>

              {input.createClient && (
                <div className="space-y-2">
                  <Label htmlFor="wizard-endpoint">
                    {t("quickSetup.publicEndpoint")}
                  </Label>
                  <Input
                    id="wizard-endpoint"
                    value={input.publicEndpoint}
                    onChange={(e) => update({ publicEndpoint: e.target.value })}
                    placeholder={t("quickSetup.publicEndpointPlaceholder")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("quickSetup.publicEndpointHint")}
                  </p>
                </div>
              )}
            </div>
          )}

          {step === "client" && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="wizard-client-name">{t("quickSetup.clientName")}</Label>
                <Input
                  id="wizard-client-name"
                  value={input.clientName}
                  onChange={(e) => update({ clientName: e.target.value })}
                  placeholder="my-phone"
                  maxLength={capabilities?.limits.peer_name_max}
                />
                <p className="text-xs text-muted-foreground">
                  {t("quickSetup.clientNameHint")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="wizard-client-addr">{t("quickSetup.clientAddress")}</Label>
                <Input
                  id="wizard-client-addr"
                  value={input.clientAddress}
                  onChange={(e) => update({ clientAddress: e.target.value })}
                  placeholder="10.10.0.2/32"
                />
                <p className="text-xs text-muted-foreground">
                  {t("quickSetup.clientAddressHint")}
                </p>
              </div>

              <div className="rounded-lg bg-muted/50 border p-3">
                <p className="text-sm text-muted-foreground">
                  {t("quickSetup.clientStepNotice")}
                </p>
              </div>
            </div>
          )}

          {step === "complete" && result && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg bg-green-500/10 border border-green-500/20 p-4 text-center">
                <Check className="h-10 w-10 mx-auto text-green-600 mb-2" />
                <h3 className="font-semibold text-green-700">{t("quickSetup.completeTitle")}</h3>
                <p className="text-sm text-green-600">
                  {t("quickSetup.completeText")}
                </p>
              </div>

              <div className="rounded-lg border p-3 space-y-2">
                <h4 className="font-medium text-sm flex items-center gap-2">
                  <Server className="h-4 w-4" />
                  {t("quickSetup.serverDetails")}
                </h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <span className="text-muted-foreground">{t("quickSetup.interfaceLabel")}</span>
                  <span className="font-mono">{result.interfaceName}</span>
                  <span className="text-muted-foreground">{t("quickSetup.addressLabel")}</span>
                  <span className="font-mono">{result.interfaceAddress}</span>
                  <span className="text-muted-foreground">{t("quickSetup.portLabel")}</span>
                  <span className="font-mono">{result.port}</span>
                </div>
                <div className="pt-2 border-t">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-muted-foreground">
                      {t("quickSetup.serverPublicKey")}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCopy("server")}
                      className="h-6 gap-1 text-xs"
                    >
                      {copied === "server" ? (
                        <>
                          <Check className="h-3 w-3" />
                          {t("quickSetup.copied")}
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          {t("quickSetup.copy")}
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="font-mono text-xs break-all bg-muted p-2 rounded">
                    {result.serverPublicKey}
                  </p>
                </div>
              </div>

              {result.clientConfig && (
                <div className="space-y-3">
                  <h4 className="font-medium text-sm flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    {t("quickSetup.clientLabel", { name: result.clientName ?? "" })}
                  </h4>

                  <div className="flex justify-center">
                    <div className="rounded-lg border bg-white p-3">
                      <QRCodeSVG value={result.clientConfig} size={192} level="H" />
                    </div>
                  </div>

                  <div className="flex gap-2 justify-center">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleCopy("client")}
                      className="gap-2"
                    >
                      {copied === "client" ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      {t("quickSetup.copyConfig")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadConfig}
                      className="gap-2"
                    >
                      <Download className="h-4 w-4" />
                      {t("quickSetup.download")}
                    </Button>
                  </div>
                  <p className="text-xs text-center text-muted-foreground">
                    {t("quickSetup.scanHint")}
                  </p>
                </div>
              )}
            </div>
          )}
        </ScrollArea>

        <FormErrorLine message={error} />

        <DialogFooter>
          {step !== "welcome" && step !== "complete" && (
            <Button variant="outline" onClick={handleBack} disabled={loading}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {t("quickSetup.back")}
            </Button>
          )}
          {step === "complete" ? (
            <Button onClick={() => handleOpenChange(false)}>{t("quickSetup.done")}</Button>
          ) : (
            <Button onClick={handleNext} disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("quickSetup.settingUp")}
                </>
              ) : step === "welcome" ? (
                <>
                  {t("quickSetup.getStarted")}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </>
              ) : step === "client" || (step === "server" && !input.createClient) ? (
                <>
                  <Sparkles className="mr-2 h-4 w-4" />
                  {t("quickSetup.createVpn")}
                </>
              ) : (
                <>
                  {t("quickSetup.next")}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
