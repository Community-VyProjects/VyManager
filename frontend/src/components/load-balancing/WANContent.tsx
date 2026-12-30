"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Activity, ArrowLeftRight, Globe, Network,
  Pencil, Plus, RefreshCw, Search, Settings2, Trash2,
} from "lucide-react";
import {
  lbService, type LBConfig, type LBCapabilities, type WANInterfaceHealth, type WANRule,
} from "@/lib/api/load-balancing";
import { wanNeedsHealth } from "@/lib/api/load-balancing-wan-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { WANGlobalsModal } from "./WANGlobalsModal";
import { WANInterfaceModal } from "./WANInterfaceModal";
import { WANRuleModal } from "./WANRuleModal";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

type OpenDialog =
  | { kind: "globals" }
  // A null health check or rule adds one.
  | { kind: "health"; health: WANInterfaceHealth | null }
  | { kind: "rule"; rule: WANRule | null };

export function WANContent() {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const canEdit = canWrite(FeatureGroup.LOAD_BALANCING);

  const [config, setConfig] = useState<LBConfig | null>(null);
  const [capabilities, setCapabilities] = useState<LBCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [ifaceSearch, setIfaceSearch] = useState("");
  const [ruleSearch, setRuleSearch] = useState("");

  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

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

  const reload = () => void handleRefresh();
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  const wan = config?.wan;
  const interfaceHealth = wan?.interface_health ?? [];
  const rules = wan?.rules ?? [];

  const openConfirm = (action: Pick<PageConfirmAction, "title" | "description" | "confirmLabel" | "run">) => {
    setConfirm({ ...action, failedMessage: tc("deleteFailed"), destructive: true, onSuccess: reload });
    setConfirmOpen(true);
  };

  const confirmRemove = (description: string) =>
    openConfirm({
      title: t("removeTitle"),
      description,
      confirmLabel: tc("remove"),
      run: () => lbService.deleteWAN(),
    });

  // VyOS refuses rules and settings without a health check, so the last one goes with the whole section.
  const confirmDeleteHealth = (name: string) => {
    if (wan && interfaceHealth.length === 1 && wanNeedsHealth(wan)) {
      confirmRemove(t("interfaces.removeLast", { name }));
      return;
    }
    openConfirm({
      title: t("interfaces.removeTitle", { name }),
      description: t("interfaces.removeDescription"),
      confirmLabel: tc("delete"),
      run: () => lbService.deleteInterfaceHealth(name),
    });
  };

  const confirmDeleteRule = (id: string) =>
    openConfirm({
      title: t("rules.deleteTitle", { id }),
      description: t("rules.deleteDescription"),
      confirmLabel: tc("delete"),
      run: () => lbService.deleteWANRule(id),
    });

  const filteredIfaces = interfaceHealth.filter((i) =>
    i.interface.toLowerCase().includes(ifaceSearch.toLowerCase()) ||
    i.nexthop?.toLowerCase().includes(ifaceSearch.toLowerCase())
  );

  const filteredRules = rules.filter((r) =>
    r.rule_id.includes(ruleSearch) ||
    r.description?.toLowerCase().includes(ruleSearch.toLowerCase()) ||
    r.inbound_interface?.toLowerCase().includes(ruleSearch.toLowerCase())
  );

  if (loading) {
    return <PageLoading />;
  }

  if (error && !config) {
    return <PageLoadFailed message={error} onRetry={() => void handleRefresh()} busy={refreshing} />;
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t("subtitle")}
          </p>
        </div>
        <div className="flex gap-2">
          {canEdit && wan?.configured && (
            <Button
              variant="outline" size="sm" className="text-destructive hover:text-destructive"
              disabled={refreshing}
              onClick={() => confirmRemove(t("removeDescription"))}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {t("remove")}
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" disabled={refreshing} onClick={() => setDialog({ kind: "globals" })}>
              <Settings2 className="h-4 w-4 mr-2" />
              {t("globalSettings")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
            {tc("refresh")}
          </Button>
        </div>
      </div>

      <FormErrorLine message={error} />

      {/* Global settings summary */}
      {wan && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: t("disableSourceNat"), active: wan.disable_source_nat },
            { label: t("summary.localTraffic"), active: wan.enable_local_traffic },
            { label: t("summary.flushOnFailover"), active: wan.flush_connections },
            { label: t("summary.stickyConnections"), active: wan.sticky_connections.inbound },
            ...(capabilities?.features.wan_only_default_route.supported ? [{ label: t("onlyDefaultRoute"), active: wan.only_default_route }] : []),
          ].map(({ label, active }) => (
            <div
              key={label}
              className={`rounded-lg border p-3 text-xs ${active
                ? "border-primary/30 bg-primary/5 text-primary"
                : "border-border bg-muted/30 text-muted-foreground"
              }`}
            >
              <div className={`h-1.5 w-1.5 rounded-full mb-1.5 ${active ? "bg-primary" : "bg-muted-foreground/30"}`} />
              <span aria-hidden="true">{label}</span>
              <span className="sr-only">{tc("inlineLabel", { label })} {active ? tc("enabled") : tc("disabled")}</span>
            </div>
          ))}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10">
                <Network className="h-4 w-4 text-blue-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">{interfaceHealth.length}</p>
                <p className="text-xs text-muted-foreground">{t("stats.monitoredInterfaces")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-green-500/10">
                <Activity className="h-4 w-4 text-green-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {interfaceHealth.reduce((sum, i) => sum + i.tests.length, 0)}
                </p>
                <p className="text-xs text-muted-foreground">{t("healthTests")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500/10">
                <ArrowLeftRight className="h-4 w-4 text-orange-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">{rules.length}</p>
                <p className="text-xs text-muted-foreground">{t("stats.lbRules")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* -------------------------------------------------------------------- */}
      {/* Interface Health section */}
      {/* -------------------------------------------------------------------- */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">{t("interfaces.title")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("interfaces.subtitle")}
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm" disabled={refreshing}
              onClick={() => setDialog({ kind: "health", health: null })}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> {tc("addInterface")}
            </Button>
          )}
        </div>

        <div className="rounded-lg border border-border bg-card">
          <div className="p-4 border-b border-border">
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="pl-9 h-8 text-sm"
                placeholder={t("interfaces.search")}
                aria-label={t("interfaces.search")}
                value={ifaceSearch}
                onChange={(e) => setIfaceSearch(e.target.value)}
              />
            </div>
          </div>

          {interfaceHealth.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
                <Network className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium">{t("interfaces.empty")}</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                {t("interfaces.emptyHint")}
              </p>
              {canEdit && (
                <Button
                  size="sm" variant="outline" disabled={refreshing}
                  onClick={() => setDialog({ kind: "health", health: null })}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> {tc("addInterface")}
                </Button>
              )}
            </div>
          ) : (
            <ScrollArea>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("interface")}</TableHead>
                    <TableHead>{t("nexthopGateway")}</TableHead>
                    <TableHead>{t("interfaces.failureSuccessCount")}</TableHead>
                    <TableHead>{t("healthTests")}</TableHead>
                    {canEdit && <TableHead className="w-20" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredIfaces.map((iface) => (
                    <TableRow key={iface.interface}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="font-medium text-sm font-mono">{iface.interface}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm font-mono">{iface.nexthop ?? "—"}</span>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">
                          {iface.failure_count ?? capabilities?.defaults.wan_failure_count} / {iface.success_count ?? capabilities?.defaults.wan_success_count}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {iface.tests.length === 0 ? (
                            <span className="text-xs text-muted-foreground">{tc("none")}</span>
                          ) : (
                            iface.tests.map((test) => (
                              <Badge key={test.test_id} variant="secondary" className="text-xs">
                                {test.type ?? capabilities?.defaults.wan_test_type}
                                {test.target ? ` → ${test.target}` : ""}
                              </Badge>
                            ))
                          )}
                        </div>
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 w-7 p-0"
                              disabled={refreshing}
                              aria-label={tc("edit")}
                              onClick={() => setDialog({ kind: "health", health: iface })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                              disabled={refreshing}
                              aria-label={tc("delete")}
                              onClick={() => confirmDeleteHealth(iface.interface)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                  {filteredIfaces.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={canEdit ? 5 : 4} className="text-center py-8 text-muted-foreground">
                        {tc("noMatch", { search: ifaceSearch })}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </ScrollArea>
          )}
        </div>
      </div>

      {/* -------------------------------------------------------------------- */}
      {/* Rules section */}
      {/* -------------------------------------------------------------------- */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">{t("rules.title")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("rules.subtitle")}
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm" disabled={refreshing}
              onClick={() => setDialog({ kind: "rule", rule: null })}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> {t("addRule")}
            </Button>
          )}
        </div>

        <div className="rounded-lg border border-border bg-card">
          <div className="p-4 border-b border-border">
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="pl-9 h-8 text-sm"
                placeholder={t("rules.search")}
                aria-label={t("rules.search")}
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
              />
            </div>
          </div>

          {rules.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
                <ArrowLeftRight className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium">{t("rules.empty")}</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                {t("rules.emptyHint")}
              </p>
              {canEdit && (
                <Button
                  size="sm" variant="outline" disabled={refreshing}
                  onClick={() => setDialog({ kind: "rule", rule: null })}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("addRule")}
                </Button>
              )}
            </div>
          ) : (
            <ScrollArea>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">{t("rules.rule")}</TableHead>
                    <TableHead>{tc("description")}</TableHead>
                    <TableHead>{t("rules.inbound")}</TableHead>
                    <TableHead>{t("outboundInterfaces")}</TableHead>
                    <TableHead>{t("rules.flags")}</TableHead>
                    {canEdit && <TableHead className="w-20" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRules.map((rule) => (
                    <TableRow key={rule.rule_id}>
                      <TableCell>
                        <Badge variant="outline" className="font-mono">{rule.rule_id}</Badge>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">
                          {rule.description || "—"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm font-mono">{rule.inbound_interface ?? "—"}</span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {rule.interfaces.length === 0 ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : (
                            rule.interfaces.map((i) => (
                              <Badge key={i.interface} variant="secondary" className="text-xs font-mono">
                                {i.interface}{i.weight ? ` (w:${i.weight})` : ""}
                              </Badge>
                            ))
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {rule.failover && <Badge variant="outline" className="text-xs">{t("rules.flagFailover")}</Badge>}
                          {rule.per_packet_balancing && <Badge variant="outline" className="text-xs">{t("rules.flagPerPacket")}</Badge>}
                          {rule.exclude && <Badge variant="outline" className="text-xs text-orange-500">{t("rules.flagExclude")}</Badge>}
                          {rule.protocol && <Badge variant="outline" className="text-xs">{rule.protocol}</Badge>}
                        </div>
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 w-7 p-0"
                              disabled={refreshing}
                              aria-label={tc("edit")}
                              onClick={() => setDialog({ kind: "rule", rule })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                              disabled={refreshing}
                              aria-label={tc("delete")}
                              onClick={() => confirmDeleteRule(rule.rule_id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                  {filteredRules.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={canEdit ? 6 : 5} className="text-center py-8 text-muted-foreground">
                        {tc("noMatch", { search: ruleSearch })}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </ScrollArea>
          )}
        </div>
      </div>

      {wan && capabilities && dialog?.kind === "globals" && (
        <WANGlobalsModal wan={wan} capabilities={capabilities} onOpenChange={closeDialog} onSuccess={reload} />
      )}
      {capabilities && dialog?.kind === "health" && (
        <WANInterfaceModal
          health={dialog.health}
          configured={interfaceHealth}
          capabilities={capabilities}
          onOpenChange={closeDialog}
          onSuccess={reload}
        />
      )}
      {wan && capabilities && dialog?.kind === "rule" && (
        <WANRuleModal rule={dialog.rule} wan={wan} capabilities={capabilities} onOpenChange={closeDialog} onSuccess={reload} />
      )}

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
