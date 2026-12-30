"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft, Database, Pencil, RefreshCw, Server,
} from "lucide-react";
import { lbService, type LBConfig, type LBCapabilities } from "@/lib/api/load-balancing";
import { usesSsl } from "@/lib/api/load-balancing-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { shownSection, type SectionPick } from "@/lib/query-tabs";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { AdvancedDetails, DetailRow, SslIcon } from "./HAProxyFields";
import { HAProxyBackendModal } from "./HAProxyBackendModal";
import { HAProxyRulesPanel } from "./HAProxyRulesPanel";
import { PageLoading } from "@/components/layout/PageStates";
import { LoadFailedLine } from "@/components/ui/load-failed-line";

const DETAIL_TABS = ["config", "rules"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

interface Props { backendName: string }

export function HAProxyBackendDetail({ backendName }: Props) {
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
  const backend = proxy?.backends.find((b) => b.name === backendName);

  if (!backend) {
    return (
      <div className="p-6 space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push("/load-balancing/haproxy")}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> HAProxy
        </Button>
        {error ? (
          <LoadFailedLine message={error} onRetry={() => void handleRefresh()} busy={refreshing} />
        ) : (
          <FormErrorLine message={t("backendDetail.notFound", { name: backendName })} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <Button variant="ghost" size="sm" className="mb-3 -ml-2 text-muted-foreground"
          onClick={() => router.push("/load-balancing/haproxy")}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> HAProxy
        </Button>
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/10">
              <Database className="h-5 w-5 text-blue-500" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">{backend.name}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                {backend.mode && <Badge variant="outline" className="text-xs uppercase">{backend.mode}</Badge>}
                {backend.balance && <span className="text-sm text-muted-foreground">{backend.balance}</span>}
                {usesSsl(backend.ssl) && <SslIcon />}
                {backend.description && (
                  <span className="text-sm text-muted-foreground">{backend.description}</span>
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
            {backend.rules.length > 0 && (
              <Badge variant="secondary" className="ml-2 text-xs">{backend.rules.length}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{t("mode")}</p>
                <p className="font-semibold">{backend.mode ?? tc("default")}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{t("balanceAlgorithm")}</p>
                <p className="font-semibold">{backend.balance ?? tc("default")}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{t("servers")}</p>
                <p className="font-semibold">{backend.servers.length}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{t("healthCheck")}</p>
                <p className="font-semibold">{backend.http_check ? t("httpCheck") : backend.health_check ?? tc("none")}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="pt-4 pb-4 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{t("backendDetail.details")}</p>
                {canEdit && (
                  <Button size="sm" variant="outline" disabled={refreshing} onClick={() => setEditConfigOpen(true)}>
                    <Pencil className="h-3.5 w-3.5 mr-1.5" /> {t("editConfiguration")}
                  </Button>
                )}
              </div>

              {/* Servers table */}
              {backend.servers.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mb-2">{t("servers")}</p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-8 text-xs">{tc("name")}</TableHead>
                        <TableHead className="h-8 text-xs">{t("address")}</TableHead>
                        <TableHead className="h-8 text-xs">{tc("port")}</TableHead>
                        <TableHead className="h-8 text-xs">{t("backendDetail.flags")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {backend.servers.map((srv) => (
                        <TableRow key={srv.name}>
                          <TableCell className="py-1.5">
                            <div className="flex items-center gap-1.5">
                              <Server className="h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm font-medium">{srv.name}</span>
                            </div>
                          </TableCell>
                          <TableCell className="py-1.5">
                            <span className="text-sm font-mono">{srv.address ?? "—"}</span>
                          </TableCell>
                          <TableCell className="py-1.5">
                            <span className="text-sm font-mono">{srv.port ?? "—"}</span>
                          </TableCell>
                          <TableCell className="py-1.5">
                            <div className="flex gap-1">
                              {srv.check && <Badge variant="secondary" className="text-xs">{tc("shown.check")}{srv.check_port && ` :${srv.check_port}`}</Badge>}
                              {srv.backup && <Badge variant="outline" className="text-xs">{tc("shown.backup")}</Badge>}
                              {(srv.send_proxy || srv.send_proxy_v2) && (
                                <Badge variant="outline" className="text-xs">{tc("shown.proxy")} {srv.send_proxy_v2 ? "v2" : "v1"}</Badge>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="space-y-2 text-sm">
                {backend.ssl?.ca_certificate && (
                  <DetailRow label={t("caCertificate")}>
                    <Badge variant="secondary" className="text-xs">{backend.ssl.ca_certificate}</Badge>
                  </DetailRow>
                )}
                {backend.ssl?.no_verify && <DetailRow label="SSL">{t("backendModal.sslNoVerify")}</DetailRow>}
                {backend.http_server_close && <DetailRow label={t("backendModal.serverClose")}>{t("yes")}</DetailRow>}
                <AdvancedDetails timeouts={backend.timeout} headers={backend.http_response_headers} logging={backend.logging} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules" className="mt-4">
          {capabilities && (
            <HAProxyRulesPanel
              owner={backend.name}
              context={{ kind: "backend", rules: backend.rules, targets: backend.servers, mode: backend.mode }}
              capabilities={capabilities}
              canEdit={canEdit}
              refreshing={refreshing}
              emptyHint={t("backendDetail.noRulesHint")}
              onChanged={() => void handleRefresh()}
            />
          )}
        </TabsContent>
      </Tabs>

      {editConfigOpen && proxy && capabilities && (
        <HAProxyBackendModal
          backend={backend}
          proxy={proxy}
          capabilities={capabilities}
          onOpenChange={setEditConfigOpen}
          onSuccess={() => void handleRefresh()}
        />
      )}
    </div>
  );
}
