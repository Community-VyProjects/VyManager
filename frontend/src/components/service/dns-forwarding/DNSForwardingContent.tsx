"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Globe, RefreshCw, Plus, Pencil, Trash2, Settings2, Server, Network, Database } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  dnsForwardingService,
  type AuthoritativeDomain,
  type DNSForwardingCapabilities,
  type DNSForwardingConfig,
  type DomainForwarder,
  type NameServerEntry,
  type ZoneCache,
} from "@/lib/api/dns-forwarding";
import type { ApiError } from "@/lib/types/api";
import { DNSForwardingSettingsModal } from "./DNSForwardingSettingsModal";
import { DNSForwardingNameServerModal } from "./DNSForwardingNameServerModal";
import { DNSForwardingDomainModal } from "./DNSForwardingDomainModal";
import { DNSForwardingAuthDomainModal } from "./DNSForwardingAuthDomainModal";
import { DNSForwardingZoneCacheModal } from "./DNSForwardingZoneCacheModal";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

type DeleteKind = "nameServer" | "domain" | "zone" | "zoneCache";

interface DeleteTarget {
  kind: DeleteKind;
  name: string;
}

/** A read-only setting line: label and value. */
function ValueRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono text-right">{value}</span>
    </div>
  );
}

/** A labelled list of values as chips, or a dash when empty. */
function ChipList({ label, values }: { label: string; values: string[] }) {
  return (
    <div>
      <span className="text-muted-foreground block mb-1">{label}</span>
      {values.length === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {values.map((value) => (
            <Badge key={value} variant="secondary" className="font-mono text-xs">
              {value}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, value, label }: { icon: ReactNode; value: ReactNode; label: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-md p-2 bg-primary/10">{icon}</div>
          <div>
            <p className="text-2xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** `ip:port` (`[ipv6]:port`), or the bare address without a port. */
function serverText(ns: NameServerEntry): string {
  if (ns.port == null) return ns.ip;
  return ns.ip.includes(":") ? `[${ns.ip}]:${ns.port}` : `${ns.ip}:${ns.port}`;
}

function recordCount(domain: AuthoritativeDomain): number {
  return Object.values(domain.records).reduce((sum, rows) => sum + rows.length, 0);
}

export function DNSForwardingContent() {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.DNS_FORWARDING);

  const [config, setConfig] = useState<DNSForwardingConfig | null>(null);
  const [caps, setCaps] = useState<DNSForwardingCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The active tab survives the reload after a save.
  const [tab, setTab] = useState("forwarding");

  // Each modal keeps its subject after close (no Add/Edit flip during the
  // animation) and gets a fresh key on every open so it seeds from props.
  const [modalKey, setModalKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [nsOpen, setNsOpen] = useState(false);
  const [editingNs, setEditingNs] = useState<NameServerEntry | null>(null);
  const [domainOpen, setDomainOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<DomainForwarder | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [editingAuth, setEditingAuth] = useState<AuthoritativeDomain | null>(null);
  const [zcOpen, setZcOpen] = useState(false);
  const [editingZc, setEditingZc] = useState<ZoneCache | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // The `configured` state the Remove dialog was opened for: a refresh that
  // changes it closes the dialog.
  const [removeOpenFor, setRemoveOpenFor] = useState<boolean | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          dnsForwardingService.getConfig(refreshData),
          dnsForwardingService.getCapabilities(),
        ]);
        setConfig(configData);
        setCaps(capsData);
        setError(null);
      } catch (err) {
        setError((err as ApiError).message || t("content.loadFailed"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !caps) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>{tc("retry")}</Button>
      </div>
    );
  }

  if (removeOpenFor !== null && removeOpenFor !== config.configured) {
    setRemoveOpenFor(null);
  }

  const writeBusy = refreshing;
  const canAdd = hasWrite && config.configured;
  const zoneCacheSupported = caps.features.zone_cache.supported;
  const activeTab = tab === "zone-cache" && !zoneCacheSupported ? "forwarding" : tab;
  const flag = (on: boolean) => (on ? t("content.yes") : t("content.no"));
  const shown = (value: string | number | null) => (value == null ? tc("notSet") : String(value));

  const targetExists = (target: DeleteTarget): boolean => {
    switch (target.kind) {
      case "nameServer":
        return config.name_servers.some((ns) => ns.ip === target.name);
      case "domain":
        return config.domain_forwarders.some((d) => d.domain === target.name);
      case "zone":
        return config.authoritative_domains.some((d) => d.domain === target.name);
      case "zoneCache":
        return config.zone_caches.some((z) => z.zone === target.name);
    }
  };
  // A refresh that dropped the row the delete dialog was opened for closes it.
  if (deleteOpen && deleteTarget && !targetExists(deleteTarget)) setDeleteOpen(false);

  const nextKey = () => setModalKey((k) => k + 1);
  const openNameServer = (entry: NameServerEntry | null) => {
    setEditingNs(entry);
    nextKey();
    setNsOpen(true);
  };
  const openDomain = (domain: DomainForwarder | null) => {
    setEditingDomain(domain);
    nextKey();
    setDomainOpen(true);
  };
  const openAuth = (domain: AuthoritativeDomain | null) => {
    setEditingAuth(domain);
    nextKey();
    setAuthOpen(true);
  };
  const openZoneCache = (zone: ZoneCache | null) => {
    setEditingZc(zone);
    nextKey();
    setZcOpen(true);
  };
  const openSettings = () => {
    nextKey();
    setSettingsOpen(true);
  };
  const openDelete = (kind: DeleteKind, name: string) => {
    setDeleteTarget({ kind, name });
    nextKey();
    setDeleteOpen(true);
  };

  const afterSave = () => {
    void refresh();
  };

  const rowActions = (name: string, onEdit: () => void, onDelete: () => void) => (
    <TableCell className="text-right">
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={t("content.editRow", { name })}
          onClick={onEdit}
          disabled={writeBusy}
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-destructive hover:text-destructive"
          aria-label={t("content.deleteRow", { name })}
          onClick={onDelete}
          disabled={writeBusy}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </TableCell>
  );

  const deleteTitles: Record<DeleteKind, string> = {
    nameServer: t("delete.nameServerTitle"),
    domain: t("delete.domainTitle"),
    zone: t("delete.zoneTitle"),
    zoneCache: t("delete.zoneCacheTitle"),
  };

  const runDelete = (target: DeleteTarget) => {
    switch (target.kind) {
      case "nameServer":
        return dnsForwardingService.deleteNameServer(config, target.name);
      case "domain":
        return dnsForwardingService.deleteDomain(config, target.name);
      case "zone":
        return dnsForwardingService.deleteAuthDomain(config, target.name);
      case "zoneCache":
        return dnsForwardingService.deleteZoneCache(config, target.name);
    }
  };

  const deleteDescription = (target: DeleteTarget) => {
    const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;
    switch (target.kind) {
      case "nameServer":
        return t.rich("delete.nameServerDescription", { name: target.name, mono });
      case "domain":
        return t.rich("delete.domainDescription", { name: target.name, mono });
      case "zone":
        return t.rich("delete.zoneDescription", { name: target.name, mono });
      case "zoneCache":
        return t.rich("delete.zoneCacheDescription", { name: target.name, mono });
    }
  };

  const addButton = (label: string, onClick: () => void) =>
    hasWrite && (
      <Button size="sm" variant="outline" onClick={onClick} disabled={!canAdd || writeBusy}>
        <Plus className="h-4 w-4 mr-2" />
        {label}
      </Button>
    );

  const ecs = config.ecs_options;

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Globe className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                  <Badge
                    variant={config.configured ? "default" : "secondary"}
                    className={config.configured ? "bg-green-500/10 text-green-600 border-green-500/20" : ""}
                  >
                    {config.configured ? t("content.configured") : t("content.unconfigured")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && (
                <Button variant="outline" size="sm" onClick={openSettings} disabled={writeBusy}>
                  <Settings2 className="h-4 w-4 mr-2" />
                  {t("content.editSettings")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setRemoveOpenFor(config.configured)}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("service.remove")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          <div className="grid grid-cols-4 gap-4">
            <StatCard
              icon={<Network className="h-4 w-4 text-primary" />}
              value={config.listen_addresses.length}
              label={t("labels.listenAddresses")}
            />
            <StatCard
              icon={<Server className="h-4 w-4 text-primary" />}
              value={config.name_servers.length}
              label={t("labels.nameServers")}
            />
            <StatCard
              icon={<Globe className="h-4 w-4 text-primary" />}
              value={config.domain_forwarders.length}
              label={t("content.domainForwarders")}
            />
            <StatCard
              icon={<Database className="h-4 w-4 text-primary" />}
              value={config.cache_size ?? "—"}
              label={t("labels.cacheSize")}
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="forwarding">{t("content.tabForwarding")}</TabsTrigger>
              <TabsTrigger value="local-dns">{t("content.tabLocalDns")}</TabsTrigger>
              {zoneCacheSupported && <TabsTrigger value="zone-cache">{t("content.tabZoneCache")}</TabsTrigger>}
              <TabsTrigger value="advanced">{t("content.tabAdvanced")}</TabsTrigger>
            </TabsList>

            <TabsContent value="forwarding" className="space-y-4 mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("labels.nameServers")}</h3>
                  {addButton(t("content.addNameServer"), () => openNameServer(null))}
                </div>
                {config.name_servers.length === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                    {t("content.noNameServers")}
                  </CardContent>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("labels.ipAddress")}</TableHead>
                        <TableHead>{t("labels.port")}</TableHead>
                        {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {config.name_servers.map((ns) => (
                        <TableRow key={ns.ip}>
                          <TableCell className="font-mono">{ns.ip}</TableCell>
                          <TableCell className="font-mono">{shown(ns.port)}</TableCell>
                          {hasWrite &&
                            rowActions(ns.ip, () => openNameServer(ns), () => openDelete("nameServer", ns.ip))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>

              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.domainForwarders")}</h3>
                  {addButton(t("content.addDomain"), () => openDomain(null))}
                </div>
                {config.domain_forwarders.length === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                    {t("content.noDomainForwarders")}
                  </CardContent>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("labels.domain")}</TableHead>
                        <TableHead>{t("labels.nameServers")}</TableHead>
                        <TableHead>{t("content.flags")}</TableHead>
                        {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {config.domain_forwarders.map((df) => (
                        <TableRow key={df.domain}>
                          <TableCell className="font-mono">{df.domain}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {df.name_servers.map((ns) => (
                                <Badge key={ns.ip} variant="secondary" className="font-mono text-xs">
                                  {serverText(ns)}
                                </Badge>
                              ))}
                              {df.name_servers.length === 0 && <span className="text-muted-foreground">—</span>}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              {df.addnta && (
                                <Badge variant="outline" className="text-xs" title={t("labels.addnta")}>
                                  {t("content.nta")}
                                </Badge>
                              )}
                              {df.recursion_desired && (
                                <Badge variant="outline" className="text-xs" title={t("labels.recursionDesired")}>
                                  {t("content.rd")}
                                </Badge>
                              )}
                              {!df.addnta && !df.recursion_desired && <span className="text-muted-foreground">—</span>}
                            </div>
                          </TableCell>
                          {hasWrite &&
                            rowActions(df.domain, () => openDomain(df), () => openDelete("domain", df.domain))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>

              <Card>
                <div className="p-4 border-b">
                  <h3 className="font-semibold">{t("content.resolverSettings")}</h3>
                </div>
                <CardContent className="pt-4 space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-x-8 gap-y-2">
                    <ValueRow label={t("labels.dnssec")} value={shown(config.dnssec)} />
                    <ValueRow label={t("labels.port")} value={shown(config.port)} />
                    <ValueRow label={t("labels.system")} value={flag(config.system)} />
                    <ValueRow label={t("labels.ignoreHostsFile")} value={flag(config.ignore_hosts_file)} />
                    <ValueRow label={t("labels.noServeRfc1918")} value={flag(config.no_serve_rfc1918)} />
                  </div>
                  <div className="grid grid-cols-2 gap-x-8 gap-y-2">
                    <ChipList label={t("labels.listenAddresses")} values={config.listen_addresses} />
                    <ChipList label={t("labels.allowFrom")} values={config.allow_from} />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="local-dns" className="mt-4">
              <Card>
                <div className="flex items-center justify-between p-4 border-b">
                  <h3 className="font-semibold">{t("content.authoritativeZones")}</h3>
                  {addButton(t("content.addZone"), () => openAuth(null))}
                </div>
                {config.authoritative_domains.length === 0 ? (
                  <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                    {t("content.noAuthoritativeZones")}
                  </CardContent>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("labels.zone")}</TableHead>
                        <TableHead>{t("content.recordCount")}</TableHead>
                        <TableHead>{tc("status")}</TableHead>
                        {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {config.authoritative_domains.map((ad) => (
                        <TableRow key={ad.domain}>
                          <TableCell className="font-mono">{ad.domain}</TableCell>
                          <TableCell>{recordCount(ad)}</TableCell>
                          <TableCell>
                            {ad.disabled ? (
                              <Badge variant="secondary" className="bg-muted text-muted-foreground">
                                {tc("disabled")}
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="bg-green-500/10 text-green-600">
                                {t("content.active")}
                              </Badge>
                            )}
                          </TableCell>
                          {hasWrite && rowActions(ad.domain, () => openAuth(ad), () => openDelete("zone", ad.domain))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>
            </TabsContent>

            {zoneCacheSupported && (
              <TabsContent value="zone-cache" className="mt-4">
                <Card>
                  <div className="flex items-center justify-between p-4 border-b">
                    <h3 className="font-semibold">{t("content.tabZoneCache")}</h3>
                    {addButton(t("content.addZoneCache"), () => openZoneCache(null))}
                  </div>
                  {config.zone_caches.length === 0 ? (
                    <CardContent className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                      {t("content.noZoneCaches")}
                    </CardContent>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("labels.zone")}</TableHead>
                          <TableHead>{t("labels.source")}</TableHead>
                          <TableHead>{t("labels.dnssec")}</TableHead>
                          <TableHead>{t("labels.zonemd")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config.zone_caches.map((zc) => (
                          <TableRow key={zc.zone}>
                            <TableCell className="font-mono">{zc.zone}</TableCell>
                            <TableCell className="font-mono text-sm">
                              <Badge variant="outline" className="text-xs mr-2">
                                {zc.source_axfr ? t("zoneCache.axfr") : t("labels.url")}
                              </Badge>
                              {zc.source_url ?? zc.source_axfr ?? "—"}
                            </TableCell>
                            <TableCell className="font-mono">{zc.options.dnssec ?? "—"}</TableCell>
                            <TableCell className="font-mono">{zc.options.zonemd ?? "—"}</TableCell>
                            {hasWrite &&
                              rowActions(zc.zone, () => openZoneCache(zc), () => openDelete("zoneCache", zc.zone))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </Card>
              </TabsContent>
            )}

            <TabsContent value="advanced" className="mt-4">
              <div className="grid grid-cols-2 gap-4">
                <Card>
                  <div className="p-4 border-b"><h3 className="font-semibold text-sm">{t("content.timeouts")}</h3></div>
                  <CardContent className="pt-4 space-y-2 text-sm">
                    <ValueRow label={t("labels.timeout")} value={shown(config.timeout)} />
                    <ValueRow label={t("labels.negativeTtl")} value={shown(config.negative_ttl)} />
                    <ValueRow label={t("labels.serveStaleExtension")} value={shown(config.serve_stale_extension)} />
                    {caps.features.minimum_ttl_override.supported && (
                      <ValueRow label={t("labels.minimumTtlOverride")} value={shown(config.minimum_ttl_override)} />
                    )}
                    {caps.features.ttl_percent.supported && (
                      <ValueRow label={t("labels.ttlPercent")} value={shown(config.ttl_percent)} />
                    )}
                    {caps.features.nothing_below_nxdomain.supported && (
                      <ValueRow
                        label={t("labels.nothingBelowNxdomain")}
                        value={shown(config.nothing_below_nxdomain)}
                      />
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <div className="p-4 border-b"><h3 className="font-semibold text-sm">{t("content.routing")}</h3></div>
                  <CardContent className="pt-4 space-y-2 text-sm">
                    <ValueRow label={t("labels.dns64Prefix")} value={shown(config.dns64_prefix)} />
                    <ChipList label={t("labels.sourceAddresses")} values={config.source_addresses} />
                    <ChipList label={t("labels.dhcpInterfaces")} values={config.dhcp_interfaces} />
                    <ChipList label={t("labels.excludeThrottleAddresses")} values={config.exclude_throttle_addresses} />
                    {caps.features.recursion_exclude_address.supported && (
                      <ChipList
                        label={t("labels.recursionExcludeAddresses")}
                        values={config.recursion_exclude_addresses}
                      />
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <div className="p-4 border-b"><h3 className="font-semibold text-sm">{t("content.ecsOptions")}</h3></div>
                  <CardContent className="pt-4 space-y-2 text-sm">
                    <ValueRow label={t("labels.ecsIpv4Bits")} value={shown(ecs.ecs_ipv4_bits)} />
                    <ChipList label={t("labels.ecsAddFor")} values={ecs.ecs_add_for} />
                    <ChipList label={t("labels.ednsSubnetAllowList")} values={ecs.edns_subnet_allow_list} />
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <DNSForwardingSettingsModal
        key={`settings-${modalKey}`}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        capabilities={caps}
        onSuccess={afterSave}
      />
      <DNSForwardingNameServerModal
        key={`ns-${modalKey}`}
        open={nsOpen}
        onOpenChange={setNsOpen}
        nameServer={editingNs}
        config={config}
        capabilities={caps}
        onSuccess={afterSave}
      />
      <DNSForwardingDomainModal
        key={`domain-${modalKey}`}
        open={domainOpen}
        onOpenChange={setDomainOpen}
        domain={editingDomain}
        existingDomains={config.domain_forwarders.map((d) => d.domain)}
        capabilities={caps}
        onSuccess={afterSave}
      />
      <DNSForwardingAuthDomainModal
        key={`auth-${modalKey}`}
        open={authOpen}
        onOpenChange={setAuthOpen}
        authDomain={editingAuth}
        existingDomains={config.authoritative_domains.map((d) => d.domain)}
        capabilities={caps}
        onSuccess={afterSave}
      />
      {zoneCacheSupported && (
        <DNSForwardingZoneCacheModal
          key={`zc-${modalKey}`}
          open={zcOpen}
          onOpenChange={setZcOpen}
          zoneCache={editingZc}
          existingZones={config.zone_caches.map((z) => z.zone)}
          capabilities={caps}
          onSuccess={afterSave}
        />
      )}

      <PageConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        action={
          deleteTarget && {
            title: deleteTitles[deleteTarget.kind],
            description: deleteDescription(deleteTarget),
            confirmLabel: tc("delete"),
            failedMessage: t("delete.failed"),
            destructive: true,
            run: () => runDelete(deleteTarget),
            onSuccess: afterSave,
          }
        }
      />

      <PageConfirmDialog
        open={removeOpenFor !== null && removeOpenFor === config.configured}
        onOpenChange={(next) => {
          if (!next) setRemoveOpenFor(null);
        }}
        action={{
          title: t("service.remove"),
          description: t("service.removeDescription"),
          confirmLabel: tc("remove"),
          failedMessage: t("service.removeFailed"),
          destructive: true,
          run: () => dnsForwardingService.removeForwarding(),
          onSuccess: afterSave,
        }}
      />
    </>
  );
}
