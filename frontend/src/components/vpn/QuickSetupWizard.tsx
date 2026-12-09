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
import { AlertCircle, Wand2, Loader2, Check, Copy, ArrowRight, ArrowLeft, Server, Users, Sparkles, ShieldCheck, Download } from "lucide-react";
import { wireguardService, WireGuardCapabilities } from "@/lib/api/wireguard";
import { ApiError } from "@/lib/types/api";
import { inRange } from "@/lib/validators/number-range";
import { INTERFACE_RANGES } from "./wireguard-form";

interface QuickSetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: WireGuardCapabilities | null;
  existingInterfaces: string[];
  existingPorts: string[];
}

type WizardStep = "welcome" | "server" | "client" | "complete";

interface SetupResult {
  interfaceName: string;
  interfaceAddress: string;
  port: string;
  serverPublicKey: string;
  serverPrivateKey: string;
  clientConfig?: string;
  clientName?: string;
  clientPublicKey?: string;
}

export function QuickSetupWizard({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingInterfaces,
  existingPorts,
}: QuickSetupWizardProps) {
  const t = useTranslations("wireguardTools");
  const tc = useTranslations("common");
  const tw = useTranslations("wireguard");
  // Wizard state
  const [step, setStep] = useState<WizardStep>("welcome");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Server config
  const [interfaceName, setInterfaceName] = useState("wg0");
  const [serverAddress, setServerAddress] = useState("10.10.0.1/24");
  const [listenPort, setListenPort] = useState("51820");
  const [publicEndpoint, setPublicEndpoint] = useState("");

  // Client config
  const [createClient, setCreateClient] = useState(true);
  const [clientName, setClientName] = useState("my-device");
  const [clientAddress, setClientAddress] = useState("10.10.0.2/32");

  // Result
  const [result, setResult] = useState<SetupResult | null>(null);
  const [copied, setCopied] = useState<"server" | "client" | null>(null);
  const [, setShowServerKey] = useState(false);

  // Get next available interface name (finds gaps like wg0, wg1, wg3 -> wg2)
  const getNextInterfaceName = (): string => {
    // Extract numbers from existing interfaces (e.g., "wg0" -> 0, "wg1" -> 1)
    const usedNumbers = existingInterfaces
      .filter((name) => /^wg\d+$/.test(name))
      .map((name) => parseInt(name.replace("wg", "")))
      .sort((a, b) => a - b);

    // Find the first gap or next number
    let nextNum = 0;
    for (const num of usedNumbers) {
      if (num === nextNum) {
        nextNum++;
      } else if (num > nextNum) {
        break; // Found a gap
      }
    }
    return `wg${nextNum}`;
  };

  // Get next available port (finds gaps like 51820, 51821, 51823 -> 51822)
  const getNextPort = (): string => {
    const basePort = 51820;
    // Extract port numbers as integers
    const usedPorts = existingPorts
      .map((p) => parseInt(p))
      .filter((p) => !isNaN(p) && p >= basePort)
      .sort((a, b) => a - b);

    // Find the first gap or next number starting from basePort
    let nextPort = basePort;
    for (const port of usedPorts) {
      if (port === nextPort) {
        nextPort++;
      } else if (port > nextPort) {
        break; // Found a gap
      }
    }
    return String(nextPort);
  };

  // Reset all form state
  const resetForm = () => {
    setStep("welcome");
    setLoading(false);
    setError(null);
    setServerAddress("10.10.0.1/24");
    setPublicEndpoint("");
    setCreateClient(true);
    setClientName("my-device");
    setClientAddress("10.10.0.2/32");
    setResult(null);
    setCopied(null);
    setShowServerKey(false);
  };

  // Initialize when opening
  const handleOpen = (newOpen: boolean) => {
    // Esc or an overlay click mid-save would drop a failed save's error.
    if (!newOpen && loading) return;
    if (newOpen) {
      // Reset everything first
      resetForm();
      // Then set the next available values
      setInterfaceName(getNextInterfaceName());
      setListenPort(getNextPort());
    }
    onOpenChange(newOpen);
  };

  // Get progress percentage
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

  // Validate server step
  const validateServerStep = (): string | null => {
    if (!interfaceName.trim()) {
      return tc("interfaceNameRequired");
    }
    if (!/^wg\d+$/.test(interfaceName.trim())) {
      return t("quickSetup.validation.interfaceNameFormat");
    }
    if (existingInterfaces.includes(interfaceName.trim())) {
      return t("quickSetup.validation.interfaceExists", { name: interfaceName });
    }
    if (!serverAddress.trim()) {
      return t("quickSetup.validation.serverAddressRequired");
    }
    if (!listenPort.trim()) {
      return t("quickSetup.validation.listenPortRequired");
    }
    if (!inRange(listenPort, INTERFACE_RANGES.portRange)) {
      return tw("validation.portRange", { ...INTERFACE_RANGES.portRange });
    }
    // Check if port is already in use
    if (existingPorts.includes(listenPort.trim())) {
      return t("quickSetup.validation.portInUse", { port: listenPort });
    }
    if (createClient && !publicEndpoint.trim()) {
      return t("quickSetup.validation.publicEndpointRequired");
    }
    return null;
  };

  // Validate client step
  const validateClientStep = (): string | null => {
    if (createClient) {
      if (!clientName.trim()) {
        return t("quickSetup.validation.clientNameRequired");
      }
      if (/\s/.test(clientName.trim())) {
        return t("quickSetup.validation.clientNameNoSpaces");
      }
      if (!clientAddress.trim()) {
        return t("quickSetup.validation.clientAddressRequired");
      }
    }
    return null;
  };

  // Build client config string
  const buildClientConfig = (
    serverPublicKey: string,
    clientPrivateKey: string
  ): string => {
    const allowedIps = "0.0.0.0/0, ::/0";

    return `[Interface]
PrivateKey = ${clientPrivateKey}
Address = ${clientAddress}

[Peer]
PublicKey = ${serverPublicKey}
Endpoint = ${publicEndpoint}:${listenPort}
AllowedIPs = ${allowedIps}
PersistentKeepalive = 25`;
  };

  // Run the setup
  const peerRequiredOnCreate = capabilities?.features.peer_required_on_create?.supported ?? false;

  const runSetup = async () => {
    setLoading(true);
    setError(null);

    try {
      // Step 1: Generate server keypair
      const serverKeypair = await wireguardService.generateKeypair();
      if (!serverKeypair.private_key || !serverKeypair.public_key) {
        throw new Error(t("quickSetup.serverKeypairFailed"));
      }

      // Step 2: Generate client keypair upfront if creating a client
      // (needed before interface creation when a peer is required for atomic commit)
      let clientKeypair: { private_key?: string | null; public_key?: string | null } | null = null;
      if (createClient) {
        clientKeypair = await wireguardService.generateKeypair();
        if (!clientKeypair.private_key || !clientKeypair.public_key) {
          throw new Error(t("quickSetup.clientKeypairFailed"));
        }
      }

      // Step 3: Create interface (with peer included for atomic commit when required)
      const interfaceConfig: Parameters<typeof wireguardService.createInterface>[0] = {
        name: interfaceName.trim(),
        private_key: serverKeypair.private_key,
        addresses: [serverAddress.trim()],
        port: listenPort.trim(),
      };

      // Include peer in the same atomic commit when creating a client
      if (createClient && clientKeypair?.public_key) {
        interfaceConfig.initial_peers = [{
          name: clientName.trim(),
          public_key: clientKeypair.public_key,
          allowed_ips: [clientAddress.trim()],
          persistent_keepalive: "25",
        }];
      }

      const interfaceResult = await wireguardService.createInterface(interfaceConfig);

      if (!interfaceResult.success) {
        throw new Error(interfaceResult.error || t("quickSetup.createInterfaceFailed"));
      }

      const setupResult: SetupResult = {
        interfaceName: interfaceName.trim(),
        interfaceAddress: serverAddress.trim(),
        port: listenPort.trim(),
        serverPublicKey: serverKeypair.public_key,
        serverPrivateKey: serverKeypair.private_key,
      };

      // Step 4: Build client config display (peer was already created in the batch)
      if (createClient && clientKeypair?.private_key && clientKeypair?.public_key) {
        const clientConfig = buildClientConfig(
          serverKeypair.public_key,
          clientKeypair.private_key
        );

        setupResult.clientConfig = clientConfig;
        setupResult.clientName = clientName.trim();
        setupResult.clientPublicKey = clientKeypair.public_key;
      }

      setResult(setupResult);
      setStep("complete");
    } catch (err) {
      setError((err as ApiError).message || t("quickSetup.setupFailed"));
    } finally {
      setLoading(false);
    }
  };

  // Handle next step
  const handleNext = async () => {
    setError(null);

    if (step === "welcome") {
      setStep("server");
    } else if (step === "server") {
      const validationError = validateServerStep();
      if (validationError) {
        setError(validationError);
        return;
      }
      if (createClient) {
        setStep("client");
      } else {
        await runSetup();
      }
    } else if (step === "client") {
      const validationError = validateClientStep();
      if (validationError) {
        setError(validationError);
        return;
      }
      await runSetup();
    }
  };

  // Handle back
  const handleBack = () => {
    setError(null);
    if (step === "server") {
      setStep("welcome");
    } else if (step === "client") {
      setStep("server");
    }
  };

  // Handle close
  const handleClose = () => {
    if (step === "complete") {
      onSuccess();
    }
    handleOpen(false);
  };

  // Copy to clipboard
  const handleCopy = async (type: "server" | "client") => {
    const text =
      type === "server" ? result?.serverPublicKey : result?.clientConfig;
    if (text) {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  // Download client config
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

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent className="max-w-lg">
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

        {/* Progress bar */}
        <Progress value={getProgress()} className="h-1" />

        {/* Welcome Step */}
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

        {/* Server Step */}
        {step === "server" && (
          <div className="space-y-4 py-2">
            {/* Interface Name */}
            <div className="space-y-2">
              <Label htmlFor="wizard-interface">{t("quickSetup.interfaceName")}</Label>
              <Input
                id="wizard-interface"
                value={interfaceName}
                onChange={(e) => setInterfaceName(e.target.value)}
                placeholder="wg0"
              />
            </div>

            {/* Server Address */}
            <div className="space-y-2">
              <Label htmlFor="wizard-server-addr">{t("quickSetup.serverAddress")}</Label>
              <Input
                id="wizard-server-addr"
                value={serverAddress}
                onChange={(e) => setServerAddress(e.target.value)}
                placeholder="10.10.0.1/24"
              />
              <p className="text-xs text-muted-foreground">
                {t("quickSetup.serverAddressHint")}
              </p>
            </div>

            {/* Listen Port */}
            <div className="space-y-2">
              <Label htmlFor="wizard-port">{t("quickSetup.listenPort")}</Label>
              <Input
                id="wizard-port"
                type="number"
                min={INTERFACE_RANGES.portRange.min}
                max={INTERFACE_RANGES.portRange.max}
                value={listenPort}
                onChange={(e) => setListenPort(e.target.value)}
                placeholder="51820"
              />
            </div>

            {/* Create Client Option */}
            <div className="flex items-center space-x-2 rounded-lg border p-3">
              <Checkbox
                id="wizard-create-client"
                checked={createClient}
                onCheckedChange={(checked) => setCreateClient(checked === true)}
                disabled={peerRequiredOnCreate}
              />
              <div className="flex-1">
                <Label htmlFor="wizard-create-client" className="cursor-pointer">
                  {t("quickSetup.createClient")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {peerRequiredOnCreate
                    ? t("quickSetup.peerRequiredHint")
                    : t("quickSetup.createClientHint")}
                </p>
              </div>
            </div>

            {/* Public Endpoint (only if creating client) */}
            {createClient && (
              <div className="space-y-2">
                <Label htmlFor="wizard-endpoint">
                  {t("quickSetup.publicEndpoint")}
                </Label>
                <Input
                  id="wizard-endpoint"
                  value={publicEndpoint}
                  onChange={(e) => setPublicEndpoint(e.target.value)}
                  placeholder={t("quickSetup.publicEndpointPlaceholder")}
                />
                <p className="text-xs text-muted-foreground">
                  {t("quickSetup.publicEndpointHint")}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Client Step */}
        {step === "client" && (
          <div className="space-y-4 py-2">
            {/* Client Name */}
            <div className="space-y-2">
              <Label htmlFor="wizard-client-name">{t("quickSetup.clientName")}</Label>
              <Input
                id="wizard-client-name"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="my-phone"
              />
              <p className="text-xs text-muted-foreground">
                {t("quickSetup.clientNameHint")}
              </p>
            </div>

            {/* Client Address */}
            <div className="space-y-2">
              <Label htmlFor="wizard-client-addr">{t("quickSetup.clientAddress")}</Label>
              <Input
                id="wizard-client-addr"
                value={clientAddress}
                onChange={(e) => setClientAddress(e.target.value)}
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

        {/* Complete Step */}
        {step === "complete" && result && (
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-green-500/10 border border-green-500/20 p-4 text-center">
              <Check className="h-10 w-10 mx-auto text-green-600 mb-2" />
              <h3 className="font-semibold text-green-700">{t("quickSetup.completeTitle")}</h3>
              <p className="text-sm text-green-600">
                {t("quickSetup.completeText")}
              </p>
            </div>

            {/* Server Info */}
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

            {/* Client Config */}
            {result.clientConfig && (
              <div className="space-y-3">
                <h4 className="font-medium text-sm flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  {t("quickSetup.clientLabel", { name: result.clientName ?? "" })}
                </h4>

                {/* QR Code */}
                {result.clientConfig && (
                  <div className="flex justify-center">
                    <div className="rounded-lg border bg-white p-3">
                      <QRCodeSVG value={result.clientConfig} size={192} level="H" />
                    </div>
                  </div>
                )}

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

        {/* Error Display */}
        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive">{error}</p>
          </div>
        )}

        <DialogFooter>
          {step !== "welcome" && step !== "complete" && (
            <Button variant="outline" onClick={handleBack} disabled={loading}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {t("quickSetup.back")}
            </Button>
          )}
          {step === "complete" ? (
            <Button onClick={handleClose}>{t("quickSetup.done")}</Button>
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
              ) : step === "client" || (step === "server" && !createClient) ? (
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
