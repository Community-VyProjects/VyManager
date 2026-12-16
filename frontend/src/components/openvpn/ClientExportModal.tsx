"use client";

import { useEffect, useState, type FormEvent } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Loader2 } from "lucide-react";
import {
  openvpnService,
  type OpenvpnExportCertificate,
  type OpenvpnInterface,
} from "@/lib/api/openvpn";
import { isExportRemoteHost } from "@/lib/api/openvpn-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { downloadText } from "@/lib/download";

const EXAMPLE_HOST = "vpn.example.com";
const PROFILE_TYPE = "application/x-openvpn-profile";

interface ClientExportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interfaceData: OpenvpnInterface | null;
}

/** First certificate whose Common Name is the client's name, or "". */
function certificateFor(client: string, certificates: OpenvpnExportCertificate[]): string {
  return certificates.find((c) => c.cn === client)?.name ?? "";
}

/** The page passes a `key` that changes per open, so every pick is seeded from props here. */
export function ClientExportModal({ open, onOpenChange, interfaceData }: ClientExportModalProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const clients = interfaceData?.server?.clients ?? [];
  const configuredCa = interfaceData?.tls?.ca_certificates[0] ?? "";

  const [caOptions, setCaOptions] = useState<string[]>([]);
  const [certificates, setCertificates] = useState<OpenvpnExportCertificate[]>([]);
  const [ca, setCa] = useState(configuredCa);
  /** The `server client` the profile is for; "" picks the certificate by hand. */
  const [assignedClient, setAssignedClient] = useState("");
  const [certificate, setCertificate] = useState("");
  /** "" derives the key from the certificate. */
  const [keyName, setKeyName] = useState("");
  const [remoteHost, setRemoteHost] = useState(interfaceData?.local_host ?? "");
  // The lists are read once per open, and the dialog is mounted per open.
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [result, setResult] = useState<{ filename: string; config: string } | null>(null);

  // The first enabled client is offered first; its certificate is matched once the list is read.
  const firstClient = (clients.find((c) => !c.disable) ?? clients[0])?.name ?? "";

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async () => {
      try {
        const options = await openvpnService.getExportOptions();
        if (!active) return;
        setCaOptions(options.cas);
        setCertificates(options.certificates);
        if (!options.cas.includes(configuredCa) && options.cas.length === 1) setCa(options.cas[0]);
        if (firstClient) {
          setAssignedClient(firstClient);
          setCertificate(certificateFor(firstClient, options.certificates));
        }
      } catch (err) {
        if (active) setLoadError(thrownMessage(err, t("export.loadFailed")));
      } finally {
        if (active) setOptionsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [open, configuredCa, firstClient, t]);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  if (!interfaceData) return null;

  const selectedClient = clients.find((c) => c.name === assignedClient);
  const matched = assignedClient ? certificateFor(assignedClient, certificates) : "";
  const certificateLabels = Object.fromEntries(
    certificates.filter((c) => c.cn).map((c) => [c.name, t("export.certificateWithCn", { name: c.name, cn: c.cn ?? "" })]),
  );
  const clientLabels = Object.fromEntries(
    clients.filter((c) => c.disable).map((c) => [c.name, t("export.disabledClient", { name: c.name })]),
  );
  const busy = loading || optionsLoading;
  /** A changed field ends the error the last check or request left. */
  const edited = <T,>(set: (value: T) => void) => (value: T) => {
    setError(null);
    set(value);
  };

  const handleGenerate = async (event: FormEvent) => {
    event.preventDefault();
    if (!isExportRemoteHost(remoteHost)) return setError(t("export.errors.remoteHostInvalid"));
    if (!ca) return setError(t("export.errors.caRequired"));
    if (!certificate) return setError(t("export.errors.certificateRequired"));
    setLoading(true);
    setError(null);
    try {
      const res = await openvpnService.exportClientConfig({
        interface: interfaceData.name,
        ca,
        certificate,
        key: keyName || undefined,
        remote_host: remoteHost.trim() || undefined,
      });
      // A failed build answers `success: false`: the dialog stays open with its error.
      if (res.success && res.config) {
        setResult({ filename: res.filename || `${interfaceData.name}-${certificate}.ovpn`, config: res.config });
      } else {
        setError(res.error || t("export.generateFailed"));
      }
    } catch (err) {
      setError(thrownMessage(err, t("export.generateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleGenerate} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download className="h-5 w-5 text-primary" />
              {t("export.title")}
            </DialogTitle>
            <DialogDescription>
              {result
                ? t("export.resultDescription", { name: interfaceData.name })
                : t("export.description", { name: interfaceData.name })}
            </DialogDescription>
          </DialogHeader>

          <FormErrorLine message={error} />
          <FormErrorLine message={loadError} />

          {!result ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="export-remote-host">{t("export.serverAddress")}</Label>
                <Input
                  id="export-remote-host"
                  value={remoteHost}
                  onChange={(e) => edited(setRemoteHost)(e.target.value)}
                  placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_HOST })}
                  disabled={loading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="export-ca">{t("export.caCertificate")}</Label>
                <NamedListSelect
                  id="export-ca"
                  value={ca}
                  names={caOptions}
                  onValueChange={edited(setCa)}
                  noneLabel={optionsLoading ? tc("loading") : t("export.selectCa")}
                  disabled={busy}
                />
              </div>

              {clients.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="export-client">{t("export.assignedClient")}</Label>
                  <NamedListSelect
                    id="export-client"
                    value={assignedClient}
                    names={clients.map((c) => c.name)}
                    labels={clientLabels}
                    onValueChange={(name) => {
                      setError(null);
                      setAssignedClient(name);
                      if (name) setCertificate(certificateFor(name, certificates));
                    }}
                    noneLabel={t("export.manual")}
                    disabled={busy}
                  />
                  {selectedClient && matched && (
                    <p className="text-xs text-muted-foreground">
                      {t.rich("export.matchedCert", {
                        cert: matched,
                        mono: (chunks) => <span className="font-mono">{chunks}</span>,
                      })}
                      {selectedClient.ip.length > 0 ? (
                        <>
                          {" "}
                          {t.rich("export.fixedIp", {
                            ip: selectedClient.ip.join(t("shared.listSeparator")),
                            mono: (chunks) => <span className="font-mono">{chunks}</span>,
                          })}
                        </>
                      ) : null}
                    </p>
                  )}
                  {selectedClient && !matched && !optionsLoading && (
                    <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 p-3">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="text-xs text-amber-700 dark:text-amber-500">
                        {t.rich("export.noMatch", {
                          name: assignedClient,
                          mono: (chunks) => <span className="font-mono">{chunks}</span>,
                        })}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="export-certificate">{t("export.clientCertificate")}</Label>
                <NamedListSelect
                  id="export-certificate"
                  value={certificate}
                  names={certificates.map((c) => c.name)}
                  labels={certificateLabels}
                  onValueChange={(name) => {
                    setError(null);
                    setCertificate(name);
                    // A certificate picked by hand is no longer the one matched to the client.
                    setAssignedClient("");
                  }}
                  noneLabel={optionsLoading ? tc("loading") : t("export.selectClientCert")}
                  disabled={busy}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="export-key">{t("export.clientKey")}</Label>
                <NamedListSelect
                  id="export-key"
                  value={keyName}
                  names={certificates.map((c) => c.name)}
                  onValueChange={edited(setKeyName)}
                  noneLabel={t("export.sameAsCert")}
                  disabled={busy}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-lg border border-green-600/20 bg-green-600/10 p-4">
                <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">{t("export.profileReady")}</p>
                  <p className="text-xs text-muted-foreground font-mono break-all">{result.filename}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t("export.secretWarning")}</p>
            </div>
          )}

          <DialogFooter>
            {!result ? (
              <>
                <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" disabled={busy}>
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t("export.generating")}
                    </>
                  ) : (
                    t("export.generate")
                  )}
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={() => setResult(null)}>
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  {t("shared.back")}
                </Button>
                <Button type="button" onClick={() => downloadText(result.filename, result.config, PROFILE_TYPE)}>
                  <Download className="mr-2 h-4 w-4" />
                  {t("export.download")}
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
