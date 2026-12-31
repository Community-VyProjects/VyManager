"use client";

import { Fragment, useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Radio,
  RefreshCw,
  Pencil,
  Trash2,
  Plus,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  routerAdvertService,
  type RouterAdvertCapabilities,
  type RouterAdvertConfig,
  type RouterAdvertInterface,
} from "@/lib/api/router-advert";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { RouterAdvertInterfaceModal } from "./RouterAdvertInterfaceModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "deleteInterface"; name: string } | { kind: "removeService" };

export function RouterAdvertContent() {
  const t = useTranslations("routerAdvert");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.ROUTER_ADVERT);

  const [config, setConfig] = useState<RouterAdvertConfig | null>(null);
  const [capabilities, setCapabilities] = useState<RouterAdvertCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedInterface, setExpandedInterface] = useState<string | null>(null);

  // The edited interface and the confirm subject stay set after close so the dialog text does not change while it animates out.
  const [interfaceModalOpen, setInterfaceModalOpen] = useState(false);
  const [interfaceModalKey, setInterfaceModalKey] = useState(0);
  const [editingInterface, setEditingInterface] = useState<RouterAdvertInterface | null>(null);

  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [loads] = useState(() => new Loads());
  const loadData = useCallback(
    async (refresh: boolean) => {
      const overtaken = loads.begin();
      try {
        const [caps, cfg] = await Promise.all([
          routerAdvertService.getCapabilities(),
          routerAdvertService.getConfig(refresh),
        ]);
        if (overtaken()) return;
        setCapabilities(caps);
        setConfig(cfg);
        setError(null);
      } catch (err) {
        if (!overtaken()) setError(caughtMessage(err, t("content.loadFailed")));
      } finally {
        if (!overtaken()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [t, loads],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  const writeBusy = refreshing;

  const openInterfaceModal = (iface: RouterAdvertInterface | null) => {
    setEditingInterface(iface);
    setInterfaceModalKey((k) => k + 1);
    setInterfaceModalOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  if (!config || !capabilities) {
    return <PageLoadFailed message={error} onRetry={retry} />;
  }

  const defaults = capabilities.defaults;
  const totalPrefixes = config.interfaces.reduce((s, i) => s + i.prefixes.length, 0);
  const totalRoutes = config.interfaces.reduce((s, i) => s + i.routes.length, 0);
  const configuredNames = config.interfaces.map((i) => i.name);
  const defaultValue = (value: string) => tc("defaultPlaceholder", { value });

  // Deleting the only configured interface removes the whole service, so the delete reads the
  // names on screen and the action is built each render.
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction =>
    subject.kind === "deleteInterface"
      ? {
          title: t("delete.title"),
          description: t.rich("delete.description", {
            name: subject.name,
            mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
          }),
          confirmLabel: tc("remove"),
          failedMessage: tc("operationFailed"),
          destructive: true,
          run: () => routerAdvertService.deleteInterface(subject.name, configuredNames),
          onSuccess: () => void reload(),
        }
      : {
          title: t("remove.title"),
          description: t("remove.description"),
          confirmLabel: tc("apply"),
          failedMessage: t("remove.failed"),
          destructive: true,
          run: () => routerAdvertService.deleteService(),
          onSuccess: () => void reload(),
        };

  // A refresh that no longer shows the subject the confirm was opened for closes it.
  const subjectPresent =
    confirmSubject?.kind === "deleteInterface"
      ? configuredNames.includes(confirmSubject.name)
      : config.configured;
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Radio className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  <Badge
                    variant={config.configured ? "default" : "secondary"}
                    className={config.configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}
                  >
                    {config.configured ? t("content.configured") : tc("notConfigured")}
                  </Badge>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button size="sm" onClick={() => openInterfaceModal(null)} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {tc("addInterface")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openConfirm({ kind: "removeService" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.removeService")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 pt-4 overflow-auto space-y-6">
          {/* Stat cards */}
          <div className="grid grid-cols-3 gap-4">
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalInterfaces")}
              value={String(config.interfaces.length)}
            />
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalPrefixes")}
              value={String(totalPrefixes)}
            />
            <StatCard
              icon={<Radio className="h-4 w-4 text-primary" />}
              iconBg="bg-primary/10"
              label={t("content.totalRoutes")}
              value={String(totalRoutes)}
            />
          </div>

          {/* Interfaces card */}
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
                  <Radio className="h-4 w-4" />
                  {t("content.interfaces")}
                </CardTitle>
                {hasWrite && (
                  <Button size="sm" variant="outline" onClick={() => openInterfaceModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-1" />
                    {tc("addInterface")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {config.interfaces.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" aria-label={t("content.colExpand")} />
                      <TableHead>{t("content.colInterface")}</TableHead>
                      <TableHead>{t("content.colManaged")}</TableHead>
                      <TableHead>{t("content.colOtherConfig")}</TableHead>
                      <TableHead>{t("shared.preference")}</TableHead>
                      <TableHead>{t("shared.prefixes")}</TableHead>
                      <TableHead>{t("shared.routes")}</TableHead>
                      {hasWrite && <TableHead className="w-[80px]">{tc("actions")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {config.interfaces.map((iface) => (
                      <Fragment key={iface.name}>
                        <TableRow
                          className="cursor-pointer"
                          onClick={() => setExpandedInterface(expandedInterface === iface.name ? null : iface.name)}
                        >
                          <TableCell className="text-muted-foreground" onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-expanded={expandedInterface === iface.name}
                              aria-label={t("content.detailsOf", { name: iface.name })}
                              onClick={() =>
                                setExpandedInterface(expandedInterface === iface.name ? null : iface.name)
                              }
                            >
                              {expandedInterface === iface.name ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </Button>
                          </TableCell>
                          <TableCell className="font-mono font-medium">{iface.name}</TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                iface.managed_flag
                                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                  : "text-muted-foreground"
                              }
                            >
                              {iface.managed_flag ? t("content.yes") : t("content.no")}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="secondary"
                              className={
                                iface.other_config_flag
                                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                  : "text-muted-foreground"
                              }
                            >
                              {iface.other_config_flag ? t("content.yes") : t("content.no")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {iface.default_preference ?? defaultValue(defaults.default_preference)}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{iface.prefixes.length}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{iface.routes.length}</TableCell>
                          {hasWrite && (
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => openInterfaceModal(iface)}
                                  disabled={writeBusy}
                                  aria-label={t("shared.edit", { name: iface.name })}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => openConfirm({ kind: "deleteInterface", name: iface.name })}
                                  disabled={writeBusy}
                                  aria-label={tc("removeValue", { value: iface.name })}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>

                        {expandedInterface === iface.name && (
                          <TableRow>
                            <TableCell colSpan={hasWrite ? 8 : 7} className="bg-muted/30 py-3 px-4">
                              <ExpandedDetail iface={iface} defaults={defaults} />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="rounded-full p-3 bg-muted mb-3">
                    <Radio className="h-6 w-6 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium mb-1">{t("content.emptyTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("content.emptyHint")}</p>
                  {hasWrite && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-4"
                      onClick={() => openInterfaceModal(null)}
                      disabled={writeBusy}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      {tc("addInterface")}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {hasWrite && (
        <RouterAdvertInterfaceModal
          key={`interface-${interfaceModalKey}`}
          open={interfaceModalOpen}
          onOpenChange={setInterfaceModalOpen}
          existing={editingInterface}
          configuredNames={configuredNames}
          capabilities={capabilities}
          onSuccess={() => void reload()}
        />
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}

// ---- Expanded detail panel ----

function ExpandedDetail({
  iface,
  defaults,
}: {
  iface: RouterAdvertInterface;
  defaults: RouterAdvertCapabilities["defaults"];
}) {
  const t = useTranslations("routerAdvert");
  const tc = useTranslations("common");
  const separator = t("shared.separator");
  const defaultValue = (value: string) => tc("defaultPlaceholder", { value });
  const flagBadge = (label: string, tone: string) => (
    <Badge variant="secondary" className={`text-xs ${tone}`}>
      {label}
    </Badge>
  );
  const amber = "bg-amber-500/10 text-amber-600 dark:text-amber-400";
  return (
    <div className="space-y-4">
      {/* Prefixes */}
      {iface.prefixes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("shared.prefixes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("detail.prefix")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.preferredLt")}</TableHead>
                <TableHead className="text-xs h-7">{t("shared.flags")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.prefixes.map((p) => (
                <TableRow key={p.prefix}>
                  <TableCell className="font-mono text-sm py-1.5">{p.prefix}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {p.valid_lifetime ?? defaultValue(defaults.prefix_valid_lifetime)}
                  </TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {p.preferred_lifetime ?? defaultValue(defaults.prefix_preferred_lifetime)}
                  </TableCell>
                  <TableCell className="py-1.5">
                    <div className="flex gap-1 flex-wrap">
                      {p.decrement_lifetime && flagBadge(t("shared.decrementLifetime"), "")}
                      {p.deprecate_prefix && flagBadge(t("shared.deprecatePrefix"), "")}
                      {p.no_autonomous_flag && flagBadge(t("shared.noAutonomousFlag"), amber)}
                      {p.no_on_link_flag && flagBadge(t("shared.noOnLinkFlag"), amber)}
                      {!p.decrement_lifetime && !p.deprecate_prefix && !p.no_autonomous_flag && !p.no_on_link_flag && (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Routes */}
      {iface.routes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("shared.routes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("detail.route")}</TableHead>
                <TableHead className="text-xs h-7">{t("shared.preference")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.routes.map((r) => (
                <TableRow key={r.route}>
                  <TableCell className="font-mono text-sm py-1.5">{r.route}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {r.route_preference ?? defaultValue(defaults.route_preference)}
                  </TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {r.valid_lifetime ?? defaultValue(defaults.route_valid_lifetime)}
                    {r.no_remove_route && (
                      <Badge variant="secondary" className="ml-2 text-xs bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        {t("shared.noRemoveRoute")}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* NAT64 */}
      {iface.nat64_prefixes.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("shared.nat64Prefixes")}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-7">{t("shared.nat64Prefix")}</TableHead>
                <TableHead className="text-xs h-7">{t("detail.validLt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.nat64_prefixes.map((n) => (
                <TableRow key={n.prefix}>
                  <TableCell className="font-mono text-sm py-1.5">{n.prefix}</TableCell>
                  <TableCell className="text-sm py-1.5 text-muted-foreground">
                    {n.valid_lifetime ?? defaultValue(defaults.nat64prefix_valid_lifetime)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* DNS */}
      {(iface.name_server.length > 0 || iface.dnssl.length > 0) && (
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
            {t("shared.dns")}
          </p>
          <div className="space-y-1.5 text-sm">
            {iface.name_server.length > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground w-28 shrink-0">{t("detail.nameServers")}</span>
                <span className="font-mono">{iface.name_server.join(separator)}</span>
              </div>
            )}
            {iface.dnssl.length > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground w-28 shrink-0">{t("detail.searchList")}</span>
                <span>{iface.dnssl.join(separator)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {iface.prefixes.length === 0 &&
        iface.routes.length === 0 &&
        iface.nat64_prefixes.length === 0 &&
        iface.name_server.length === 0 &&
        iface.dnssl.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-2">{t("detail.noAdditional")}</p>
        )}
    </div>
  );
}

// ---- StatCard ----

interface StatCardProps {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
}

function StatCard({ icon, iconBg, label, value }: StatCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-md p-2 ${iconBg}`}>{icon}</div>
          <div>
            <p className="text-2xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
