"use client";

import { useState, useRef } from "react";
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
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Upload,
  ArrowRight,
  Loader2,
  Network,
  Key,
  Globe,
  Users,
  FileText,
} from "lucide-react";
import {
  wireguardService,
  type WireGuardCapabilities,
  type WireGuardInterface,
} from "@/lib/api/wireguard";
import {
  createProblem,
  importForms,
  isWireGuardKey,
  nextInterfaceName,
  parseWireGuardConfig,
  suggestedPeerName,
  wireguardRange,
  type ParsedConfig,
} from "@/lib/api/wireguard-save-ops";
import { inRange } from "@/lib/validators/number-range";
import { thrownMessage } from "@/lib/api-error";
import { useWireGuardProblemText } from "./wireguard-problem";

// ============================================================================
// Config check (shown while pasting; the save check runs on import)
// ============================================================================

type ValidationMessageKey =
  | "noPeerSection"
  | "privateKeyMissing"
  | "invalidKeyFormat"
  | "valid"
  | "noAddress"
  | "invalidCidr"
  | "invalidPort"
  | "invalidFwmark"
  | "dnsIgnored"
  | "scriptsIgnored"
  | "unknownIgnored"
  | "publicKeyRequired"
  | "noAllowedIps"
  | "missingPort";

interface ValidationItem {
  // Config identifiers ("[Interface] Address") are shown as-is; fieldKey marks
  // the few English field labels that are translated at render time.
  field: string;
  fieldKey?: "config" | "unknownFields";
  // Either a message key (translated in ValidationPanel) or a raw value from the config.
  message: { key: ValidationMessageKey; values?: Record<string, string | number> } | { text: string };
  severity: "error" | "warning" | "ok";
}

function validateConfig(config: ParsedConfig, caps: WireGuardCapabilities | null): ValidationItem[] {
  const items: ValidationItem[] = [];
  const keyBytes = caps?.limits.key_bytes;
  const keyOk = (key: string) => keyBytes === undefined || isWireGuardKey(key, keyBytes);
  const keyItem = (field: string, key: string): ValidationItem =>
    keyOk(key)
      ? { field, message: { key: "valid" }, severity: "ok" }
      : { field, message: { key: "invalidKeyFormat", values: { size: keyBytes ?? "" } }, severity: "error" };
  const numberItem = (
    field: string,
    value: string,
    range: { min: number; max: number } | undefined,
    key: "invalidPort" | "invalidFwmark",
  ): ValidationItem =>
    range && !inRange(value, range)
      ? { field, message: { key, values: { value, ...range } }, severity: "error" }
      : { field, message: { text: value }, severity: "ok" };
  const isCidrOrIp = (value: string) =>
    /^[0-9a-fA-F.:]+\/\d+$/.test(value) || /^\d{1,3}(\.\d{1,3}){3}$/.test(value) || /^[0-9a-fA-F:]+$/.test(value);

  if (config.peers.length === 0) {
    items.push({ field: "Config", fieldKey: "config", message: { key: "noPeerSection" }, severity: "error" });
  }

  if (!config.interface.private_key) {
    items.push({ field: "[Interface] PrivateKey", message: { key: "privateKeyMissing" }, severity: "error" });
  } else {
    items.push(keyItem("[Interface] PrivateKey", config.interface.private_key));
  }

  if (config.interface.addresses.length === 0) {
    items.push({ field: "[Interface] Address", message: { key: "noAddress" }, severity: "warning" });
  }
  for (const addr of config.interface.addresses) {
    items.push(
      isCidrOrIp(addr)
        ? { field: "[Interface] Address", message: { text: addr }, severity: "ok" }
        : { field: "[Interface] Address", message: { key: "invalidCidr", values: { value: addr } }, severity: "error" },
    );
  }

  if (config.interface.listen_port) {
    items.push(numberItem("[Interface] ListenPort", config.interface.listen_port, wireguardRange(caps, "port"), "invalidPort"));
  }
  if (config.interface.fwmark) {
    items.push(numberItem("[Interface] FwMark", config.interface.fwmark, wireguardRange(caps, "fwmark"), "invalidFwmark"));
  }
  if (config.interface.has_dns) {
    items.push({ field: "[Interface] DNS", message: { key: "dnsIgnored" }, severity: "warning" });
  }
  if (config.interface.has_scripts) {
    items.push({ field: "PostUp / PostDown", message: { key: "scriptsIgnored" }, severity: "warning" });
  }
  if (config.interface.unknown_keys.length > 0) {
    items.push({
      field: "Unknown interface fields",
      fieldKey: "unknownFields",
      message: { key: "unknownIgnored", values: { keys: config.interface.unknown_keys.join(", ") } },
      severity: "warning",
    });
  }

  config.peers.forEach((peer, idx) => {
    const label = config.peers.length > 1 ? `[Peer ${idx + 1}]` : "[Peer]";

    if (!peer.public_key) {
      items.push({ field: `${label} PublicKey`, message: { key: "publicKeyRequired" }, severity: "error" });
    } else {
      items.push(keyItem(`${label} PublicKey`, peer.public_key));
    }
    if (peer.preshared_key) {
      items.push(keyItem(`${label} PresharedKey`, peer.preshared_key));
    }

    if (peer.allowed_ips.length === 0) {
      items.push({ field: `${label} AllowedIPs`, message: { key: "noAllowedIps" }, severity: "error" });
    }
    for (const ip of peer.allowed_ips) {
      items.push(
        isCidrOrIp(ip)
          ? { field: `${label} AllowedIPs`, message: { text: ip }, severity: "ok" }
          : { field: `${label} AllowedIPs`, message: { key: "invalidCidr", values: { value: ip } }, severity: "error" },
      );
    }

    if (peer.raw_endpoint) {
      if (!peer.endpoint_port) {
        items.push({
          field: `${label} Endpoint`,
          message: { key: "missingPort", values: { value: peer.raw_endpoint } },
          severity: "error",
        });
      } else {
        const range = wireguardRange(caps, "peer_port");
        items.push(
          range && !inRange(peer.endpoint_port, range)
            ? {
                field: `${label} Endpoint`,
                message: { key: "invalidPort", values: { value: peer.endpoint_port, ...range } },
                severity: "error",
              }
            : { field: `${label} Endpoint`, message: { text: peer.raw_endpoint }, severity: "ok" },
        );
      }
    }
  });

  return items;
}

