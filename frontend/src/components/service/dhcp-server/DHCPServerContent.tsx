"use client";

import { Card } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Search, RefreshCw, AlertCircle, Server, Network, Clock, Pencil, Trash2, MapPin, Activity, Wifi, Monitor, Globe, Settings2, Loader2, Power, PowerOff } from "lucide-react";
import { useEffect, useState, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import {
  dhcpServerService,
  type DHCPConfigResponse,
  type DHCPSubnet,
  type DHCPCapabilitiesResponse,
  type DHCPLease,
  type DHCPStaticMapping,
  type DHCPRange,
} from "@/lib/api/dhcp-server";
import { cn } from "@/lib/utils";
import { ClickableSubnet } from "@/components/ui/clickable-items";
import { DHCPServerModal } from "./DHCPServerModal";
import { isIPInSubnet } from "./dhcp-server-form";
import {
  leaseMatchesSubnetFilter,
  effectiveFilter,
  leaseStateFilterOptions,
  leaseStateLabelKey,
  leaseSubnet,
  networkLeases as filterNetworkLeases,
} from "./dhcp-leases";
import { ipv4ToNumber } from "@/lib/validators/ipv4-address";
import { AddLeaseToStaticMappingModal } from "./AddLeaseToStaticMappingModal";
import { RangeModal } from "./RangeModal";
import { StaticMappingModal } from "./StaticMappingModal";
import { DHCPServerSettingsModal } from "./DHCPServerSettingsModal";
import { DHCPFailoverModal } from "./DHCPFailoverModal";
import { DHCPDdnsModal } from "./DHCPDdnsModal";
import { DHCPNetworkOptionsModal } from "./DHCPNetworkOptionsModal";
import { DHCPClientClassModal } from "./DHCPClientClassModal";
import { ChevronRight } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { dhcpServerTabFromSearch } from "@/lib/query-tabs";
import { Loads } from "@/lib/overlapping-reads";
import { confirmSubjectPresent, pageConfirmAction, type ConfirmSubject } from "./dhcp-page-confirm";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

function formatLease(
  seconds: string,
  format: (unit: "days" | "hours" | "minutes", count: number) => string,
): string {
  const secs = parseInt(seconds);
  const hours = Math.floor(secs / 3600);
  const days = Math.floor(hours / 24);
  if (days > 0) return format("days", days);
  if (hours > 0) return format("hours", hours);
  return format("minutes", Math.floor(secs / 60));
}

export function DHCPServerContent() {
  const t = useTranslations("dhcpServer");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.DHCP);
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<DHCPConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<DHCPCapabilitiesResponse | null>(null);
  // The first load shows the page spinner (no config yet); a reload keeps the page and its dialogs mounted.
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selected network state
  const [selectedNetwork, setSelectedNetwork] = useState<string | null>(null);

  // The tab comes from the URL (nav and search set `section`). The user's own pick wins until
  // the URL changes again, so the next search navigation opens its section.
  const url = searchParams.toString();
  const [tabPick, setTabPick] = useState<{ value: string; url: string } | null>(null);
  const activeTab =
    tabPick?.url === url ? tabPick.value : (dhcpServerTabFromSearch((key) => searchParams.get(key)) ?? "subnets");
  const setActiveTab = (value: string) => setTabPick({ value, url });

  // Search states
  const [searchQuery, setSearchQuery] = useState("");
  const [rangeSubnetFilter, setRangeSubnetFilter] = useState<string>("all");
  const [staticSubnetFilter, setStaticSubnetFilter] = useState<string>("all");
  const [leaseStateFilter, setLeaseStateFilter] = useState<string>("all");
  const [leaseSubnetFilter, setLeaseSubnetFilter] = useState<string>("all");

  // Lease states
  const [leases, setLeases] = useState<DHCPLease[]>([]);
  const [leasesLoading, setLeasesLoading] = useState(true);
  const [leasesError, setLeasesError] = useState<string | null>(null);

  // Modal states. modalKey remounts the dialogs on every open, so each one seeds its form from its props.
  const [modalKey, setModalKey] = useState(0);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [failoverModalOpen, setFailoverModalOpen] = useState(false);
  const [ddnsModalOpen, setDdnsModalOpen] = useState(false);
  const [networkOptionsOpen, setNetworkOptionsOpen] = useState(false);
  const [clientClassOpen, setClientClassOpen] = useState(false);
  const [addingSubnetToNetwork, setAddingSubnetToNetwork] = useState<string | null>(null);
  const [editingSubnet, setEditingSubnet] = useState<{
    network: string;
    subnet: DHCPSubnet;
  } | null>(null);

  // Static mapping modal states
  const [editingStaticMapping, setEditingStaticMapping] = useState<{
    network: string;
    subnet: string;
    mapping: DHCPStaticMapping;
  } | null>(null);

  // Lease to static mapping modal state
  const [addingLeaseToStatic, setAddingLeaseToStatic] = useState<DHCPLease | null>(null);

  // Range modal state
  const [addingRange, setAddingRange] = useState(false);
  const [editingRange, setEditingRange] = useState<{
    subnet: string;
    range: DHCPRange;
  } | null>(null);

  // Static mapping modal state
  const [addingStaticMapping, setAddingStaticMapping] = useState(false);

  // The one Cancel / Apply confirm for the page's toggles, deletes and lease release.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);

  /** Opens a dialog as a fresh instance. */
  const openModal = (open: () => void) => {
    setModalKey((key) => key + 1);
    open();
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const requestToggleNetworkDisable = (networkName: string, currentlyDisabled: boolean) =>
    openConfirm({ kind: "networkToggle", network: networkName, disable: !currentlyDisabled });

  const requestToggleGlobalDisable = () =>
    openConfirm({ kind: "globalToggle", disable: !(config?.global_config.disable ?? false) });

  const [leaseLoads] = useState(() => new Loads());
  // The reads set state only after they answer; the reload handlers below mark the reload first.
  const fetchLeases = useCallback(async () => {
    const overtaken = leaseLoads.begin();
    try {
      const leasesData = await dhcpServerService.getLeases();
      if (overtaken()) return;
      setLeases(leasesData.leases);
      setLeasesError(null);
    } catch (err) {
      if (overtaken()) return;
      setLeases([]);
      setLeasesError(caughtMessage(err, t("page.errors.loadLeasesFailed")));
    } finally {
      if (!overtaken()) setLeasesLoading(false);
    }
  }, [t, leaseLoads]);

  const [configLoads] = useState(() => new Loads());
  const fetchConfig = useCallback(async (refresh: boolean = false) => {
    const overtaken = configLoads.begin();
    try {
      const [configData, capsData] = await Promise.all([
        dhcpServerService.getConfig(refresh),
        dhcpServerService.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(configData);
      setCapabilities(capsData);
      setError(null);

      // Keep the selected network while it still exists, else select the first one
      if (configData.shared_networks.length > 0) {
        const names = configData.shared_networks.map((network) => network.name);
        setSelectedNetwork((prev) => (prev !== null && names.includes(prev) ? prev : names[0]));
      }
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("page.errors.loadFailed")));
    } finally {
      if (!overtaken()) setRefreshing(false);
    }
  }, [t, configLoads]);

  useEffect(() => {
    fetchConfig();
    fetchLeases();
  }, [fetchConfig, fetchLeases]);

  const reloadConfig = () => {
    setRefreshing(true);
    fetchConfig(true);
  };
  const reloadLeases = () => {
    setLeasesLoading(true);
    fetchLeases();
  };
  const reloadAll = () => {
    reloadConfig();
    reloadLeases();
  };

  // Get currently selected network data
  const currentNetwork = config?.shared_networks.find(n => n.name === selectedNetwork) || null;

  const mono = (chunks: ReactNode) => <span className="font-mono">{chunks}</span>;

  const pageConfirm = (subject: ConfirmSubject) =>
    pageConfirmAction(subject, {
      config,
      service: dhcpServerService,
      t: (key, values) => t(key, values),
      rich: (key, values) => t.rich(key, { ...values, mono }),
      tc: (key) => tc(key),
      selectedNetwork,
      clearSelection: () => setSelectedNetwork(null),
      reloadConfig,
      reloadLeases,
    });

  // A refresh that drops or changes the subject closes its confirm instead of offering a change the device would refuse.
  const subjectPresent = !!config && !!confirmSubject && confirmSubjectPresent(config, leases, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // Get lease count for a subnet by checking if lease IP falls within subnet CIDR
  const getSubnetLeaseCount = (subnet: string): number => {
    return leases.filter((l) => l.state === "active" && isIPInSubnet(l.ip_address, subnet)).length;
  };

  // Get all static mappings for current network
  const getAllStaticMappings = (): Array<DHCPStaticMapping & { subnet: string }> => {
    if (!currentNetwork) return [];
    const mappings: Array<DHCPStaticMapping & { subnet: string }> = [];
    currentNetwork.subnets.forEach(subnet => {
      subnet.static_mappings.forEach(mapping => {
        mappings.push({ ...mapping, subnet: subnet.subnet });
      });
    });
    return mappings;
  };

  // Get all ranges for current network
  const getAllRanges = (): Array<DHCPRange & { subnet: string }> => {
    if (!currentNetwork) return [];
    const ranges: Array<DHCPRange & { subnet: string }> = [];
    currentNetwork.subnets.forEach(subnet => {
      subnet.ranges.forEach(range => {
        ranges.push({ ...range, subnet: subnet.subnet });
      });
    });
    return ranges;
  };

  // Check if a MAC address has a static mapping in the current network
  const hasStaticMapping = (macAddress: string): boolean => {
    if (!currentNetwork) return false;
    const normalizedMac = macAddress.toLowerCase();
    return currentNetwork.subnets.some(subnet =>
      subnet.static_mappings.some(mapping =>
        mapping.mac_address?.toLowerCase() === normalizedMac
      )
    );
  };

  // Filter subnets based on search
  const filteredSubnets = currentNetwork?.subnets.filter(subnet =>
    subnet.subnet.toLowerCase().includes(searchQuery.toLowerCase()) ||
    subnet.default_router?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    subnet.domain_name?.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  // A filter whose subnet or state is gone (another network, a refresh) reads as "all".
  const networkSubnets = currentNetwork?.subnets.map((subnet) => subnet.subnet) ?? [];
  const rangeSubnet = effectiveFilter(rangeSubnetFilter, networkSubnets);
  const staticSubnet = effectiveFilter(staticSubnetFilter, networkSubnets);
  const leaseSubnetValue = effectiveFilter(leaseSubnetFilter, networkSubnets);

  // Filter ranges based on subnet filter
  const filteredRanges = getAllRanges().filter(range =>
    rangeSubnet === "all" || range.subnet === rangeSubnet
  );

  // Filter static mappings based on search and subnet filter
  const filteredStaticMappings = getAllStaticMappings().filter(mapping => {
    const matchesSubnet = staticSubnet === "all" || mapping.subnet === staticSubnet;
    const matchesSearch = searchQuery === "" ||
      mapping.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mapping.ip_address?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mapping.mac_address?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mapping.duid?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSubnet && matchesSearch;
  });

  // Filter leases for current network. A lease's pool is the shared-network
  // name (never a subnet CIDR); a lease also belongs here when its IP falls in
  // one of the network's subnets.
  const networkLeases = filterNetworkLeases(leases, currentNetwork);
  const leaseStateOptions = leaseStateFilterOptions(networkLeases);
  const leaseState = effectiveFilter(leaseStateFilter, leaseStateOptions);
  const leaseStateLabel = (state: string): string => {
    const key = leaseStateLabelKey(state);
    return key ? t(key) : state;
  };

  const filteredLeases = networkLeases.filter(lease => {
    const matchesState = leaseState === "all" || lease.state === leaseState;
    const matchesSubnet = leaseMatchesSubnetFilter(lease, leaseSubnetValue);
    const matchesSearch = searchQuery === "" ||
      lease.ip_address.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lease.mac_address.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lease.hostname?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesState && matchesSubnet && matchesSearch;
  });

  const totalSubnets = config?.total_subnets || 0;
  const totalStatic = config?.total_static_mappings || 0;
  const totalNetworks = config?.shared_networks.length || 0;
  const clientClassNames = (config?.client_classes ?? []).map((item) => item.name);
  const totalActiveLeases = leases.filter((l) => l.state === "active").length;

  if (!config && !error) {
    return <PageLoading />;
  }

  if (!config || !capabilities) {
    return <PageLoadFailed message={error} onRetry={reloadConfig} busy={refreshing} />;
  }

  return (
      <SplitPage className="overflow-y-hidden">
        {/* Sidebar */}
        <SplitPageSide className="w-72 bg-card/50">
          {/* Sidebar Header */}
          <div className="p-4 border-b border-border">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold text-foreground">{t("page.sidebarTitle")}</h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={reloadAll}
                disabled={refreshing}
                aria-label={tc("refresh")}
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              </Button>
            </div>
            {hasWrite && (
              <Button
                className="w-full"
                size="sm"
                onClick={() => openModal(() => setCreateModalOpen(true))}
                disabled={refreshing}
              >
                <Plus className="h-4 w-4 mr-2" />
                {t("page.newServer")}
              </Button>
            )}
            {hasWrite && (
              <Button
                className="w-full mt-2"
                size="sm"
                variant="outline"
                onClick={() => openModal(() => setSettingsModalOpen(true))}
                disabled={refreshing}
              >
                <Settings2 className="h-4 w-4 mr-2" />
                {t("page.serverSettings")}
              </Button>
            )}
            {hasWrite && (
              <Button
                className="w-full mt-2"
                size="sm"
                variant="outline"
                onClick={() => openModal(() => setFailoverModalOpen(true))}
                disabled={refreshing}
              >
                {t("page.highAvailability")}
              </Button>
            )}
            {hasWrite && (capabilities.fields.dynamic_dns_update_leaf?.supported ||
              capabilities.fields.dynamic_dns_update_kea?.supported) && (
              <Button
                className="w-full mt-2"
                size="sm"
                variant="outline"
                onClick={() => openModal(() => setDdnsModalOpen(true))}
                disabled={refreshing}
              >
                {t("page.dynamicDns")}
              </Button>
            )}
            {hasWrite && capabilities.fields.client_class?.supported && (
              <Button
                className="w-full mt-2"
                size="sm"
                variant="outline"
                onClick={() => openModal(() => setClientClassOpen(true))}
                disabled={refreshing}
              >
                {t("clientClass.title")}
              </Button>
            )}
            {hasWrite && (
              <Button
                className={cn(
                  "w-full mt-2",
                  config?.global_config.disable
                    ? "border-green-500/50 text-green-600 hover:bg-green-500/10"
                    : "border-muted text-muted-foreground hover:bg-muted"
                )}
                size="sm"
                variant="outline"
                onClick={requestToggleGlobalDisable}
                disabled={refreshing}
              >
                {config?.global_config.disable
                  ? <><Power className="h-4 w-4 mr-2" />{t("page.enableDhcp")}</>
                  : <><PowerOff className="h-4 w-4 mr-2" />{t("page.disableDhcp")}</>
                }
              </Button>
            )}
          </div>

          {/* Network List */}
          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2">
              {config?.shared_networks.length === 0 ? (
                <div className="px-3 py-8 text-center">
                  <Server className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">{t("page.noServersShort")}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("page.noServersHint")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {config?.shared_networks.map((network) => {
                    const isSelected = selectedNetwork === network.name;
                    const isDisabled = network.disable ?? false;

                    return (
                      <div
                        key={network.name}
                        className={cn(
                          "group w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all",
                          isSelected
                            ? "bg-accent text-accent-foreground shadow-sm"
                            : "hover:bg-accent/50 text-foreground",
                          isDisabled && "opacity-60"
                        )}
                      >
                        <button
                          type="button"
                          className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setSelectedNetwork(network.name)}
                          aria-current={isSelected ? "true" : undefined}
                        >
                          <div className="p-1.5 rounded-md bg-blue-500/10 flex-shrink-0">
                            <Server className={cn("h-4 w-4", isDisabled ? "text-muted-foreground" : "text-blue-500")} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className={cn("font-medium truncate", isDisabled && "text-muted-foreground")}>{network.name}</div>
                          </div>
                        </button>
                        {hasWrite && (
                          <>
                          <button
                            type="button"
                            className="p-1 rounded hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => requestToggleNetworkDisable(network.name, isDisabled)}
                            disabled={refreshing}
                            title={isDisabled ? t("page.enableNetwork") : t("page.disableNetwork")}
                            aria-label={
                              isDisabled
                                ? t("page.rowActions.enableNetwork", { name: network.name })
                                : t("page.rowActions.disableNetwork", { name: network.name })
                            }
                          >
                            {isDisabled
                                ? <Power className="h-4 w-4 text-green-500" />
                                : <PowerOff className="h-4 w-4 text-muted-foreground" />
                            }
                          </button>
                          <button
                            type="button"
                            className="p-1 rounded hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => openConfirm({ kind: "deleteNetwork", network: network.name })}
                            disabled={refreshing}
                            title={t("page.deleteNetwork")}
                            aria-label={t("page.rowActions.deleteNetwork", { name: network.name })}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </ScrollArea>

          {/* Sidebar Stats */}
          <div className="p-4 border-t border-border bg-card/30">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-blue-500" />
                <span className="text-muted-foreground">{t("page.stats.networks")}</span>
                <span className="font-medium">{totalNetworks}</span>
              </div>
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-green-500" />
                <span className="text-muted-foreground">{t("page.stats.subnets")}</span>
                <span className="font-medium">{totalSubnets}</span>
              </div>
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-500" />
                <span className="text-muted-foreground">{t("page.stats.leases")}</span>
                <span className="font-medium">{leasesError ? "—" : totalActiveLeases}</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-purple-500" />
                <span className="text-muted-foreground">{t("page.stats.static")}</span>
                <span className="font-medium">{totalStatic}</span>
              </div>
            </div>
          </div>
        </SplitPageSide>

        {/* Main Content */}
        <SplitPageContent className="flex flex-col overflow-hidden">
          {/* A failed reload keeps the loaded page and says so here. */}
          {error && (
            <div className="px-6 pt-4">
              <FormErrorLine message={error} />
            </div>
          )}
          {currentNetwork ? (
            <>
              {/* Global disable warning banner */}
              {config?.global_config.disable && (
                <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-3 flex items-center gap-2 text-amber-600 dark:text-amber-400">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm font-medium">{t("page.globallyDisabled")}</span>
                </div>
              )}

              {/* Network Header */}
              <div className="border-b border-border bg-card/50 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground mb-1">
                      <span>DHCP</span>
                      <ChevronRight className="h-4 w-4" />
                      <span className="min-w-0 text-foreground font-medium">{currentNetwork.name}</span>
                      {currentNetwork.authoritative && (
                        <Badge variant="outline" className="ml-2 bg-blue-500/5 border-blue-500/20 text-blue-500">
                          {t("page.authoritative")}
                        </Badge>
                      )}
                      {currentNetwork.disable && (
                        <Badge variant="outline" className="ml-2 bg-red-500/10 text-red-500 border-red-500/20">
                          {tc("disabled")}
                        </Badge>
                      )}
                    </div>
                    <h2 className="text-2xl font-bold text-foreground">{currentNetwork.name}</h2>
                    {currentNetwork.domain_name && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-sm text-muted-foreground">
                        <Globe className="h-3.5 w-3.5" />
                        {currentNetwork.domain_name}
                      </div>
                    )}
                    {currentNetwork.description && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-sm text-muted-foreground">
                        {currentNetwork.description}
                      </div>
                    )}
                  </div>
                  {hasWrite && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openModal(() => setNetworkOptionsOpen(true))}
                      disabled={refreshing}
                    >
                      {t("networkOptions.open")}
                    </Button>
                  )}
                </div>
              </div>

              {/* Tabs */}
              <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col overflow-hidden">
                <div className="border-b border-border px-6">
                  <TabsList className="bg-transparent min-h-12 items-stretch [&>button]:h-auto">
                    <TabsTrigger value="subnets" className="data-[state=active]:bg-accent">
                      <Network className="h-4 w-4 mr-2" />
                      {t("page.tabs.subnets")}
                      <Badge variant="secondary" className="ml-2">
                        {currentNetwork.subnets.length}
                      </Badge>
                    </TabsTrigger>
                    <TabsTrigger value="ranges" className="data-[state=active]:bg-accent">
                      <Settings2 className="h-4 w-4 mr-2" />
                      {t("page.tabs.ranges")}
                      <Badge variant="secondary" className="ml-2">
                        {getAllRanges().length}
                      </Badge>
                    </TabsTrigger>
                    <TabsTrigger value="static" className="data-[state=active]:bg-accent">
                      <MapPin className="h-4 w-4 mr-2" />
                      {t("page.tabs.static")}
                      <Badge variant="secondary" className="ml-2">
                        {getAllStaticMappings().length}
                      </Badge>
                    </TabsTrigger>
                    <TabsTrigger value="leases" className="data-[state=active]:bg-accent">
                      <Activity className="h-4 w-4 mr-2" />
                      {t("page.tabs.leases")}
                      {networkLeases.filter(l => l.state === "active").length > 0 && (
                        <Badge variant="secondary" className="ml-2 bg-emerald-500/10 text-emerald-500">
                          {networkLeases.filter(l => l.state === "active").length}
                        </Badge>
                      )}
                    </TabsTrigger>
                  </TabsList>
                </div>

                {/* Subnets Tab */}
                <TabsContent value="subnets" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    {/* Search and Add Button */}
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      <div className="relative flex-1 basis-48 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder={t("page.searchSubnets")}
                          aria-label={t("page.searchSubnets")}
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="pl-10"
                        />
                      </div>
                      {hasWrite && (
                        <Button
                          size="sm"
                          onClick={() => openModal(() => setAddingSubnetToNetwork(currentNetwork.name))}
                          disabled={refreshing}
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("page.addSubnet")}
                        </Button>
                      )}
                      <div className="text-sm text-muted-foreground ml-auto">
                        {t("page.subnetCount", { count: filteredSubnets.length })}
                      </div>
                    </div>

                    {/* Subnets Table */}
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {filteredSubnets.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12">
                            <Network className="h-12 w-12 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold text-foreground mb-2">
                              {t("page.noSubnets")}
                            </h3>
                            <p className="text-sm text-muted-foreground mb-4">
                              {searchQuery ? t("page.noSubnetsMatch") : t("page.noSubnetsHint")}
                            </p>
                            {!searchQuery && hasWrite && (
                              <Button disabled={refreshing} onClick={() => openModal(() => setAddingSubnetToNetwork(currentNetwork.name))}>
                                <Plus className="h-4 w-4 mr-2" />
                                {t("page.addSubnet")}
                              </Button>
                            )}
                          </div>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{t("subnet")}</TableHead>
                                <TableHead>{t("page.columns.gateway")}</TableHead>
                                <TableHead>{t("page.columns.dnsServers")}</TableHead>
                                <TableHead>{t("page.columns.leaseTime")}</TableHead>
                                <TableHead>{t("page.tabs.ranges")}</TableHead>
                                <TableHead>{t("page.active")}</TableHead>
                                <TableHead>{t("page.columns.static")}</TableHead>
                                <TableHead>{tc("status")}</TableHead>
                                <TableHead className="text-right">{tc("actions")}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {filteredSubnets.map((subnet) => {
                                const activeCount = getSubnetLeaseCount(subnet.subnet);

                                return (
                                  <TableRow key={subnet.subnet} className="group">
                                    <TableCell className="font-medium">
                                      <div className="flex items-center gap-2">
                                        <Network className="h-4 w-4 text-muted-foreground" />
                                        <ClickableSubnet
                                          subnet={subnet.subnet}
                                          networkName={currentNetwork.name}
                                          data={{ network: currentNetwork, subnet }}
                                          variant="link"
                                          size="sm"
                                          showIcon={false}
                                        >
                                          {subnet.subnet}
                                        </ClickableSubnet>
                                        {capabilities.fields.subnet_id.supported && subnet.subnet_id && (
                                          <Badge variant="outline" className="text-xs ml-1">
                                            {t("page.subnetIdBadge", { id: subnet.subnet_id })}
                                          </Badge>
                                        )}
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      {subnet.default_router || (
                                        <span className="text-muted-foreground">—</span>
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      {subnet.name_servers.length > 0 ? (
                                        <div className="flex flex-wrap gap-1">
                                          {subnet.name_servers.slice(0, 2).map((ns) => (
                                            <Badge key={ns} variant="secondary" className="text-xs">
                                              {ns}
                                            </Badge>
                                          ))}
                                          {subnet.name_servers.length > 2 && (
                                            <Badge variant="secondary" className="text-xs">
                                              +{subnet.name_servers.length - 2}
                                            </Badge>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-muted-foreground">—</span>
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      {subnet.lease ? formatLease(subnet.lease, (unit, count) => t(`page.leaseDuration.${unit}`, { count })) : (
                                        <span className="text-muted-foreground">—</span>
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      <Badge variant="outline">{subnet.ranges.length}</Badge>
                                    </TableCell>
                                    <TableCell>
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          activeCount > 0 && "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
                                        )}
                                      >
                                        {leasesError ? "—" : activeCount}
                                      </Badge>
                                    </TableCell>
                                    <TableCell>
                                      <Badge variant="outline">
                                        {subnet.static_mappings.length}
                                      </Badge>
                                    </TableCell>
                                    <TableCell>
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          subnet.disable
                                            ? "bg-red-500/10 text-red-500 border-red-500/20"
                                            : "bg-green-500/10 text-green-500 border-green-500/20"
                                        )}
                                      >
                                        {subnet.disable ? tc("disabled") : t("page.active")}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <div className="flex items-center justify-end gap-1">
                                        {hasWrite && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8"
                                            onClick={() =>
                                              openModal(() =>
                                                setEditingSubnet({
                                                  network: currentNetwork.name,
                                                  subnet,
                                                }),
                                              )
                                            }
                                            disabled={refreshing}
                                            aria-label={t("page.rowActions.editSubnet", { subnet: subnet.subnet })}
                                          >
                                            <Pencil className="h-4 w-4" />
                                          </Button>
                                        )}
                                        {hasWrite && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8 hover:bg-destructive/10"
                                            onClick={() =>
                                              openConfirm({
                                                kind: "deleteSubnet",
                                                network: currentNetwork.name,
                                                subnet: subnet.subnet,
                                              })
                                            }
                                            disabled={refreshing}
                                            aria-label={t("page.rowActions.deleteSubnet", { subnet: subnet.subnet })}
                                          >
                                            <Trash2 className="h-4 w-4 text-destructive" />
                                          </Button>
                                        )}
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </TabsContent>

                {/* Ranges Tab */}
                <TabsContent value="ranges" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    {/* Filters and Add Button */}
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t("subnetLabel")}</span>
                        <Select value={rangeSubnet} onValueChange={setRangeSubnetFilter}>
                          <SelectTrigger aria-label={t("subnet")} className="w-[200px]">
                            <SelectValue placeholder={t("page.allSubnets")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">{t("page.allSubnets")}</SelectItem>
                            {currentNetwork.subnets.map((subnet) => (
                              <SelectItem key={subnet.subnet} value={subnet.subnet}>
                                {subnet.subnet}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {hasWrite && (
                        <Button
                          size="sm"
                          onClick={() => openModal(() => setAddingRange(true))}
                          disabled={refreshing}
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("subnetForm.addRange")}
                        </Button>
                      )}
                      <div className="text-sm text-muted-foreground ml-auto">
                        {t("page.rangeCount", { count: filteredRanges.length })}
                      </div>
                    </div>

                    {/* Ranges Table */}
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {filteredRanges.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12">
                            <Settings2 className="h-12 w-12 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold text-foreground mb-2">
                              {t("page.noRanges")}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              {t("page.noRangesHint")}
                            </p>
                          </div>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{t("subnet")}</TableHead>
                                <TableHead>{t("range.rangeId")}</TableHead>
                                <TableHead>{t("subnetForm.startIp")}</TableHead>
                                <TableHead>{t("subnetForm.stopIp")}</TableHead>
                                <TableHead>{t("page.columns.poolSize")}</TableHead>
                                <TableHead className="text-right">{tc("actions")}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {filteredRanges.map((range, idx) => {
                                // Calculate pool size
                                const poolSize = range.start && range.stop
                                  ? ipv4ToNumber(range.stop) - ipv4ToNumber(range.start) + 1
                                  : null;

                                return (
                                  <TableRow key={`${range.subnet}-${range.range_id}-${idx}`} className="group">
                                    <TableCell>
                                      <Badge variant="outline">{range.subnet}</Badge>
                                    </TableCell>
                                    <TableCell className="font-mono">{range.range_id}</TableCell>
                                    <TableCell className="font-mono">{range.start || "—"}</TableCell>
                                    <TableCell className="font-mono">{range.stop || "—"}</TableCell>
                                    <TableCell>
                                      {poolSize === null ? (
                                        <span className="text-muted-foreground">—</span>
                                      ) : (
                                        <Badge variant="secondary">{t("page.poolSizeIps", { count: poolSize })}</Badge>
                                      )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <div className="flex items-center justify-end gap-1">
                                        {hasWrite && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8"
                                            onClick={() => {
                                              const { subnet: rangeSubnet, ...stored } = range;
                                              openModal(() => setEditingRange({ subnet: rangeSubnet, range: stored }));
                                            }}
                                            disabled={refreshing}
                                            aria-label={t("page.rowActions.editRange", { id: range.range_id, subnet: range.subnet })}
                                          >
                                            <Pencil className="h-4 w-4" />
                                          </Button>
                                        )}
                                        {hasWrite && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8 hover:bg-destructive/10"
                                            onClick={() =>
                                              openConfirm({
                                                kind: "deleteRange",
                                                network: currentNetwork.name,
                                                subnet: range.subnet,
                                                rangeId: range.range_id,
                                                start: range.start ?? "",
                                                stop: range.stop ?? "",
                                              })
                                            }
                                            disabled={refreshing}
                                            aria-label={t("page.rowActions.deleteRange", { id: range.range_id, subnet: range.subnet })}
                                          >
                                            <Trash2 className="h-4 w-4 text-destructive" />
                                          </Button>
                                        )}
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>

                    {/* Excluded Addresses Section */}
                    {currentNetwork.subnets.some(s => s.excludes.length > 0) && (
                      <div className="mt-4">
                        <h4 className="text-sm font-medium text-foreground mb-2">{t("subnetForm.excludedAddresses")}</h4>
                        <div className="flex flex-wrap gap-2">
                          {currentNetwork.subnets.flatMap(subnet =>
                            subnet.excludes.map(ip => (
                              <Badge key={`${subnet.subnet}-${ip}`} variant="outline" className="font-mono">
                                {ip}
                                <span className="text-muted-foreground ml-1 text-xs">({subnet.subnet})</span>
                              </Badge>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* Static Mappings Tab */}
                <TabsContent value="static" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    {/* Search and Filters */}
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      <div className="relative flex-1 basis-48 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder={t("page.searchMappings")}
                          aria-label={t("page.searchMappings")}
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="pl-10"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t("subnetLabel")}</span>
                        <Select value={staticSubnet} onValueChange={setStaticSubnetFilter}>
                          <SelectTrigger aria-label={t("subnet")} className="w-[200px]">
                            <SelectValue placeholder={t("page.allSubnets")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">{t("page.allSubnets")}</SelectItem>
                            {currentNetwork.subnets.map((subnet) => (
                              <SelectItem key={subnet.subnet} value={subnet.subnet}>
                                {subnet.subnet}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {hasWrite && (
                        <Button
                          size="sm"
                          onClick={() => openModal(() => setAddingStaticMapping(true))}
                          disabled={refreshing}
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("mapping.addTitle")}
                        </Button>
                      )}
                      <div className="text-sm text-muted-foreground ml-auto">
                        {t("page.mappingCount", { count: filteredStaticMappings.length })}
                      </div>
                    </div>

                    {/* Static Mappings Table */}
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {filteredStaticMappings.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12">
                            <MapPin className="h-12 w-12 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold text-foreground mb-2">
                              {t("page.noMappings")}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              {searchQuery ? t("page.noMappingsMatch") : t("page.noMappingsHint")}
                            </p>
                          </div>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{tc("name")}</TableHead>
                                <TableHead>{t("mapping.macAddress")}</TableHead>
                                <TableHead>{t("mapping.ipAddress")}</TableHead>
                                <TableHead>{t("subnet")}</TableHead>
                                <TableHead>{tc("status")}</TableHead>
                                <TableHead className="text-right">{tc("actions")}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {filteredStaticMappings.map((mapping) => (
                                <TableRow key={`${mapping.subnet}-${mapping.name}`} className="group">
                                  <TableCell className="font-medium">
                                    <div className="flex items-center gap-2">
                                      <Monitor className="h-4 w-4 text-muted-foreground" />
                                      {mapping.name}
                                    </div>
                                  </TableCell>
                                  <TableCell className="font-mono text-sm">
                                    {mapping.mac_address || mapping.duid || <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell className="font-mono">
                                    {mapping.ip_address || <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell>
                                    <Badge variant="outline">{mapping.subnet}</Badge>
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        mapping.disable
                                          ? "bg-red-500/10 text-red-500 border-red-500/20"
                                          : "bg-green-500/10 text-green-500 border-green-500/20"
                                      )}
                                    >
                                      {mapping.disable ? tc("disabled") : tc("enabled")}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="flex items-center justify-end gap-1">
                                      {hasWrite && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8"
                                          onClick={() => {
                                            const { subnet: mappingSubnet, ...stored } = mapping;
                                            openModal(() =>
                                              setEditingStaticMapping({
                                                network: currentNetwork.name,
                                                subnet: mappingSubnet,
                                                mapping: stored,
                                              }),
                                            );
                                          }}
                                          disabled={refreshing}
                                          aria-label={t("page.rowActions.editMapping", { name: mapping.name })}
                                        >
                                          <Pencil className="h-4 w-4" />
                                        </Button>
                                      )}
                                      {hasWrite && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 hover:bg-destructive/10"
                                          onClick={() =>
                                            openConfirm({
                                              kind: "deleteMapping",
                                              network: currentNetwork.name,
                                              subnet: mapping.subnet,
                                              mapping: mapping.name,
                                            })
                                          }
                                          disabled={refreshing}
                                          aria-label={t("page.rowActions.deleteMapping", { name: mapping.name })}
                                        >
                                          <Trash2 className="h-4 w-4 text-destructive" />
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </TabsContent>

                {/* Leases Tab */}
                <TabsContent value="leases" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    {/* Search and Filters */}
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      <div className="relative flex-1 basis-48 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          placeholder={t("page.searchLeases")}
                          aria-label={t("page.searchLeases")}
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="pl-10"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t("page.stateLabel")}</span>
                        <Select value={leaseState} onValueChange={setLeaseStateFilter}>
                          <SelectTrigger aria-label={t("page.columns.state")} className="w-[160px]">
                            <SelectValue placeholder={t("page.all")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">{t("page.all")}</SelectItem>
                            {leaseStateOptions.map((state) => (
                              <SelectItem key={state} value={state}>
                                {leaseStateLabel(state)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t("subnetLabel")}</span>
                        <Select value={leaseSubnetValue} onValueChange={setLeaseSubnetFilter}>
                          <SelectTrigger aria-label={t("subnet")} className="w-[200px]">
                            <SelectValue placeholder={t("page.allSubnets")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">{t("page.allSubnets")}</SelectItem>
                            {currentNetwork.subnets.map((subnet) => (
                              <SelectItem key={subnet.subnet} value={subnet.subnet}>
                                {subnet.subnet}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={reloadLeases}
                        disabled={leasesLoading}
                      >
                        <RefreshCw className={cn("h-4 w-4 mr-2", leasesLoading && "animate-spin")} />
                        {tc("refresh")}
                      </Button>
                      <div className="text-sm text-muted-foreground ml-auto">
                        {!leasesError && t("page.leaseCount", { count: filteredLeases.length })}
                      </div>
                    </div>

                    {/* Leases Table */}
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {leasesLoading ? (
                          <div className="flex items-center justify-center py-12">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <Loader2 className="h-4 w-4 animate-spin" />
                              {t("page.loadingLeases")}
                            </div>
                          </div>
                        ) : leasesError ? (
                          <div className="m-4">
                            <FormErrorLine message={leasesError} />
                          </div>
                        ) : filteredLeases.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12">
                            <Wifi className="h-12 w-12 text-muted-foreground mb-4" />
                            <h3 className="text-lg font-semibold text-foreground mb-2">
                              {t("page.noLeases")}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              {searchQuery ? t("page.noLeasesMatch") : t("page.noLeasesHint")}
                            </p>
                          </div>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{t("mapping.ipAddress")}</TableHead>
                                <TableHead>{t("mapping.macAddress")}</TableHead>
                                <TableHead>{t("page.columns.hostname")}</TableHead>
                                <TableHead>{t("subnet")}</TableHead>
                                <TableHead>{t("page.columns.state")}</TableHead>
                                <TableHead>{t("page.columns.expires")}</TableHead>
                                <TableHead className="w-[100px]">{tc("actions")}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {filteredLeases.map((lease) => (
                                <TableRow key={`${lease.ip_address}-${lease.mac_address}`}>
                                  <TableCell className="font-mono">{lease.ip_address}</TableCell>
                                  <TableCell className="font-mono text-sm">{lease.mac_address}</TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-2">
                                      <Monitor className="h-4 w-4 text-muted-foreground" />
                                      {lease.hostname || <span className="text-muted-foreground">{t("page.unknown")}</span>}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    {(() => {
                                      const subnet = leaseSubnet(lease, currentNetwork);
                                      return subnet ? <Badge variant="outline">{subnet}</Badge> : <span className="text-muted-foreground">—</span>;
                                    })()}
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        lease.state === "active" && "bg-green-500/10 text-green-500 border-green-500/20",
                                        lease.state === "expired" && "bg-red-500/10 text-red-500 border-red-500/20"
                                      )}
                                    >
                                      {leaseStateLabel(lease.state)}
                                    </Badge>
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-2">
                                      <Clock className="h-4 w-4 text-muted-foreground" />
                                      {lease.remaining}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-1">
                                      {hasStaticMapping(lease.mac_address) ? (
                                        <Badge
                                          variant="outline"
                                          className="bg-green-500/10 text-green-500 border-green-500/20"
                                        >
                                          {t("page.staticAssigned")}
                                        </Badge>
                                      ) : hasWrite ? (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => openModal(() => setAddingLeaseToStatic(lease))}
                                          disabled={refreshing}
                                          title={t("page.addToStaticMapping")}
                                        >
                                          <Plus className="h-4 w-4 mr-1" />
                                          {t("page.addStatic")}
                                        </Button>
                                      ) : null}
                                      {hasWrite && (lease.state === "active" || capabilities.fields.clear_inactive_lease?.supported) && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8"
                                          onClick={() =>
                                            openConfirm({ kind: "releaseLease", ip: lease.ip_address, hostname: lease.hostname })
                                          }
                                          disabled={refreshing}
                                          title={t("page.releaseLease")}
                                          aria-label={t("page.rowActions.releaseLease", { ip: lease.ip_address })}
                                        >
                                          <Trash2 className="h-4 w-4 text-destructive" />
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          ) : (
            /* No Network Selected State */
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center space-y-4">
                <Server className="h-16 w-16 text-muted-foreground mx-auto" />
                <h2 className="text-xl font-semibold text-foreground">{t("page.noServers")}</h2>
                <p className="text-muted-foreground max-w-md">
                  {t("page.noServersDescription")}
                </p>
                {hasWrite && (
                  <Button disabled={refreshing} onClick={() => openModal(() => setCreateModalOpen(true))}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("create.submit")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </SplitPageContent>

        {hasWrite && (
          <>
            <DHCPServerModal
              key={`server-${modalKey}`}
              open={createModalOpen || !!addingSubnetToNetwork || !!editingSubnet}
              onOpenChange={(open) => {
                if (!open) {
                  setCreateModalOpen(false);
                  setAddingSubnetToNetwork(null);
                  setEditingSubnet(null);
                }
              }}
              onSuccess={reloadAll}
              capabilities={capabilities}
              existingNetwork={addingSubnetToNetwork || undefined}
              existing={editingSubnet}
              clientClasses={clientClassNames}
            />

            <DHCPServerSettingsModal
              key={`settings-${modalKey}`}
              open={settingsModalOpen}
              onOpenChange={setSettingsModalOpen}
              onSuccess={reloadConfig}
              globalConfig={config.global_config}
              capabilities={capabilities}
            />

            <DHCPFailoverModal
              key={`failover-${modalKey}`}
              open={failoverModalOpen}
              onOpenChange={setFailoverModalOpen}
              onSuccess={reloadConfig}
              failover={config.failover}
              capabilities={capabilities}
            />

            <DHCPDdnsModal
              key={`ddns-${modalKey}`}
              open={ddnsModalOpen}
              onOpenChange={setDdnsModalOpen}
              onSuccess={reloadConfig}
              ddns={config.ddns ?? { present: false, tsig_keys: [], forward_domains: [], reverse_domains: [] }}
              capabilities={capabilities}
            />

            {currentNetwork && (
              <DHCPNetworkOptionsModal
                key={`network-${modalKey}`}
                open={networkOptionsOpen}
                onOpenChange={setNetworkOptionsOpen}
                onSuccess={reloadConfig}
                network={currentNetwork}
                capabilities={capabilities}
              />
            )}

            {capabilities.fields.client_class?.supported && (
              <DHCPClientClassModal
                key={`class-${modalKey}`}
                open={clientClassOpen}
                onOpenChange={setClientClassOpen}
                onSuccess={reloadConfig}
                classes={config.client_classes ?? []}
              />
            )}

            {/* Static Mapping Modals */}
            {currentNetwork && (
              <StaticMappingModal
                key={`mapping-${modalKey}`}
                open={addingStaticMapping || !!editingStaticMapping}
                onOpenChange={(open) => {
                  if (!open) {
                    setAddingStaticMapping(false);
                    setEditingStaticMapping(null);
                  }
                }}
                network={currentNetwork}
                existing={editingStaticMapping}
                capabilities={capabilities}
                onSuccess={() => {
                  reloadAll();
                  if (!editingStaticMapping) {
                    setActiveTab("static");
                  }
                }}
              />
            )}

            {/* Lease to Static Mapping Modal */}
            {addingLeaseToStatic && currentNetwork && (
              <AddLeaseToStaticMappingModal
                key={`lease-${modalKey}`}
                open={!!addingLeaseToStatic}
                onOpenChange={(open) => !open && setAddingLeaseToStatic(null)}
                lease={addingLeaseToStatic}
                network={currentNetwork}
                capabilities={capabilities}
                onSuccess={() => {
                  reloadAll();
                  // Switch to Static Mappings tab to show the new mapping
                  setActiveTab("static");
                }}
              />
            )}

            {currentNetwork && (
              <RangeModal
                key={`range-${modalKey}`}
                open={addingRange || !!editingRange}
                onOpenChange={(open) => {
                  if (!open) {
                    setAddingRange(false);
                    setEditingRange(null);
                  }
                }}
                network={currentNetwork}
                capabilities={capabilities}
                existing={editingRange}
                clientClasses={clientClassNames}
                onSuccess={reloadConfig}
              />
            )}

            <PageConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              action={confirmSubject && pageConfirm(confirmSubject)}
            />
          </>
        )}
      </SplitPage>
  );
}
