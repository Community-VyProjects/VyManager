"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  RefreshCw,
  Pencil,
  Lock,
  Network,
  Shield,
  Key,
  Globe,
} from "lucide-react";
import { httpsService, HTTPSCapabilities, HTTPSConfig } from "@/lib/api/https";
import { httpsConfigured, httpsDefault, httpsRestContainer, httpsTlsDefaults, httpsVerifyClientModes } from "@/lib/api/https-save-ops";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { HTTPSModal } from "./HTTPSModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

export function HTTPSContent() {
  const t = useTranslations("https");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.HTTPS);

  const [config, setConfig] = useState<HTTPSConfig | null>(null);
  const [capabilities, setCapabilities] = useState<HTTPSCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // A new key remounts the dialog, so it opens on the config on screen.
  const openModal = () => {
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    try {
      setLoading(true);
      setError(null);
      const [data, read] = await Promise.all([
        httpsService.getConfig(refresh),
        httpsService.getCapabilities().then(
          (caps) => ({ caps, failure: null }),
          (err: unknown) => ({ caps: null, failure: answeredMessage(err, t("content.loadFailed")) }),
        ),
      ]);
      if (overtaken()) return;
      setConfig(data);
      setCapabilities(read.caps);
      setError(read.failure);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("content.loadFailed")));
    } finally {
      if (!overtaken()) setLoading(false);
    }
  }, [t, loads]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSuccess = async () => {
    setModalOpen(false);
    await loadData(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  if (error && !config) {
    return <PageLoadFailed message={error} onRetry={() => loadData()} />;
  }

  const configured = config ? httpsConfigured(config) : false;
  const capsReady = capabilities !== null;
  const restContainer = httpsRestContainer(capabilities);
  const hasVerifyClient = httpsVerifyClientModes(capabilities).length > 0;
  const tlsDefaults = httpsTlsDefaults(capabilities);
  const portDefault = httpsDefault(capabilities, "port");

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Lock className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">HTTPS</h1>
                  {!hasWritePermission && (
                    <Badge variant="secondary">{t("content.viewOnly")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {t("content.subtitle")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => loadData(true)}>
                <RefreshCw className="h-4 w-4 mr-2" />
                {tc("refresh")}
              </Button>
              {hasWritePermission && capsReady && (
                <Button size="sm" onClick={openModal}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {configured ? t("content.editConfiguration") : t("content.configureHttps")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 overflow-auto">
          {!configured ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Lock className="h-12 w-12 text-muted-foreground/30 mb-4" />
                <p className="text-sm font-medium text-foreground mb-1">{t("content.notConfigured")}</p>
                <p className="text-xs text-muted-foreground mb-4">
                  {t("content.notConfiguredHelp")}
                </p>
                {hasWritePermission && capsReady && (
                  <Button size="sm" onClick={openModal}>
                    {t("content.configureHttps")}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {/* Network card */}
              <Card>
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Network className="h-4 w-4 text-primary" />
                    <p className="text-sm font-semibold">{t("content.network")}</p>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">{tc("port")}</span>
                      <span className="font-mono text-xs">
                        {config!.port ?? (portDefault != null ? tc("defaultPlaceholder", { value: String(portDefault) }) : "—")}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">{t("content.listenAddresses")}</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {config!.listen_addresses.length > 0 ? (
                          config!.listen_addresses.map((a) => (
                            <Badge key={a} variant="secondary" className="font-mono text-xs">{a}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">{tc("defaultPlaceholder", { value: tc("shown.all") })}</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">{t("content.allowedClients")}</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {config!.allow_client_addresses.length > 0 ? (
                          config!.allow_client_addresses.map((a) => (
                            <Badge key={a} variant="outline" className="font-mono text-xs">{a}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">{tc("defaultPlaceholder", { value: tc("shown.all") })}</span>
                        )}
                      </div>
                    </div>
                    {config!.vrf && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground w-32 shrink-0">{tc("vrf")}</span>
                        <Badge variant="outline" className="font-mono text-xs">{config!.vrf}</Badge>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">{t("content.httpRedirect")}</span>
                      {config!.enable_http_redirect ? (
                        <Badge className="text-xs bg-green-500/10 text-green-600 border-green-500/20">{tc("enabled")}</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">{tc("disabled")}</span>
                      )}
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">{t("content.tlsVersions")}</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {config!.tls_versions.length > 0 ? (
                          config!.tls_versions.map((v) => (
                            <Badge key={v} variant="secondary" className="font-mono text-xs">{v}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {tlsDefaults.length > 0 ? tc("defaultPlaceholder", { value: tlsDefaults.join(", ") }) : "—"}
                          </span>
                        )}
                      </div>
                    </div>
                    {config!.request_body_size_limit != null && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground w-32 shrink-0">{t("content.bodySizeLimit")}</span>
                        <span className="font-mono text-xs">{config!.request_body_size_limit} MB</span>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Certificates card */}
              <Card>
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-primary" />
                    <p className="text-sm font-semibold">{t("content.certificates")}</p>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">{t("content.certificate")}</span>
                      {config!.certificates.certificate ? (
                        <Badge variant="outline" className="font-mono text-xs">{config!.certificates.certificate}</Badge>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">{t("content.caCertificate")}</span>
                      {config!.certificates.ca_certificate ? (
                        <Badge variant="outline" className="font-mono text-xs">{config!.certificates.ca_certificate}</Badge>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">{t("content.dhParameters")}</span>
                      {config!.certificates.dh_params ? (
                        <Badge variant="outline" className="font-mono text-xs">{config!.certificates.dh_params}</Badge>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </div>
                    {hasVerifyClient && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground w-32 shrink-0">{t("content.verifyClient")}</span>
                        {config!.certificates.verify_client ? (
                          <Badge variant="outline" className="font-mono text-xs">{config!.certificates.verify_client}</Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* API card */}
              <Card>
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-primary" />
                    <p className="text-sm font-semibold">API</p>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <Key className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-muted-foreground w-28 shrink-0">{t("content.apiKeys")}</span>
                      <span className="font-mono text-xs">{t("content.keysConfigured", { count: config!.api.keys.length })}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">REST API</span>
                      {restContainer ? (
                        config!.api.rest.enabled ? (
                          <div className="flex gap-1">
                            <Badge className="text-xs bg-green-500/10 text-green-600 border-green-500/20">{tc("enabled")}</Badge>
                            {config!.api.rest.debug && <Badge variant="secondary" className="text-xs">{t("content.debug")}</Badge>}
                            {config!.api.rest.strict && <Badge variant="secondary" className="text-xs">{t("content.strict")}</Badge>}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">{tc("disabled")}</span>
                        )
                      ) : (
                        <div className="flex gap-1">
                          {config!.api.rest.debug && <Badge variant="secondary" className="text-xs">{t("content.debug")}</Badge>}
                          {config!.api.rest.strict && <Badge variant="secondary" className="text-xs">{t("content.strict")}</Badge>}
                          {!config!.api.rest.debug && !config!.api.rest.strict && (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </div>
                      )}
                    </div>
                    {config!.api.rest.authentication.oidc.issuer && (
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground w-32 shrink-0">{t("content.oidcIssuer")}</span>
                        <span className="font-mono text-xs break-all">{config!.api.rest.authentication.oidc.issuer}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground w-32 shrink-0">GraphQL</span>
                      {config!.api.graphql.enabled ? (
                        <div className="flex gap-1">
                          <Badge className="text-xs bg-green-500/10 text-green-600 border-green-500/20">{tc("enabled")}</Badge>
                          {config!.api.graphql.introspection && <Badge variant="secondary" className="text-xs">{t("content.introspection")}</Badge>}
                          {config!.api.graphql.authentication.auth_type && (
                            <Badge variant="secondary" className="text-xs font-mono">
                              {config!.api.graphql.authentication.auth_type}
                            </Badge>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">{tc("disabled")}</span>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

      <HTTPSModal
        key={modalKey}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={handleSuccess}
        config={config}
        capabilities={capabilities}
      />
    </>
  );
}
