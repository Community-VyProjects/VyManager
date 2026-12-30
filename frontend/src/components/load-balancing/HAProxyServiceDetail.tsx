"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft, Globe, Pencil, RefreshCw,
} from "lucide-react";
import { lbService, type LBConfig, type LBCapabilities } from "@/lib/api/load-balancing";
import { usesSsl } from "@/lib/api/load-balancing-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { shownSection, type SectionPick } from "@/lib/query-tabs";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { AdvancedDetails, DetailRow, SslIcon } from "./HAProxyFields";
import { HAProxyServiceModal } from "./HAProxyServiceModal";
import { HAProxyRulesPanel } from "./HAProxyRulesPanel";
import { PageLoading } from "@/components/layout/PageStates";
import { LoadFailedLine } from "@/components/ui/load-failed-line";

const DETAIL_TABS = ["config", "rules"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

interface Props { serviceName: string }

export function HAProxyServiceDetail({ serviceName }: Props) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const router = useRouter();
  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.LOAD_BALANCING);

  const [config, setConfig] = useState<LBConfig | null>(null);
  const [capabilities, setCapabilities] = useState<LBCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editConfigOpen, setEditConfigOpen] = useState(false);
  const searchParams = useSearchParams();
  const [pickedTab, setPickedTab] = useState<SectionPick<DetailTab> | null>(null);
  // A tab from the URL applies until the user picks one for that URL.
  const link = searchParams.toString();
  const tab = shownSection(DETAIL_TABS, searchParams.get("tab"), link, pickedTab) ?? "config";

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    try {
      const [cap, cfg] = await Promise.all([
        lbService.getCapabilities(),
        lbService.getConfig(refresh),
      ]);
      if (overtaken()) return;
      setCapabilities(cap);
      setConfig(cfg);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("failedToLoad")));
    } finally {
      if (!overtaken()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t, loads]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRefresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  const proxy = config?.reverse_proxy;
  const service = proxy?.services.find((s) => s.name === serviceName);

  if (!service) {
    return (
      <div className="p-6 space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push("/load-balancing/haproxy?tab=services")}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> HAProxy
        </Button>
        {error ? (
          <LoadFailedLine message={error} onRetry={() => void handleRefresh()} busy={refreshing} />
        ) : (
          <FormErrorLine message={t("serviceDetail.notFound", { name: serviceName })} />
        )}
      </div>
    );
  }

  const ssl = usesSsl(service.ssl);
  const certificates = service.ssl?.certificates ?? [];

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <Button variant="ghost" size="sm" className="mb-3 -ml-2 text-muted-foreground"
          onClick={() => router.push("/load-balancing/haproxy?tab=services")}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> HAProxy
        </Button>
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-500/10">
              <Globe className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">{service.name}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                {service.mode && <Badge variant="outline" className="text-xs uppercase">{service.mode}</Badge>}
                {service.port && <span className="text-sm text-muted-foreground">:{service.port}</span>}
                {ssl && <SslIcon />}
                {service.description && (
                  <span className="text-sm text-muted-foreground">{service.description}</span>
                )}
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
            {tc("refresh")}
          </Button>
        </div>
      </div>

      <FormErrorLine message={error} />

      <Tabs value={tab} onValueChange={(id) => setPickedTab({ link, id: id as DetailTab })}>
        <TabsList>
          <TabsTrigger value="config">{t("configuration")}</TabsTrigger>
          <TabsTrigger value="rules">
            {t("rules")}
            {service.rules.length > 0 && (
              <Badge variant="secondary" className="ml-2 text-xs">{service.rules.length}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{t("mode")}</p>
                <p className="font-semibold">{service.mode ?? tc("default")}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{tc("port")}</p>
                <p className="font-semibold font-mono">{service.port ?? "—"}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">SSL</p>
                <p className="font-semibold">
                  {ssl ? t("serviceDetail.certCount", { count: certificates.length }) : tc("none")}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">HTTP→HTTPS</p>
                <p className="font-semibold">{service.redirect_http_to_https ? t("yes") : t("no")}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="pt-4 pb-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{t("serviceDetail.details")}</p>
                {canEdit && (
                  <Button size="sm" variant="outline" disabled={refreshing} onClick={() => setEditConfigOpen(true)}>
                    <Pencil className="h-3.5 w-3.5 mr-1.5" /> {t("editConfiguration")}
                  </Button>
                )}
              </div>

              <div className="space-y-2 text-sm">
                <DetailRow label={t("listenAddresses")}>
                  {service.listen_addresses.length > 0
                    ? service.listen_addresses.map((la) => (
                        <Badge key={la.address} variant="secondary" className="text-xs font-mono mr-1">
                          {la.address}{la.accept_proxy && ` (${tc("shown.proxy")})`}
                        </Badge>
                      ))
                    : <span className="text-muted-foreground">{t("allAddresses")}</span>
                  }
                </DetailRow>
                <DetailRow label={t("backends")}>
                  {service.backends.length > 0
                    ? service.backends.map((be) => (
                        <Badge key={be} variant="outline" className="text-xs mr-1">{be}</Badge>
                      ))
                    : <span className="text-muted-foreground">{tc("none")}</span>
                  }
                </DetailRow>
                {ssl && (
                  <DetailRow label={t("sslCertificates")}>
                    {certificates.map((c) => (
                      <Badge key={c} variant="secondary" className="text-xs mr-1">{c}</Badge>
                    ))}
                  </DetailRow>
                )}
                {service.http_compression && (
                  <DetailRow label={t("serviceDetail.compression")}>
                    {[service.http_compression.algorithm, ...service.http_compression.mime_types].filter(Boolean).join(" · ")}
                  </DetailRow>
                )}
                {service.tcp_request?.inspect_delay && (
                  <DetailRow label={t("serviceModal.inspectDelay")}>{service.tcp_request.inspect_delay}</DetailRow>
                )}
                <AdvancedDetails timeouts={service.timeout} headers={service.http_response_headers} logging={service.logging} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules" className="mt-4">
          {capabilities && (
            <HAProxyRulesPanel
              owner={service.name}
              context={{ kind: "service", rules: service.rules, targets: proxy?.backends ?? [], mode: service.mode }}
              capabilities={capabilities}
              canEdit={canEdit}
              refreshing={refreshing}
              emptyHint={t("serviceDetail.noRulesHint")}
              onChanged={() => void handleRefresh()}
            />
          )}
        </TabsContent>
      </Tabs>

      {editConfigOpen && proxy && capabilities && (
        <HAProxyServiceModal
          service={service}
          proxy={proxy}
          localAddresses={config?.local_addresses ?? []}
          capabilities={capabilities}
          onOpenChange={setEditConfigOpen}
          onSuccess={() => void handleRefresh()}
        />
      )}
    </div>
  );
}
