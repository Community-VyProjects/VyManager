"use client";

import { useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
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
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  AlertCircle,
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
  importForms,
  importPeerNames,
  importProblem,
  nextInterfaceName,
  parseWireGuardConfig,
  type ParsedConfig,
} from "@/lib/api/wireguard-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { useWireGuardProblemText } from "./wireguard-problem";

// ============================================================================
// Paste-step notices: parts of the file the router will not get. Problems
// that block the import come from the save check (`importProblem`).
// ============================================================================

type NoticeKey = "noAddress" | "dnsIgnored" | "scriptsIgnored" | "unknownIgnored";

interface Notice {
  // Config identifiers ("[Interface] DNS") are shown as-is; fieldKey marks the
  // English field label that is translated at render time.
  field: string;
  fieldKey?: "unknownFields";
  key: NoticeKey;
  values?: Record<string, string>;
}

function configNotices(config: ParsedConfig, list: (values: string[]) => string): Notice[] {
  const notices: Notice[] = [];
  if (config.interface.addresses.length === 0) notices.push({ field: "[Interface] Address", key: "noAddress" });
  if (config.interface.has_dns) notices.push({ field: "[Interface] DNS", key: "dnsIgnored" });
  if (config.interface.has_scripts) notices.push({ field: "PostUp / PostDown", key: "scriptsIgnored" });
  if (config.interface.unknown_keys.length > 0) {
    notices.push({
      field: "Unknown interface fields",
      fieldKey: "unknownFields",
      key: "unknownIgnored",
      values: { keys: list(config.interface.unknown_keys) },
    });
  }
  return notices;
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
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();
  const locale = useLocale();
  const list = (values: string[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(values);
  const [step, setStep] = useState<1 | 2>(1);
  const [configText, setConfigText] = useState("");
  const [parsedConfig, setParsedConfig] = useState<ParsedConfig | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [interfaceName, setInterfaceName] = useState("");
  const [peerNames, setPeerNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const existingNames = interfaces.map((i) => i.name);

  // The paste step checks the file with the names the preview step will suggest.
  const pasteProblem = parsedConfig
    ? importProblem(parsedConfig, nextInterfaceName(existingNames), importPeerNames(parsedConfig), capabilities, interfaces)
    : null;
  const notices = parsedConfig ? configNotices(parsedConfig, list) : [];

  // A close while the import runs would drop a failed import's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleConfigChange = (source: string) => {
    setConfigText(source);
    setFileError(null);
    setParsedConfig(source.trim() ? parseWireGuardConfig(source) : null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => handleConfigChange(ev.target?.result as string ?? "");
    reader.onerror = () => setFileError(t("importConfig.fileReadFailed"));
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleNextStep = () => {
    if (!parsedConfig) return;
    setInterfaceName(nextInterfaceName(existingNames));
    setPeerNames(importPeerNames(parsedConfig));
    setImportError(null);
    setStep(2);
  };

  const handleImport = async () => {
    if (!parsedConfig) return;
    const issue = importProblem(parsedConfig, interfaceName, peerNames, capabilities, interfaces);
    if (issue) {
      setImportError(problemText(issue));
      return;
    }
    const { iface, peers } = importForms(parsedConfig, interfaceName, peerNames, capabilities);

    setLoading(true);
    setImportError(null);
    try {
      await wireguardService.createInterface(iface, capabilities, peers);
    } catch (err) {
      setImportError(caughtMessage(err, t("importConfig.importFailed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const canProceed = !!parsedConfig && !pasteProblem;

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

        <div className="flex-1 min-h-0 overflow-y-auto pr-4">
          <div className="pl-6 pr-2 pb-2">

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
                spellCheck={false}
                autoComplete="off"
                className="font-mono text-xs min-h-[180px] resize-none"
              />
            </div>

            <FormErrorLine message={fileError} />

            {parsedConfig && (pasteProblem || notices.length > 0) && (
              <div className="space-y-2">
                <Label className="text-xs font-medium">{t("importConfig.configCheck")}</Label>
                <div className="space-y-1 text-sm">
                  {pasteProblem && (
                    <div className="flex items-start gap-2 py-1 px-2 rounded-md bg-muted/50">
                      <AlertCircle className="h-3.5 w-3.5 text-destructive flex-shrink-0" />
                      <span className="text-xs">{problemText(pasteProblem)}</span>
                    </div>
                  )}
                  {notices.map((notice) => (
                    <div
                      key={`${notice.field}:${notice.key}`}
                      className="flex items-start gap-2 py-1 px-2 rounded-md bg-muted/50"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-xs text-muted-foreground">
                          {notice.fieldKey ? t(`importConfig.fields.${notice.fieldKey}`) : notice.field}:{" "}
                        </span>
                        <span className="text-xs">{t(`importConfig.validation.${notice.key}`, notice.values)}</span>
                      </div>
                    </div>
                  ))}
                </div>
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
                    {t("shared.interfaceName")} <span className="text-destructive">*</span>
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
                      {t("validation.interfaceExists", { name: interfaceName.trim() })}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs rounded-lg bg-muted/50 px-3 py-2">
                  <div className="flex items-center gap-2 py-1">
                    <Key className="h-3.5 w-3.5 text-amber-500" />
                    <span className="text-muted-foreground">{t("shared.privateKey")}</span>
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600 text-[10px] px-1">
                      {t("shared.configured")}
                    </Badge>
                  </div>
                  {parsedConfig.interface.addresses.map((addr) => (
                    <div key={addr} className="flex items-center gap-2 py-1">
                      <Network className="h-3.5 w-3.5 text-green-500" />
                      <span className="text-muted-foreground">{t("importConfig.address")}</span>
                      <span className="font-mono">{addr}</span>
                    </div>
                  ))}
                  {parsedConfig.interface.listen_port && (
                    <div className="flex items-center gap-2 py-1">
                      <Globe className="h-3.5 w-3.5 text-blue-500" />
                      <span className="text-muted-foreground">{t("shared.listenPort")}</span>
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
                  {t("shared.peerCount", { count: parsedConfig.peers.length })}
                </div>

                {parsedConfig.peers.map((peer, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="space-y-1">
                      <Label htmlFor={`peer-name-${idx}`} className="text-xs">
                        {t("shared.peerName")} <span className="text-destructive">*</span>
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
                          <span className="font-mono">{list(peer.allowed_ips)}</span>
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
          </div>
        )}

          </div>
        </div>

        {step === 2 && importError && (
          <div className="flex-shrink-0 px-6">
            <FormErrorLine message={importError} />
          </div>
        )}

        <DialogFooter className="flex-shrink-0 px-6 py-4 border-t border-border">
          {step === 1 ? (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                {tc("cancel")}
              </Button>
              <Button onClick={handleNextStep} disabled={!canProceed}>
                {t("shared.next")}
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep(1)} disabled={loading}>
                {t("shared.back")}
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