// ============================================================================
// Sub-components
// ============================================================================

function ValidationIcon({ severity }: { severity: ValidationItem["severity"] }) {
  if (severity === "error") return <AlertCircle className="h-3.5 w-3.5 text-destructive flex-shrink-0" />;
  if (severity === "warning") return <AlertTriangle className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />;
  return <CheckCircle2 className="h-3.5 w-3.5 text-green-500 flex-shrink-0" />;
}

function ValidationPanel({ items }: { items: ValidationItem[] }) {
  const t = useTranslations("wireguardTools");
  if (items.length === 0) return null;

  const errors = items.filter((i) => i.severity === "error");
  const warnings = items.filter((i) => i.severity === "warning");
  const oks = items.filter((i) => i.severity === "ok");

  return (
    <div className="space-y-1 text-sm">
      <div className="flex gap-2 mb-2 text-xs text-muted-foreground">
        {errors.length > 0 && (
          <span className="text-destructive font-medium">{t("importConfig.errorCount", { count: errors.length })}</span>
        )}
        {warnings.length > 0 && (
          <span className="text-amber-600 font-medium">{t("importConfig.warningCount", { count: warnings.length })}</span>
        )}
        {oks.length > 0 && (
          <span className="text-green-600 font-medium">{t("importConfig.validCount", { count: oks.length })}</span>
        )}
      </div>
      <div className="space-y-1 pr-2">
        {[...errors, ...warnings, ...oks].map((item, idx) => (
          <div
            key={idx}
            className="flex items-start gap-2 py-1 px-2 rounded-md bg-muted/50"
          >
            <ValidationIcon severity={item.severity} />
            <div className="min-w-0 flex-1">
              <span className="font-medium text-xs text-muted-foreground">{item.fieldKey ? t(`importConfig.fields.${item.fieldKey}`) : item.field}: </span>
              <span className="text-xs">
                {"key" in item.message
                  ? t(`importConfig.validation.${item.message.key}`, item.message.values)
                  : item.message.text}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// Main component
// ============================================================================

interface ImportConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /** Every configured WireGuard interface (names and listen ports in use). */
  interfaces: WireGuardInterface[];
  capabilities: WireGuardCapabilities | null;
}

/** Seeded from props on mount; the page remounts it (a new `key`) on every open. */
export function ImportConfigModal({
  open,
  onOpenChange,
  onSuccess,
  interfaces,
  capabilities,
}: ImportConfigModalProps) {
  const t = useTranslations("wireguardTools");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();
  const [step, setStep] = useState<1 | 2>(1);
  const [configText, setConfigText] = useState("");
  const [parsedConfig, setParsedConfig] = useState<ParsedConfig | null>(null);
  const [validationItems, setValidationItems] = useState<ValidationItem[]>([]);
  const [interfaceName, setInterfaceName] = useState("");
  const [peerNames, setPeerNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const existingNames = interfaces.map((i) => i.name);

  // A close while the import runs would drop a failed import's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleConfigChange = (source: string) => {
    setConfigText(source);
    if (source.trim()) {
      const parsed = parseWireGuardConfig(source);
      setParsedConfig(parsed);
      setValidationItems(validateConfig(parsed, capabilities));
    } else {
      setParsedConfig(null);
      setValidationItems([]);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => handleConfigChange(ev.target?.result as string ?? "");
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleNextStep = () => {
    if (!parsedConfig) return;
    setInterfaceName(nextInterfaceName(existingNames));
    setPeerNames(parsedConfig.peers.map((p, idx) => suggestedPeerName(p, idx)));
    setImportError(null);
    setStep(2);
  };

  const handleImport = async () => {
    if (!parsedConfig) return;
    const { iface, peers } = importForms(parsedConfig, interfaceName, peerNames, capabilities);
    const issue = createProblem(iface, peers, capabilities, interfaces);
    if (issue) {
      setImportError(problemText(issue));
      return;
    }

    setLoading(true);
    setImportError(null);
    try {
      await wireguardService.createInterface(iface, capabilities, peers);
    } catch (err) {
      setImportError(thrownMessage(err, t("importConfig.importFailed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const hasErrors = validationItems.some((v) => v.severity === "error");
  const canProceed = !!parsedConfig && !hasErrors && configText.trim() !== "";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden p-0">
        <div className="flex-shrink-0 px-6 pt-6 pb-3 pr-12 space-y-3">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              {t("importConfig.title")}
            </DialogTitle>
            <DialogDescription>
              {step === 1
                ? t("importConfig.step1Description")
                : t("importConfig.step2Description")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className={step === 1 ? "text-primary font-semibold" : ""}>{t("importConfig.stepUpload")}</span>
            <ArrowRight className="h-3 w-3" />
            <span className={step === 2 ? "text-primary font-semibold" : ""}>{t("importConfig.stepPreview")}</span>
          </div>

          <Separator />
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="px-6 pb-2">

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".conf,text/plain"
                className="hidden"
                onChange={handleFileUpload}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4 mr-2" />
                {t("importConfig.uploadFile")}
              </Button>
              <span className="text-xs text-muted-foreground">{t("importConfig.orPasteBelow")}</span>
            </div>

            <div className="space-y-1">
              <Textarea
                aria-label={t("importConfig.title")}
                placeholder={"[Interface]\nPrivateKey = ...\nAddress = 10.0.0.2/32\n\n[Peer]\nPublicKey = ...\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.example.com:51820"}
                value={configText}
                onChange={(e) => handleConfigChange(e.target.value)}
                className="font-mono text-xs min-h-[180px] resize-none"
              />
            </div>

            {validationItems.length > 0 && (
              <div className="space-y-2">
                <Label className="text-xs font-medium">{t("importConfig.configCheck")}</Label>
                <ValidationPanel items={validationItems} />
              </div>
            )}

            {configText.trim() === "" && (
              <p className="text-xs text-muted-foreground text-center py-2">
                {t("importConfig.emptyHint")}
              </p>
            )}
          </div>
        )}

        {step === 2 && parsedConfig && (
          <div className="space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Network className="h-4 w-4 text-primary" />
                  {t("importConfig.interface")}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="iface-name" className="text-xs">
                    {t("importConfig.interfaceName")} <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="iface-name"
                    value={interfaceName}
                    onChange={(e) => setInterfaceName(e.target.value)}
                    placeholder="wg0"
                    className="font-mono"
                  />
                  {existingNames.includes(interfaceName.trim()) && (
                    <p className="text-xs text-destructive">
                      {t("importConfig.interfaceExists", { name: interfaceName.trim() })}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs rounded-lg bg-muted/50 px-3 py-2">
                  <div className="flex items-center gap-2 py-1">
                    <Key className="h-3.5 w-3.5 text-amber-500" />
                    <span className="text-muted-foreground">{t("importConfig.privateKey")}</span>
                    {parsedConfig.interface.private_key ? (
                      <Badge variant="secondary" className="bg-green-500/10 text-green-600 text-[10px] px-1">
                        {t("importConfig.configured")}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 text-[10px] px-1">
                        {tc("notSet")}
                      </Badge>
                    )}
                  </div>
                  {parsedConfig.interface.addresses.map((addr, i) => (
                    <div key={i} className="flex items-center gap-2 py-1">
                      <Network className="h-3.5 w-3.5 text-green-500" />
                      <span className="text-muted-foreground">{t("importConfig.address")}</span>
                      <span className="font-mono">{addr}</span>
                    </div>
                  ))}
                  {parsedConfig.interface.listen_port && (
                    <div className="flex items-center gap-2 py-1">
                      <Globe className="h-3.5 w-3.5 text-blue-500" />
                      <span className="text-muted-foreground">{t("importConfig.listenPort")}</span>
                      <span className="font-mono">{parsedConfig.interface.listen_port}</span>
                    </div>
                  )}
                  {parsedConfig.interface.mtu && (
                    <div className="flex items-center gap-2 py-1">
                      <span className="text-muted-foreground">MTU</span>
                      <span className="font-mono">{parsedConfig.interface.mtu}</span>
                    </div>
                  )}
                  {parsedConfig.interface.fwmark && (
                    <div className="flex items-center gap-2 py-1">
                      <span className="text-muted-foreground">{t("importConfig.fwmark")}</span>
                      <span className="font-mono">{parsedConfig.interface.fwmark}</span>
                    </div>
                  )}
                </div>
              </div>

              <Separator />

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Users className="h-4 w-4 text-purple-500" />
                  {t("importConfig.peerCount", { count: parsedConfig.peers.length })}
                </div>

                {parsedConfig.peers.map((peer, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="space-y-1">
                      <Label htmlFor={`peer-name-${idx}`} className="text-xs">
                        {t("importConfig.peerName")} <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id={`peer-name-${idx}`}
                        value={peerNames[idx] ?? ""}
                        onChange={(e) => {
                          const next = [...peerNames];
                          next[idx] = e.target.value;
                          setPeerNames(next);
                        }}
                        placeholder={`imported-peer-${idx + 1}`}
                        className="font-mono text-sm"
                        maxLength={capabilities?.limits.peer_name_max}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-y-1 text-xs text-muted-foreground">
                      {peer.public_key && (
                        <div className="flex items-start gap-2">
                          <Key className="h-3.5 w-3.5 mt-0.5 text-amber-500 flex-shrink-0" />
                          <span className="font-mono truncate">{peer.public_key}</span>
                        </div>
                      )}
                      {peer.allowed_ips.length > 0 && (
                        <div className="flex items-start gap-2">
                          <Network className="h-3.5 w-3.5 mt-0.5 text-green-500 flex-shrink-0" />
                          <span className="font-mono">{peer.allowed_ips.join(", ")}</span>
                        </div>
                      )}
                      {peer.raw_endpoint && (
                        <div className="flex items-center gap-2">
                          <Globe className="h-3.5 w-3.5 text-blue-500 flex-shrink-0" />
                          <span className="font-mono">{peer.raw_endpoint}</span>
                        </div>
                      )}
                      {peer.persistent_keepalive && (
                        <div className="flex items-center gap-2">
                          <span>{t("importConfig.keepalive", { seconds: peer.persistent_keepalive })}</span>
                        </div>
                      )}
                      {peer.preshared_key && (
                        <div className="flex items-center gap-2">
                          <Key className="h-3.5 w-3.5 text-purple-500 flex-shrink-0" />
                          <span>{t("importConfig.pskConfigured")}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <FormErrorLine message={importError} />
          </div>
        )}

          </div>
        </ScrollArea>

        <DialogFooter className="flex-shrink-0 px-6 py-4 border-t border-border">
          {step === 1 ? (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button onClick={handleNextStep} disabled={!canProceed}>
                {t("importConfig.next")}
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep(1)} disabled={loading}>
                {t("importConfig.back")}
              </Button>
              <Button
                onClick={handleImport}
                disabled={loading || !interfaceName.trim() || peerNames.some((n) => !n.trim())}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {t("importConfig.importing")}
                  </>
                ) : (
                  t("importConfig.importConfig")
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
