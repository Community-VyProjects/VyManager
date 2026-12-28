"use client";

export const dynamic = 'force-dynamic';

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Plus,
  Search,
  RefreshCw,
  Route,
  Pencil,
  Trash2,
  Network,
  Shield,
  ArrowRight,
  Radio,
  Users,
  Cable,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  mrouteFeatures,
  staticRouteFeatures,
  staticRoutesService,
  type StaticRoute,
  type StaticRoutesCapabilities,
  type StaticRoutesConfig,
  type ArpEntry,
  type MulticastRoute,
} from "@/lib/api/static-routes";
import { cn } from "@/lib/utils";
import { staticRouteFamilyFromSearch, staticRouteTabFromSearch } from "@/lib/query-tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { StaticRouteModal } from "@/components/routing/StaticRouteModal";
import { ArpEntryModal } from "@/components/routing/ArpEntryModal";
import { CreateMrouteModal } from "@/components/routing/CreateMrouteModal";
import { CreateNeighborProxyModal } from "@/components/routing/CreateNeighborProxyModal";
import { RoutingTableModal } from "@/components/routing/RoutingTableModal";
import { RoutingTablesAccordion, type RoutingTableDeleteSubject } from "@/components/routing/RoutingTablesAccordion";
import { StaticRouteMapModal } from "@/components/routing/StaticRouteMapModal";
import { staticRouteDeleteAction } from "@/components/routing/static-route-actions";
import type { NeighborProxyFields, NeighborProxyKind, RouteFamily } from "@/lib/api/static-routes-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PageLoading } from "@/components/layout/PageStates";

/** A delete the page confirms; the accordion hands up its table and table-route deletes. */
type ConfirmSubject =
  | { kind: "route"; route: StaticRoute }
  | { kind: "arp"; interface: string; address: string }
  | { kind: "mroute"; route: MulticastRoute }
  | { kind: "proxy"; proxyKind: NeighborProxyKind; address: string }
  | RoutingTableDeleteSubject;

function StaticRoutesScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("staticRoutes");
  const tr = useTranslations("routingExtras");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<StaticRoutesConfig | null>(null);
  const [capabilities, setCapabilities] = useState<StaticRoutesCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // The section and family come from the URL (a search hit sets them). The user's own pick
  // wins until the URL changes again, so the next search navigation opens its section.
  const url = searchParams.toString();
  const get = (key: string) => searchParams.get(key);
  const [tabPick, setTabPick] = useState<{ value: string; url: string } | null>(null);
  const [familyPick, setFamilyPick] = useState<{ value: RouteFamily; url: string } | null>(null);
  const activeTab = tabPick?.url === url ? tabPick.value : (staticRouteTabFromSearch(get) ?? "routes");
  const selectedType = familyPick?.url === url ? familyPick.value : (staticRouteFamilyFromSearch(get) ?? "ipv4");
  const setActiveTab = (value: string) => setTabPick({ value, url });
  const setSelectedType = (value: RouteFamily) => setFamilyPick({ value, url });

  // Edit dialogs. The subject stays set after close so the title and locked fields do not
  // flip while the dialog animates out; modalKey remounts the dialog on every open.
  const [modalKey, setModalKey] = useState(0);
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<StaticRoute | null>(null);
  const [arpModalOpen, setArpModalOpen] = useState(false);
  const [editingArpEntry, setEditingArpEntry] = useState<{ entry: ArpEntry; interface: string } | null>(null);
  const [mrouteModalOpen, setMrouteModalOpen] = useState(false);
  const [editingMroute, setEditingMroute] = useState<MulticastRoute | null>(null);
  const [proxyModalOpen, setProxyModalOpen] = useState(false);
  const [editingNeighborProxy, setEditingNeighborProxy] = useState<NeighborProxyFields | null>(null);
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [routeMapModalOpen, setRouteMapModalOpen] = useState(false);

  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  // A reload swaps the page for the spinner, so the confirm never outlives its subject.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);

  /** Read config and capabilities; state is only set after the await. */
  const fetchConfig = async (refresh: boolean) => {
    try {
      const [configData, caps] = await Promise.all([
        staticRoutesService.getConfig(refresh),
        staticRoutesService.getCapabilities(),
      ]);
      setConfig(configData);
      setCapabilities(caps);
      setError(null);
    } catch (err) {
      setError(caughtMessage(err, t("errors.loadFailed")));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchConfig(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount; a language switch re-renders via router.refresh()
  }, []);

  /** Re-read the device; the spinner replaces the page (and its dialogs) until it answers. */
  const reload = () => {
    setLoading(true);
    setError(null);
    void fetchConfig(true);
  };

  const openRoute = (route: StaticRoute | null) => {
    if (!hasWrite) return;
    setEditingRoute(route);
    setModalKey((k) => k + 1);
    setRouteModalOpen(true);
  };

  const openArp = (entry: { entry: ArpEntry; interface: string } | null) => {
    if (!hasWrite) return;
    setEditingArpEntry(entry);
    setModalKey((k) => k + 1);
    setArpModalOpen(true);
  };

  const openMroute = (route: MulticastRoute | null) => {
    if (!hasWrite) return;
    setEditingMroute(route);
    setModalKey((k) => k + 1);
    setMrouteModalOpen(true);
  };

  const openProxy = (entry: NeighborProxyFields | null) => {
    if (!hasWrite) return;
    setEditingNeighborProxy(entry);
    setModalKey((k) => k + 1);
    setProxyModalOpen(true);
  };

  const openTable = () => {
    if (!hasWrite) return;
    setModalKey((k) => k + 1);
    setTableModalOpen(true);
  };

  const openRouteMap = () => {
    if (!hasWrite) return;
    setModalKey((k) => k + 1);
    setRouteMapModalOpen(true);
  };

  // Get current routes based on selected type
  const currentRoutes = selectedType === "ipv4"
    ? (config?.ipv4_routes || [])
    : (config?.ipv6_routes || []);


  const query = searchQuery.trim().toLowerCase();
  const matches = (...values: (string | null | undefined)[]) =>
    !query || values.some((value) => value?.toLowerCase().includes(query));
  const filteredRoutes = currentRoutes.filter((route) =>
    matches(
      route.destination,
      route.description,
      ...route.next_hops.map((nh) => nh.address),
      ...route.interfaces.map((iface) => iface.interface),
      ...route.dhcp_interfaces,
    ),
  );
  const filteredArp = (config?.arp_interfaces ?? [])
    .map((iface) => ({
      ...iface,
      entries: iface.entries.filter((entry) =>
        matches(iface.interface, entry.ip_address, entry.mac_address, entry.description),
      ),
    }))
    .filter((iface) => iface.entries.length > 0);
  const filteredMroutes = (config?.multicast_routes ?? []).filter((route) =>
    matches(route.prefix, ...route.next_hops.map((nh) => nh.address), ...route.interfaces.map((i) => i.interface)),
  );
  const filteredProxyArp = (config?.neighbor_proxy?.arp_entries ?? []).filter((entry) =>
    matches(entry.ip_address, ...entry.interfaces),
  );
  const filteredProxyNd = (config?.neighbor_proxy?.nd_entries ?? []).filter((entry) =>
    matches(entry.ipv6_address, ...entry.interfaces),
  );
  const familyLabel = selectedType === "ipv4" ? t("family.ipv4") : t("family.ipv6");

  const routeFeatures = staticRouteFeatures(capabilities);
  const multicastFeatures = mrouteFeatures(capabilities);
  const arpConfigured = (config?.arp_interfaces ?? []).flatMap((iface) =>
    iface.entries.map((entry) => `${iface.interface}|${entry.ip_address}`),
  );
  const proxyConfigured = [
    ...(config?.neighbor_proxy?.arp_entries ?? []).map((entry) => `arp|${entry.ip_address}`),
    ...(config?.neighbor_proxy?.nd_entries ?? []).map((entry) => `nd|${entry.ipv6_address}`),
  ];
  const entriesOnArpInterface = (name: string) =>
    config?.arp_interfaces.find((iface) => iface.interface === name)?.entries.length ?? 0;

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** The confirm for a page delete; a refused commit keeps it open with the device error. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const onSuccess = reload;
    const shared = { confirmLabel: tc("delete"), destructive: true, onSuccess };
    switch (subject.kind) {
      case "route":
        return { ...staticRouteDeleteAction({ kind: "global" }, subject.route, t, tc), onSuccess };
      case "tableRoute":
        return { ...staticRouteDeleteAction({ kind: "table", tableId: subject.tableId }, subject.route, t, tc), onSuccess };
      case "table":
        return {
          ...shared,
          title: tr("deleteTable.title"),
          description: tr("deleteTable.description", {
            id: String(subject.table.table_id),
            count: subject.table.ipv4_routes.length + subject.table.ipv6_routes.length,
          }),
          failedMessage: tr("deleteTable.failed"),
          run: () => staticRoutesService.deleteRoutingTable(subject.table.table_id),
        };
      case "arp":
        return {
          ...shared,
          title: tr("deleteArp.title"),
          description: tr("deleteArp.description", { address: subject.address, interface: subject.interface }),
          failedMessage: tr("deleteArp.failed"),
          // The last entry on an interface deletes the interface node; the count is the config on screen.
          run: () =>
            staticRoutesService.deleteArpEntry(subject.interface, subject.address, entriesOnArpInterface(subject.interface)),
        };
      case "mroute":
        return {
          ...shared,
          title: tr("deleteMroute.title"),
          description: tr("deleteMroute.description", { prefix: subject.route.prefix }),
          failedMessage: tr("deleteMroute.failed"),
          run: () => staticRoutesService.deleteMroute(subject.route, multicastFeatures),
        };
      case "proxy":
        return {
          ...shared,
          title: subject.proxyKind === "arp" ? tr("deleteNeighborProxy.titleArp") : tr("deleteNeighborProxy.titleNd"),
          description: tr("deleteNeighborProxy.description", { address: subject.address }),
          failedMessage: tr("deleteNeighborProxy.failed"),
          run: () => staticRoutesService.deleteNeighborProxy(subject.proxyKind, subject.address),
        };
    }
  };

  // Calculate stats
  const totalIPv4Routes = config?.ipv4_routes.length || 0;
  const totalIPv6Routes = config?.ipv6_routes.length || 0;
  const totalRoutes = totalIPv4Routes + totalIPv6Routes;
  const totalTables = config?.routing_tables.length || 0;
  const totalArpEntries = config?.arp_interfaces?.reduce((sum, iface) => sum + iface.entries.length, 0) || 0;
  const totalMroutes = config?.multicast_routes?.length || 0;
  const totalNeighborProxies = (config?.neighbor_proxy?.arp_entries?.length || 0) + (config?.neighbor_proxy?.nd_entries?.length || 0);

  if (loading) {
    return <PageLoading />;
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex flex-col items-center gap-4 max-w-md">
          <h2 className="text-xl font-semibold text-foreground">{t("page.errorTitle")}</h2>
          <FormErrorLine message={error} />
          <Button onClick={reload} variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" />
            {tc("retry")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-3xl font-bold text-foreground">{t("page.title")}</h1>
              <p className="text-muted-foreground mt-2">
                {t("page.subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {hasWrite ? (
                <Button onClick={openRouteMap} variant="outline" size="sm">
                  {config?.route_map
                    ? t("routeMap.buttonSet", { name: config.route_map })
                    : t("routeMap.label")}
                </Button>
              ) : (
                config?.route_map && (
                  <Badge variant="outline">{t("routeMap.buttonSet", { name: config.route_map })}</Badge>
                )
              )}
              <Button onClick={reload} variant="outline" size="sm">
                <RefreshCw className="h-4 w-4 mr-2" />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {/* Stats Cards */}
          <div className="grid grid-cols-6 gap-4">
            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("stats.totalRoutes")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalRoutes}
                    </p>
                  </div>
                  <Route className="h-8 w-8 text-blue-500" />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("stats.ipv4Routes")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalIPv4Routes}
                    </p>
                  </div>
                  <Network className="h-8 w-8 text-green-500" />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("stats.ipv6Routes")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalIPv6Routes}
                    </p>
                  </div>
                  <Network className="h-8 w-8 text-purple-500" />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("stats.arpEntries")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalArpEntries}
                    </p>
                  </div>
                  <Cable className="h-8 w-8 text-orange-500" />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("stats.multicast")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalMroutes}
                    </p>
                  </div>
                  <Radio className="h-8 w-8 text-pink-500" />
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{t("tabs.neighborProxy")}</p>
                    <p className="text-2xl font-bold text-foreground mt-1">
                      {totalNeighborProxies}
                    </p>
                  </div>
                  <Users className="h-8 w-8 text-cyan-500" />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Main Content with Tabs */}
        <div className="flex-1 p-6 pt-4">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="mb-4">
              <TabsTrigger value="routes">
                {t("page.title")}
                {totalRoutes > 0 && (
                  <Badge variant="secondary" className="ml-2">{totalRoutes}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="arp">
                {t("tabs.arp")}
                {totalArpEntries > 0 && (
                  <Badge variant="secondary" className="ml-2">{totalArpEntries}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="mroute">
                {t("tabs.mroute")}
                {totalMroutes > 0 && (
                  <Badge variant="secondary" className="ml-2">{totalMroutes}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="neighbor-proxy">
                {t("tabs.neighborProxy")}
                {totalNeighborProxies > 0 && (
                  <Badge variant="secondary" className="ml-2">{totalNeighborProxies}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="tables">
                {t("tabs.tables")}
                {totalTables > 0 && (
                  <Badge variant="secondary" className="ml-2">{totalTables}</Badge>
                )}
              </TabsTrigger>
            </TabsList>

            {/* Static Routes Tab */}
            <TabsContent value="routes">
              {/* Type Selector and Search */}
              <div className="flex items-center gap-4 mb-4">
                <div className="flex items-center gap-2">
                  <Button
                    variant={selectedType === "ipv4" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setSelectedType("ipv4")}
                  >
                    {t("family.ipv4")}
                    {totalIPv4Routes > 0 && (
                      <Badge variant="secondary" className="ml-2">
                        {totalIPv4Routes}
                      </Badge>
                    )}
                  </Button>
                  <Button
                    variant={selectedType === "ipv6" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setSelectedType("ipv6")}
                  >
                    {t("family.ipv6")}
                    {totalIPv6Routes > 0 && (
                      <Badge variant="secondary" className="ml-2">
                        {totalIPv6Routes}
                      </Badge>
                    )}
                  </Button>
                </div>

                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label={t("routes.searchPlaceholder")}
                    placeholder={t("routes.searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>

                {hasWrite && (
                  <Button onClick={() => openRoute(null)} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    {t("routes.createRoute", { type: familyLabel })}
                  </Button>
                )}
              </div>

              {/* Routes Table */}
              <Card>
                <ScrollArea className="h-[calc(100vh-500px)]">
                  {filteredRoutes.length === 0 ? (
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <Route className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("routes.emptyTitle")}
                      </h3>
                      <p className="text-sm text-muted-foreground mb-4 text-center max-w-sm">
                        {query
                          ? t("routes.noMatch")
                          : t("routes.emptyType", { type: familyLabel })}
                      </p>
                      {!query && hasWrite && (
                        <Button onClick={() => openRoute(null)}>
                          <Plus className="h-4 w-4 mr-2" />
                          {t("routes.createRoute", { type: familyLabel })}
                        </Button>
                      )}
                    </CardContent>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{tr("accordion.destination")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tr("shared.nextHops")}</TableHead>
                          <TableHead>{tr("shared.interfaces")}</TableHead>
                          <TableHead>{tr("shared.distance")}</TableHead>
                          <TableHead>{tr("accordion.type")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRoutes.map((route) => {
                          const hasNextHops = route.next_hops.length > 0;
                          const hasInterfaces = route.interfaces.length > 0 || route.dhcp_interfaces.length > 0;
                          const isBlackhole = route.blackhole;

                          return (
                            <TableRow key={route.destination} className="group">
                              <TableCell className="font-medium font-mono text-sm">
                                <div className="flex items-center gap-2">
                                  <Network className="h-4 w-4 text-muted-foreground" />
                                  {route.destination}
                                </div>
                              </TableCell>
                              <TableCell>
                                {route.description || (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {isBlackhole ? (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20">
                                    <Shield className="h-3 w-3 mr-1" />
                                    {tr("shared.blackhole")}
                                  </Badge>
                                ) : route.reject ? (
                                  <Badge variant="outline" className="bg-orange-500/10 text-orange-500 border-orange-500/20">
                                    <Shield className="h-3 w-3 mr-1" />
                                    {tr("shared.reject")}
                                  </Badge>
                                ) : hasNextHops ? (
                                  <div className="flex flex-wrap gap-1">
                                    {route.next_hops.slice(0, 2).map((nh, idx) => (
                                      <Badge
                                        key={idx}
                                        variant="secondary"
                                        className={cn(
                                          "text-xs font-mono",
                                          nh.disable && "bg-orange-500/10 text-orange-500 border-orange-500/20"
                                        )}
                                      >
                                        <ArrowRight className="h-3 w-3 mr-1" />
                                        {nh.address}
                                        {nh.disable && t("routes.disabledSuffix")}
                                      </Badge>
                                    ))}
                                    {route.next_hops.length > 2 && (
                                      <Badge variant="secondary" className="text-xs">
                                        +{route.next_hops.length - 2}
                                      </Badge>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground text-sm">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {hasInterfaces ? (
                                  <div className="flex flex-wrap gap-1">
                                    {route.interfaces.slice(0, 2).map((iface, idx) => (
                                      <Badge
                                        key={idx}
                                        variant="outline"
                                        className={cn(
                                          "text-xs",
                                          iface.disable && "bg-orange-500/10 text-orange-500 border-orange-500/20"
                                        )}
                                      >
                                        {iface.interface}
                                        {iface.disable && t("routes.disabledSuffix")}
                                      </Badge>
                                    ))}
                                    {route.interfaces.length > 2 && (
                                      <Badge variant="outline" className="text-xs">
                                        +{route.interfaces.length - 2}
                                      </Badge>
                                    )}
                                    {route.dhcp_interfaces.map((iface) => (
                                      <Badge key={`dhcp-${iface}`} variant="outline" className="text-xs">
                                        {tr("accordion.dhcpInterface", { name: iface })}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground text-sm">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {isBlackhole && route.blackhole_distance ? (
                                  <Badge variant="outline">{route.blackhole_distance}</Badge>
                                ) : route.reject && route.reject_distance ? (
                                  <Badge variant="outline">{route.reject_distance}</Badge>
                                ) : hasNextHops ? (
                                  route.next_hops[0]?.distance ? (
                                    <Badge variant="outline">{route.next_hops[0].distance}</Badge>
                                  ) : (
                                    <span className="text-muted-foreground">{tc("default")}</span>
                                  )
                                ) : hasInterfaces && route.interfaces[0]?.distance ? (
                                  <Badge variant="outline">{route.interfaces[0].distance}</Badge>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    route.route_type === "ipv4"
                                      ? "bg-green-500/10 text-green-500 border-green-500/20"
                                      : "bg-purple-500/10 text-purple-500 border-purple-500/20"
                                  )}
                                >
                                  {route.route_type === "ipv4" ? t("family.ipv4") : t("family.ipv6")}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                {route.next_hops.some((nh) => nh.disable) || route.interfaces.some((i) => i.disable) ? (
                                  <Badge
                                    variant="outline"
                                    className="bg-orange-500/10 text-orange-500 border-orange-500/20"
                                  >
                                    {t("routes.partial")}
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="bg-green-500/10 text-green-500 border-green-500/20"
                                  >
                                    {t("routes.active")}
                                  </Badge>
                                )}
                              </TableCell>
                              {hasWrite && (
                                <TableCell className="text-right">
                                  <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={tc("edit")}
                                      onClick={() => openRoute(route)}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={tc("delete")}
                                      onClick={() => openConfirm({ kind: "route", route })}
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  </div>
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </ScrollArea>
              </Card>
            </TabsContent>

            {/* Static ARP Tab */}
            <TabsContent value="arp">
              <div className="flex items-center justify-between mb-4">
                <div className="flex-1 relative max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label={t("arp.searchPlaceholder")}
                    placeholder={t("arp.searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>
                {hasWrite && (
                  <Button onClick={() => openArp(null)} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    {t("arp.create")}
                  </Button>
                )}
              </div>

              <Card>
                <ScrollArea className="h-[calc(100vh-500px)]">
                  {filteredArp.length === 0 ? (
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <Cable className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("arp.emptyTitle")}
                      </h3>
                      <p className="text-sm text-muted-foreground mb-4 text-center max-w-sm">
                        {query ? t("arp.noMatch") : t("arp.emptyDescription")}
                      </p>
                      {hasWrite && (
                        <Button onClick={() => openArp(null)}>
                          <Plus className="h-4 w-4 mr-2" />
                          {t("arp.create")}
                        </Button>
                      )}
                    </CardContent>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{tr("shared.interface")}</TableHead>
                          <TableHead>{tr("arpModal.ipAddress")}</TableHead>
                          <TableHead>{tr("arpModal.macAddress")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredArp.flatMap((iface) =>
                          iface.entries.map((entry) => (
                            <TableRow key={`${iface.interface}-${entry.ip_address}`} className="group">
                              <TableCell>
                                <Badge variant="outline">{iface.interface}</Badge>
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {entry.ip_address}
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {entry.mac_address}
                              </TableCell>
                              <TableCell>
                                {entry.description || (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              {hasWrite && (
                                <TableCell className="text-right">
                                  <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={tc("edit")}
                                      onClick={() => openArp({ entry, interface: iface.interface })}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={tc("delete")}
                                      onClick={() => openConfirm({ kind: "arp", interface: iface.interface, address: entry.ip_address })}
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  </div>
                                </TableCell>
                              )}
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  )}
                </ScrollArea>
              </Card>
            </TabsContent>

            {/* Multicast Routes Tab */}
            <TabsContent value="mroute">
              <div className="flex items-center justify-between mb-4">
                <div className="flex-1 relative max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label={t("mroute.searchPlaceholder")}
                    placeholder={t("mroute.searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>
                {hasWrite && (
                  <Button onClick={() => openMroute(null)} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    {tr("mrouteModal.title")}
                  </Button>
                )}
              </div>

              <Card>
                <ScrollArea className="h-[calc(100vh-500px)]">
                  {filteredMroutes.length === 0 ? (
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <Radio className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("mroute.emptyTitle")}
                      </h3>
                      <p className="text-sm text-muted-foreground mb-4 text-center max-w-sm">
                        {query ? t("mroute.noMatch") : t("mroute.emptyDescription")}
                      </p>
                      {hasWrite && (
                        <Button onClick={() => openMroute(null)}>
                          <Plus className="h-4 w-4 mr-2" />
                          {tr("mrouteModal.title")}
                        </Button>
                      )}
                    </CardContent>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{t("mroute.prefix")}</TableHead>
                          <TableHead>{tr("shared.nextHops")}</TableHead>
                          <TableHead>{tr("shared.interfaces")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredMroutes.map((route) => (
                          <TableRow key={route.prefix} className="group">
                            <TableCell className="font-mono text-sm">
                              <div className="flex items-center gap-2">
                                <Radio className="h-4 w-4 text-muted-foreground" />
                                {route.prefix}
                              </div>
                            </TableCell>
                            <TableCell>
                              {route.next_hops.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {route.next_hops.slice(0, 3).map((nh, idx) => (
                                    <Badge
                                      key={idx}
                                      variant="secondary"
                                      className={cn(
                                        "text-xs font-mono",
                                        nh.disable && "bg-orange-500/10 text-orange-500"
                                      )}
                                    >
                                      {nh.address}
                                      {nh.distance && t("mroute.distanceSuffix", { distance: String(nh.distance) })}
                                    </Badge>
                                  ))}
                                  {route.next_hops.length > 3 && (
                                    <Badge variant="secondary" className="text-xs">
                                      +{route.next_hops.length - 3}
                                    </Badge>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {route.interfaces.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {route.interfaces.slice(0, 3).map((iface, idx) => (
                                    <Badge
                                      key={idx}
                                      variant="outline"
                                      className={cn(
                                        "text-xs",
                                        iface.disable && "bg-orange-500/10 text-orange-500"
                                      )}
                                    >
                                      {iface.interface}
                                      {iface.distance && t("mroute.distanceSuffix", { distance: String(iface.distance) })}
                                    </Badge>
                                  ))}
                                  {route.interfaces.length > 3 && (
                                    <Badge variant="outline" className="text-xs">
                                      +{route.interfaces.length - 3}
                                    </Badge>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("edit")}
                                    onClick={() => openMroute(route)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("delete")}
                                    onClick={() => openConfirm({ kind: "mroute", route })}
                                  >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </ScrollArea>
              </Card>
            </TabsContent>

            {/* Neighbor Proxy Tab */}
            <TabsContent value="neighbor-proxy">
              <div className="flex items-center justify-between mb-4">
                <div className="flex-1 relative max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label={t("neighborProxy.searchPlaceholder")}
                    placeholder={t("neighborProxy.searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>
                {hasWrite && (
                  <Button onClick={() => openProxy(null)} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    {t("neighborProxy.create")}
                  </Button>
                )}
              </div>

              <Card>
                <ScrollArea className="h-[calc(100vh-500px)]">
                  {filteredProxyArp.length + filteredProxyNd.length === 0 ? (
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <Users className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("neighborProxy.emptyTitle")}
                      </h3>
                      <p className="text-sm text-muted-foreground mb-4 text-center max-w-sm">
                        {query ? t("neighborProxy.noMatch") : t("neighborProxy.emptyDescription")}
                      </p>
                      {hasWrite && (
                        <Button onClick={() => openProxy(null)}>
                          <Plus className="h-4 w-4 mr-2" />
                          {t("neighborProxy.create")}
                        </Button>
                      )}
                    </CardContent>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{tr("accordion.type")}</TableHead>
                          <TableHead>{tr("arpModal.ipAddress")}</TableHead>
                          <TableHead>{tr("shared.interfaces")}</TableHead>
                          {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {/* ARP Proxy entries */}
                        {filteredProxyArp.map((entry) => (
                          <TableRow key={`arp-${entry.ip_address}`} className="group">
                            <TableCell>
                              <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">
                                {t("neighborProxy.arpType")}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {entry.ip_address}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {entry.interfaces.map((iface, idx) => (
                                  <Badge key={idx} variant="outline">{iface}</Badge>
                                ))}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("edit")}
                                    onClick={() =>
                                      openProxy({ kind: "arp", address: entry.ip_address, interfaces: entry.interfaces })
                                    }
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("delete")}
                                    onClick={() => openConfirm({ kind: "proxy", proxyKind: "arp", address: entry.ip_address })}
                                  >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                        {/* ND Proxy entries */}
                        {filteredProxyNd.map((entry) => (
                          <TableRow key={`nd-${entry.ipv6_address}`} className="group">
                            <TableCell>
                              <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20">
                                {t("neighborProxy.ndType")}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {entry.ipv6_address}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {entry.interfaces.map((iface, idx) => (
                                  <Badge key={idx} variant="outline">{iface}</Badge>
                                ))}
                              </div>
                            </TableCell>
                            {hasWrite && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("edit")}
                                    onClick={() =>
                                      openProxy({ kind: "nd", address: entry.ipv6_address, interfaces: entry.interfaces })
                                    }
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={tc("delete")}
                                    onClick={() => openConfirm({ kind: "proxy", proxyKind: "nd", address: entry.ipv6_address })}
                                  >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </ScrollArea>
              </Card>
            </TabsContent>

            {/* Routing Tables Tab */}
            <TabsContent value="tables">
              <div className="flex items-center justify-end mb-4">
                {hasWrite && (
                  <Button onClick={() => openTable()} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    {tr("routingTableModal.createTitle")}
                  </Button>
                )}
              </div>

              {capabilities && (
                <RoutingTablesAccordion
                  tables={config?.routing_tables || []}
                  features={routeFeatures}
                  ranges={capabilities.ranges}
                  canWrite={hasWrite}
                  onRefresh={reload}
                  onConfirm={openConfirm}
                />
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {hasWrite && capabilities && (
        <>
          <StaticRouteModal
            key={`route-${modalKey}`}
            open={routeModalOpen}
            onOpenChange={setRouteModalOpen}
            onSuccess={reload}
            scope={{ kind: "global" }}
            family={selectedType}
            existing={editingRoute}
            features={routeFeatures}
            ranges={capabilities.ranges}
            configured={currentRoutes.map((route) => route.destination)}
          />

          <ArpEntryModal
            key={`arp-${modalKey}`}
            open={arpModalOpen}
            onOpenChange={setArpModalOpen}
            onSuccess={reload}
            existing={editingArpEntry}
            configured={arpConfigured}
          />

          <CreateMrouteModal
            key={`mroute-${modalKey}`}
            open={mrouteModalOpen}
            onOpenChange={setMrouteModalOpen}
            onSuccess={reload}
            existing={editingMroute}
            features={multicastFeatures}
            ranges={capabilities.ranges}
            configured={(config?.multicast_routes ?? []).map((route) => route.prefix)}
          />

          <CreateNeighborProxyModal
            key={`proxy-${modalKey}`}
            open={proxyModalOpen}
            onOpenChange={setProxyModalOpen}
            onSuccess={reload}
            existing={editingNeighborProxy}
            configured={proxyConfigured}
          />

          <RoutingTableModal
            key={`table-${modalKey}`}
            open={tableModalOpen}
            onOpenChange={setTableModalOpen}
            onSuccess={reload}
            configured={(config?.routing_tables ?? []).map((table) => table.table_id)}
            ranges={capabilities.ranges}
          />

          <StaticRouteMapModal
            key={`route-map-${modalKey}`}
            open={routeMapModalOpen}
            onOpenChange={setRouteMapModalOpen}
            onSuccess={reload}
            current={config?.route_map ?? ""}
          />
        </>
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}

function StaticRoutesPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.STATIC_ROUTES} page={navTitle("Static & Failover")}>
      {({ hasWrite }) => <StaticRoutesScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function StaticRoutesPage() {
  return (
    <Suspense>
      <StaticRoutesPageInner />
    </Suspense>
  );
}
