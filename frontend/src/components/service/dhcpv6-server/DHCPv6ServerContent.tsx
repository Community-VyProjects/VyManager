"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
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
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  Plus,
  RefreshCw,
  AlertCircle,
  Server,
  Network,
  Pencil,
  Trash2,
  MapPin,
  Settings2,
  Link2,
  Power,
  PowerOff,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  dhcpv6ServerService,
  type DHCPv6AddressRange,
  type DHCPv6PrefixDelegation,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
  type DHCPv6StaticMapping,
  type DHCPv6Subnet,
} from "@/lib/api/dhcpv6-server";
import {
  deleteNetworkProblem,
  deleteSubnetProblem,
  serverDisableProblem,
  type DHCPv6Problem,
} from "@/lib/api/dhcpv6-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { FeatureGroup } from "@/lib/api/user-management";
import { usePermissions } from "@/hooks/usePermissions";
import { useProblemText } from "./DHCPv6ServerFields";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { DHCPv6ServerGlobalModal } from "./DHCPv6ServerGlobalModal";
import { DHCPv6ServerNetworkModal } from "./DHCPv6ServerNetworkModal";
import { DHCPv6ServerSubnetModal } from "./DHCPv6ServerSubnetModal";
import { DHCPv6ServerAddressRangeModal } from "./DHCPv6ServerAddressRangeModal";
import { DHCPv6ServerPrefixDelegationModal } from "./DHCPv6ServerPrefixDelegationModal";
import { DHCPv6ServerStaticMappingModal } from "./DHCPv6ServerStaticMappingModal";
import { PageLoading } from "@/components/layout/PageStates";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

/** A page-level change that waits for Cancel/Apply. */
type Pending =
  | { kind: "serverToggle"; disable: boolean }
  | { kind: "removeServer" }
  | { kind: "networkToggle"; network: string; disable: boolean }
  | { kind: "deleteNetwork"; network: string }
  | { kind: "deleteSubnet"; network: string; subnet: string }
  | { kind: "deleteRange"; network: string; subnet: string; range: DHCPv6AddressRange }
  | { kind: "deletePd"; network: string; subnet: string; entry: DHCPv6PrefixDelegation }
  | { kind: "deleteMapping"; network: string; subnet: string; mapping: string };

const ALL = "all";

function findNetwork(config: DHCPv6ServerConfig, name: string): DHCPv6SharedNetwork | null {
  return config.shared_networks.find((n) => n.name === name) ?? null;
}

function findSubnet(config: DHCPv6ServerConfig, network: string, subnet: string): DHCPv6Subnet | null {
  return findNetwork(config, network)?.subnets.find((s) => s.subnet === subnet) ?? null;
}

/** Whether the subject a confirm was opened for is still as it was. */
function pendingCurrent(config: DHCPv6ServerConfig, pending: Pending): boolean {
  switch (pending.kind) {
    case "serverToggle":
      return config.configured && config.disabled !== pending.disable;
    case "removeServer":
      return config.configured;
    case "networkToggle": {
      const network = findNetwork(config, pending.network);
      return network !== null && network.disabled !== pending.disable;
    }
    case "deleteNetwork":
      return findNetwork(config, pending.network) !== null;
    case "deleteSubnet":
      return findSubnet(config, pending.network, pending.subnet) !== null;
    case "deleteRange":
      return (
        findSubnet(config, pending.network, pending.subnet)?.address_ranges.some(
          (r) => r.range_id === pending.range.range_id,
        ) ?? false
      );
    case "deletePd":
      return (
        findSubnet(config, pending.network, pending.subnet)?.prefix_delegations.some(
          (e) => e.prefix === pending.entry.prefix && e.start === pending.entry.start,
        ) ?? false
      );
    case "deleteMapping":
      return (
        findSubnet(config, pending.network, pending.subnet)?.static_mappings.some(
          (m) => m.name === pending.mapping,
        ) ?? false
      );
  }
}

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

function Mono({ value }: { value: string | number | null | undefined }) {
  return value == null || value === "" ? <Dash /> : <>{value}</>;
}

export function DHCPv6ServerContent() {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.DHCPV6_SERVER);

  const [config, setConfig] = useState<DHCPv6ServerConfig | null>(null);
  const [caps, setCaps] = useState<DHCPv6ServerCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedNetwork, setSelectedNetwork] = useState<string | null>(null);
  const [tab, setTab] = useState("subnets");
  const [rangeFilter, setRangeFilter] = useState(ALL);
  const [pdFilter, setPdFilter] = useState(ALL);
  const [mappingFilter, setMappingFilter] = useState(ALL);

  // Each modal keeps its subject after close (no Add/Edit flip during the
  // animation) and gets a fresh key on every open so it seeds from props.
  const [modalKey, setModalKey] = useState(0);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [editingNetwork, setEditingNetwork] = useState<DHCPv6SharedNetwork | null>(null);
  const [subnetOpen, setSubnetOpen] = useState(false);
  const [editingSubnet, setEditingSubnet] = useState<DHCPv6Subnet | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [editingRange, setEditingRange] = useState<{ subnet: string; range: DHCPv6AddressRange | null }>({
    subnet: "",
    range: null,
  });
  const [pdOpen, setPdOpen] = useState(false);
  const [editingPd, setEditingPd] = useState<{ subnet: string; entry: DHCPv6PrefixDelegation | null }>({
    subnet: "",
    entry: null,
  });
  const [mappingOpen, setMappingOpen] = useState(false);
  const [editingMapping, setEditingMapping] = useState<{ subnet: string; mapping: DHCPv6StaticMapping | null }>({
    subnet: "",
    mapping: null,
  });
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          dhcpv6ServerService.getConfig(refreshData),
          dhcpv6ServerService.getCapabilities(),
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

  /** Re-reads the device (the cached config may be what failed). */
  const retry = () => {
    setLoading(true);
    void loadData(true);
  };

  if (loading) {
    return <PageLoading />;
  }

  if (!config || !caps) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
          <h2 className="text-xl font-semibold">{t("content.errorTitle")}</h2>
          <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
          <Button onClick={retry} variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" />
            {tc("retry")}
          </Button>
        </div>
      </div>
    );
  }

  // A refresh that changed the subject of an open confirm closes it.
  if (confirmOpen && pending && !pendingCurrent(config, pending)) setConfirmOpen(false);

  const writeBusy = refreshing;
  const features = caps.features;
  const namedRanges = features.address_ranges_named?.supported === true;
  const classicRanges = features.address_ranges_classic?.supported === true;
  const hasRanges = namedRanges || classicRanges;
  const pdByPrefix = features.prefix_delegation_v15?.supported === true;
  const pdByStart = features.prefix_delegation_v14?.supported === true;
  const hasPd = pdByPrefix || pdByStart;
  const hasMac = features.static_mapping_mac?.supported === true;
  const currentNetwork =
    (selectedNetwork ? findNetwork(config, selectedNetwork) : null) ?? config.shared_networks[0] ?? null;
  const subnets = currentNetwork?.subnets ?? [];
  const subnetNames = subnets.map((s) => s.subnet);
  const ranges = subnets.flatMap((s) => s.address_ranges.map((range) => ({ subnet: s.subnet, range })));
  const pds = subnets.flatMap((s) => s.prefix_delegations.map((entry) => ({ subnet: s.subnet, entry })));
  const mappings = subnets.flatMap((s) => s.static_mappings.map((mapping) => ({ subnet: s.subnet, mapping })));
  // A filter whose subnet left the selected network (deleted, or another
  // network now shown) falls back to all subnets.
  const liveFilter = (filter: string) => (subnetNames.includes(filter) ? filter : ALL);
  const rangeSubnet = liveFilter(rangeFilter);
  const pdSubnet = liveFilter(pdFilter);
  const mappingSubnet = liveFilter(mappingFilter);
  if (rangeSubnet !== rangeFilter) setRangeFilter(rangeSubnet);
  if (pdSubnet !== pdFilter) setPdFilter(pdSubnet);
  if (mappingSubnet !== mappingFilter) setMappingFilter(mappingSubnet);
  const shownRanges = ranges.filter((r) => rangeSubnet === ALL || r.subnet === rangeSubnet);
  const shownPds = pds.filter((p) => pdSubnet === ALL || p.subnet === pdSubnet);
  const shownMappings = mappings.filter((m) => mappingSubnet === ALL || m.subnet === mappingSubnet);
  const filterSubnet = (filter: string) => (filter === ALL ? "" : filter);
  /** The tag a range row is edited and deleted by: the 1.5 name, or the 1.4 start or prefix. */
  const rangeLabel = (range: DHCPv6AddressRange) =>
    namedRanges ? range.range_id : (range.prefix ?? range.start ?? range.range_id);

  const nextKey = () => setModalKey((k) => k + 1);
  const selectNetwork = (name: string) => {
    setSelectedNetwork(name);
    setRangeFilter(ALL);
    setPdFilter(ALL);
    setMappingFilter(ALL);
    setTab("subnets");
  };
  const openGlobal = () => {
    nextKey();
    setGlobalOpen(true);
  };
  const openNetwork = (network: DHCPv6SharedNetwork | null) => {
    setEditingNetwork(network);
    nextKey();
    setNetworkOpen(true);
  };
  const openSubnet = (subnet: DHCPv6Subnet | null) => {
    setEditingSubnet(subnet);
    nextKey();
    setSubnetOpen(true);
  };
  const openRange = (subnet: string, range: DHCPv6AddressRange | null) => {
    setEditingRange({ subnet, range });
    nextKey();
    setRangeOpen(true);
  };
  const openPd = (subnet: string, entry: DHCPv6PrefixDelegation | null) => {
    setEditingPd({ subnet, entry });
    nextKey();
    setPdOpen(true);
  };
  const openMapping = (subnet: string, mapping: DHCPv6StaticMapping | null) => {
    setEditingMapping({ subnet, mapping });
    nextKey();
    setMappingOpen(true);
  };
  const confirm = (next: Pending) => {
    setPending(next);
    setConfirmOpen(true);
  };

  const afterSave = () => {
    void refresh();
  };

  /** A save check that blocks the change: thrown so the confirm stays open with it. */
  const blocked = (problem: DHCPv6Problem | null) => {
    if (problem) {
      const rejection: ApiError = { message: problemText(problem) };
      throw rejection;
    }
  };

  const runPending = async (p: Pending): Promise<unknown> => {
    switch (p.kind) {
      case "serverToggle":
        blocked(serverDisableProblem(config, p.disable, caps));
        return dhcpv6ServerService.setServerDisabled(config, p.disable);
      case "removeServer":
        return dhcpv6ServerService.removeServer();
      case "networkToggle": {
        const network = findNetwork(config, p.network);
        return network ? dhcpv6ServerService.setNetworkDisabled(network, p.disable) : null;
      }
      case "deleteNetwork":
        blocked(deleteNetworkProblem(config, p.network));
        return dhcpv6ServerService.deleteNetwork(p.network);
      case "deleteSubnet": {
        const network = findNetwork(config, p.network);
        if (network) blocked(deleteSubnetProblem(config, network));
        return dhcpv6ServerService.deleteSubnet(p.network, p.subnet);
      }
      case "deleteRange":
        return dhcpv6ServerService.deleteAddressRange(p.network, p.subnet, p.range, caps);
      case "deletePd": {
        const subnet = findSubnet(config, p.network, p.subnet);
        return subnet ? dhcpv6ServerService.deletePrefixDelegation(p.network, subnet, p.entry) : null;
      }
      case "deleteMapping":
        return dhcpv6ServerService.deleteStaticMapping(p.network, p.subnet, p.mapping);
    }
  };

  const pendingText = (p: Pending): { title: string; description: string; confirmLabel: string; failed: string } => {
    switch (p.kind) {
      case "serverToggle":
        return p.disable
          ? {
              title: t("toggle.disableServerTitle"),
              description: t("toggle.disableServerDescription"),
              confirmLabel: t("toggle.disable"),
              failed: t("toggle.failed"),
            }
          : {
              title: t("toggle.enableServerTitle"),
              description: t("toggle.enableServerDescription"),
              confirmLabel: t("toggle.enable"),
              failed: t("toggle.failed"),
            };
      case "removeServer":
        return {
          title: t("server.remove"),
          description: t("server.removeDescription"),
          confirmLabel: tc("remove"),
          failed: t("server.removeFailed"),
        };
      case "networkToggle":
        return p.disable
          ? {
              title: t("toggle.disableNetworkTitle", { name: p.network }),
              description: t("toggle.disableNetworkDescription", { name: p.network }),
              confirmLabel: t("toggle.disable"),
              failed: t("toggle.failed"),
            }
          : {
              title: t("toggle.enableNetworkTitle", { name: p.network }),
              description: t("toggle.enableNetworkDescription", { name: p.network }),
              confirmLabel: t("toggle.enable"),
              failed: t("toggle.failed"),
            };
      case "deleteNetwork":
        return {
          title: t("delete.network", { name: p.network }),
          description: t("delete.description"),
          confirmLabel: tc("delete"),
          failed: t("delete.failed"),
        };
      case "deleteSubnet":
        return {
          title: t("delete.subnet", { name: p.subnet }),
          description: t("delete.description"),
          confirmLabel: tc("delete"),
          failed: t("delete.failed"),
        };
      case "deleteRange":
        return {
          title: t("delete.range", { name: rangeLabel(p.range) }),
          description: t("delete.description"),
          confirmLabel: tc("delete"),
          failed: t("delete.failed"),
        };
      case "deletePd":
        return {
          title: t("delete.pd", { name: p.entry.prefix ?? p.entry.start ?? "" }),
          description: t("delete.description"),
          confirmLabel: tc("delete"),
          failed: t("delete.failed"),
        };
      case "deleteMapping":
        return {
          title: t("delete.mapping", { name: p.mapping }),
          description: t("delete.description"),
          confirmLabel: tc("delete"),
          failed: t("delete.failed"),
        };
    }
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
          className="h-8 w-8 hover:bg-destructive/10"
          aria-label={t("content.deleteRow", { name })}
          onClick={onDelete}
          disabled={writeBusy}
        >
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </div>
    </TableCell>
  );

  const subnetFilter = (id: string, value: string, onChange: (value: string) => void) => (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        {t("labels.subnet")}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-[220px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t("content.allSubnets")}</SelectItem>
          {subnetNames.map((s) => (
            <SelectItem key={s} value={s} className="font-mono">
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const emptyState = (icon: ReactNode, title: string) => (
    <div className="flex flex-col items-center justify-center py-12">
      {icon}
      <h3 className="text-lg font-semibold">{title}</h3>
    </div>
  );

  const text = pending ? pendingText(pending) : null;

  return (
    <SplitPage className="overflow-y-hidden">
      {/* Sidebar */}
      <SplitPageSide className="w-72 bg-card/50">
        <div className="p-4 border-b border-border">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-lg font-semibold">{t("content.title")}</h2>
              {config.disabled && (
                <Badge variant="outline" className="mt-1 bg-red-500/10 text-red-500 border-red-500/20 text-xs">
                  {tc("disabled")}
                </Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void refresh()}
              disabled={refreshing}
              aria-label={tc("refresh")}
            >
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            </Button>
          </div>
          {hasWrite && (
            <div className="space-y-2">
              <Button size="sm" className="w-full" onClick={() => openNetwork(null)} disabled={writeBusy}>
                <Plus className="h-4 w-4 mr-2" />
                {t("network.addTitle")}
              </Button>
              <Button variant="outline" size="sm" className="w-full" onClick={openGlobal} disabled={writeBusy}>
                <Settings2 className="h-4 w-4 mr-2" />
                {t("global.title")}
              </Button>
              {config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "w-full",
                    config.disabled
                      ? "border-green-500/50 text-green-600 hover:bg-green-500/10"
                      : "border-muted text-muted-foreground hover:bg-muted",
                  )}
                  onClick={() => confirm({ kind: "serverToggle", disable: !config.disabled })}
                  disabled={writeBusy}
                >
                  {config.disabled ? (
                    <>
                      <Power className="h-4 w-4 mr-2" />
                      {t("toggle.enableServerTitle")}
                    </>
                  ) : (
                    <>
                      <PowerOff className="h-4 w-4 mr-2" />
                      {t("toggle.disableServerTitle")}
                    </>
                  )}
                </Button>
              )}
              {config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-destructive hover:bg-destructive/10"
                  onClick={() => confirm({ kind: "removeServer" })}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("server.remove")}
                </Button>
              )}
            </div>
          )}
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="p-2">
            {config.shared_networks.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <Server className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">{t("content.noNetworks")}</p>
              </div>
            ) : (
              <div className="space-y-1">
                {config.shared_networks.map((network) => {
                  const isSelected = currentNetwork?.name === network.name;
                  return (
                    <div
                      key={network.name}
                      className={cn(
                        "group w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all",
                        isSelected ? "bg-accent text-accent-foreground shadow-sm" : "hover:bg-accent/50",
                        network.disabled && "opacity-60",
                      )}
                    >
                      <button
                        type="button"
                        className="flex flex-1 min-w-0 items-center gap-3 text-left"
                        onClick={() => selectNetwork(network.name)}
                      >
                        <div className="p-1.5 rounded-md bg-blue-500/10 flex-shrink-0">
                          <Server
                            className={cn("h-4 w-4", network.disabled ? "text-muted-foreground" : "text-blue-500")}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate text-sm">{network.name}</div>
                          {network.description && (
                            <div className="text-xs text-muted-foreground truncate">{network.description}</div>
                          )}
                        </div>
                      </button>
                      {hasWrite && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() =>
                              confirm({ kind: "networkToggle", network: network.name, disable: !network.disabled })
                            }
                            disabled={writeBusy}
                            aria-label={
                              network.disabled
                                ? t("toggle.enableNetworkTitle", { name: network.name })
                                : t("toggle.disableNetworkTitle", { name: network.name })
                            }
                          >
                            {network.disabled ? (
                              <Power className="h-4 w-4 text-green-500" />
                            ) : (
                              <PowerOff className="h-4 w-4 text-muted-foreground" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 hover:bg-destructive/10"
                            onClick={() => confirm({ kind: "deleteNetwork", network: network.name })}
                            disabled={writeBusy}
                            aria-label={t("delete.network", { name: network.name })}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="p-4 border-t border-border bg-card/30">
          <div className="grid grid-cols-3 gap-2 text-xs text-center">
            <div>
              <div className="font-semibold text-sm">{config.shared_networks.length}</div>
              <div className="text-muted-foreground">{t("content.stats.networks")}</div>
            </div>
            <div>
              <div className="font-semibold text-sm">{config.total_subnets}</div>
              <div className="text-muted-foreground">{t("content.tabs.subnets")}</div>
            </div>
            <div>
              <div className="font-semibold text-sm">{config.total_static_mappings}</div>
              <div className="text-muted-foreground">{t("content.stats.static")}</div>
            </div>
          </div>
        </div>
      </SplitPageSide>

      {/* Main content */}
      <SplitPageContent className="flex flex-col overflow-hidden">
        {error && (
          <div className="border-b border-border px-6 py-3 flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <FormErrorLine message={error} />
            </div>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
              {tc("retry")}
            </Button>
          </div>
        )}
        {config.disabled && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-3 flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="text-sm font-medium">{t("content.globallyDisabled")}</span>
          </div>
        )}
        {currentNetwork ? (
          <>
            <div className="border-b border-border bg-card/50 px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground mb-1">
                    <span>{t("content.title")}</span>
                    <ChevronRight className="h-4 w-4" />
                    <span className="min-w-0 text-foreground font-medium">{currentNetwork.name}</span>
                    {currentNetwork.disabled && (
                      <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20">
                        {tc("disabled")}
                      </Badge>
                    )}
                  </div>
                  <h2 className="text-2xl font-bold">{currentNetwork.name}</h2>
                  {currentNetwork.description && (
                    <p className="text-sm text-muted-foreground mt-0.5">{currentNetwork.description}</p>
                  )}
                  {currentNetwork.interface && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {t("labels.interface")}: <span className="font-mono">{currentNetwork.interface}</span>
                    </p>
                  )}
                </div>
                {hasWrite && (
                  <Button variant="outline" size="sm" onClick={() => openNetwork(currentNetwork)} disabled={writeBusy}>
                    <Pencil className="h-4 w-4 mr-1.5" />
                    {t("network.editTitle")}
                  </Button>
                )}
              </div>
            </div>

            <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col overflow-hidden">
              <div className="border-b border-border px-6">
                <TabsList className="bg-transparent min-h-12 items-stretch [&>button]:h-auto">
                  <TabsTrigger value="subnets" className="data-[state=active]:bg-accent">
                    <Network className="h-4 w-4 mr-2" />
                    {t("content.tabs.subnets")}
                    <Badge variant="secondary" className="ml-2">{subnets.length}</Badge>
                  </TabsTrigger>
                  {hasRanges && (
                    <TabsTrigger value="ranges" className="data-[state=active]:bg-accent">
                      <Settings2 className="h-4 w-4 mr-2" />
                      {t("content.tabs.ranges")}
                      <Badge variant="secondary" className="ml-2">{ranges.length}</Badge>
                    </TabsTrigger>
                  )}
                  {hasPd && (
                    <TabsTrigger value="delegation" className="data-[state=active]:bg-accent">
                      <Link2 className="h-4 w-4 mr-2" />
                      {t("content.tabs.delegation")}
                      <Badge variant="secondary" className="ml-2">{pds.length}</Badge>
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="static" className="data-[state=active]:bg-accent">
                    <MapPin className="h-4 w-4 mr-2" />
                    {t("content.tabs.static")}
                    <Badge variant="secondary" className="ml-2">{mappings.length}</Badge>
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* Subnets */}
              <TabsContent value="subnets" className="flex-1 mt-0 overflow-hidden">
                <div className="p-6 h-full flex flex-col">
                  <div className="flex items-center justify-end mb-4">
                    {hasWrite && (
                      <Button size="sm" onClick={() => openSubnet(null)} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-2" />
                        {t("subnet.addTitle")}
                      </Button>
                    )}
                  </div>
                  <Card className="flex-1 overflow-hidden">
                    <ScrollArea className="h-full">
                      {subnets.length === 0 ? (
                        emptyState(<Network className="h-12 w-12 text-muted-foreground mb-4" />, t("content.noSubnets"))
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead>{t("labels.subnet")}</TableHead>
                              {features.subnet_id?.supported === true && <TableHead>{t("labels.subnetId")}</TableHead>}
                              {features.subnet_interface?.supported === true && (
                                <TableHead>{t("labels.interface")}</TableHead>
                              )}
                              <TableHead>{t("labels.leaseDefault")}</TableHead>
                              {hasRanges && <TableHead>{t("content.tabs.ranges")}</TableHead>}
                              {hasPd && <TableHead>{t("content.tabs.delegation")}</TableHead>}
                              <TableHead>{t("content.tabs.static")}</TableHead>
                              <TableHead>{t("labels.nameServers")}</TableHead>
                              {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {subnets.map((subnet) => (
                              <TableRow key={subnet.subnet}>
                                <TableCell className="font-mono font-medium">{subnet.subnet}</TableCell>
                                {features.subnet_id?.supported === true && (
                                  <TableCell className="font-mono">
                                    <Mono value={subnet.subnet_id} />
                                  </TableCell>
                                )}
                                {features.subnet_interface?.supported === true && (
                                  <TableCell className="font-mono">
                                    <Mono value={subnet.interface} />
                                  </TableCell>
                                )}
                                <TableCell className="font-mono">
                                  <Mono value={subnet.lease_default} />
                                </TableCell>
                                {hasRanges && (
                                  <TableCell>
                                    <Badge variant="outline">{subnet.address_ranges.length}</Badge>
                                  </TableCell>
                                )}
                                {hasPd && (
                                  <TableCell>
                                    <Badge variant="outline">{subnet.prefix_delegations.length}</Badge>
                                  </TableCell>
                                )}
                                <TableCell>
                                  <Badge variant="outline">{subnet.static_mappings.length}</Badge>
                                </TableCell>
                                <TableCell>
                                  {subnet.options.name_servers.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {subnet.options.name_servers.map((ns) => (
                                        <Badge key={ns} variant="secondary" className="text-xs font-mono">
                                          {ns}
                                        </Badge>
                                      ))}
                                    </div>
                                  ) : (
                                    <Dash />
                                  )}
                                </TableCell>
                                {hasWrite &&
                                  rowActions(
                                    subnet.subnet,
                                    () => openSubnet(subnet),
                                    () =>
                                      confirm({ kind: "deleteSubnet", network: currentNetwork.name, subnet: subnet.subnet }),
                                  )}
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </ScrollArea>
                  </Card>
                </div>
              </TabsContent>

              {/* Address ranges */}
              {hasRanges && (
                <TabsContent value="ranges" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      {subnetFilter("dhcpv6-range-filter", rangeSubnet, setRangeFilter)}
                      {hasWrite && (
                        <Button
                          size="sm"
                          onClick={() => openRange(filterSubnet(rangeSubnet), null)}
                          disabled={writeBusy || subnets.length === 0}
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("addressRange.addTitle")}
                        </Button>
                      )}
                    </div>
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {shownRanges.length === 0 ? (
                          emptyState(<Settings2 className="h-12 w-12 text-muted-foreground mb-4" />, t("content.noRanges"))
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{t("labels.subnet")}</TableHead>
                                {namedRanges && <TableHead>{t("labels.rangeName")}</TableHead>}
                                <TableHead>{t("labels.start")}</TableHead>
                                <TableHead>{t("labels.stop")}</TableHead>
                                <TableHead>{t("labels.prefix")}</TableHead>
                                {classicRanges && <TableHead>{t("labels.temporary")}</TableHead>}
                                {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {shownRanges.map(({ subnet, range }) => (
                                <TableRow key={`${subnet}-${range.range_id}`}>
                                  <TableCell>
                                    <Badge variant="outline" className="font-mono">{subnet}</Badge>
                                  </TableCell>
                                  {namedRanges && <TableCell className="font-mono">{range.range_id}</TableCell>}
                                  <TableCell className="font-mono">
                                    <Mono value={range.start} />
                                  </TableCell>
                                  <TableCell className="font-mono">
                                    <Mono value={range.stop} />
                                  </TableCell>
                                  <TableCell className="font-mono">
                                    <Mono value={range.prefix} />
                                  </TableCell>
                                  {classicRanges && (
                                    <TableCell>{range.temporary ? t("content.yes") : <Dash />}</TableCell>
                                  )}
                                  {hasWrite &&
                                    rowActions(
                                      rangeLabel(range),
                                      () => openRange(subnet, range),
                                      () => confirm({ kind: "deleteRange", network: currentNetwork.name, subnet, range }),
                                    )}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </TabsContent>
              )}

              {/* Prefix delegation */}
              {hasPd && (
                <TabsContent value="delegation" className="flex-1 mt-0 overflow-hidden">
                  <div className="p-6 h-full flex flex-col">
                    <div className="flex flex-wrap items-center gap-4 mb-4">
                      {subnetFilter("dhcpv6-pd-filter", pdSubnet, setPdFilter)}
                      {hasWrite && (
                        <Button
                          size="sm"
                          onClick={() => openPd(filterSubnet(pdSubnet), null)}
                          disabled={writeBusy || subnets.length === 0}
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          {t("pd.addTitle")}
                        </Button>
                      )}
                    </div>
                    <Card className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        {shownPds.length === 0 ? (
                          emptyState(<Link2 className="h-12 w-12 text-muted-foreground mb-4" />, t("content.noDelegations"))
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead>{t("labels.subnet")}</TableHead>
                                {pdByPrefix ? (
                                  <>
                                    <TableHead>{t("labels.prefix")}</TableHead>
                                    <TableHead>{t("labels.delegatedLength")}</TableHead>
                                    <TableHead>{t("labels.prefixLength")}</TableHead>
                                    <TableHead>{t("labels.excludedPrefix")}</TableHead>
                                    <TableHead>{t("labels.excludedPrefixLength")}</TableHead>
                                  </>
                                ) : (
                                  <>
                                    <TableHead>{t("labels.start")}</TableHead>
                                    <TableHead>{t("labels.stop")}</TableHead>
                                    <TableHead>{t("labels.prefixLength")}</TableHead>
                                  </>
                                )}
                                {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {shownPds.map(({ subnet, entry }) => (
                                <TableRow key={`${subnet}-${entry.prefix ?? entry.start}`}>
                                  <TableCell>
                                    <Badge variant="outline" className="font-mono">{subnet}</Badge>
                                  </TableCell>
                                  {pdByPrefix ? (
                                    <>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.prefix} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.delegated_length} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.prefix_length} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.excluded_prefix} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.excluded_prefix_length} />
                                      </TableCell>
                                    </>
                                  ) : (
                                    <>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.start} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.stop} />
                                      </TableCell>
                                      <TableCell className="font-mono">
                                        <Mono value={entry.prefix_length} />
                                      </TableCell>
                                    </>
                                  )}
                                  {hasWrite &&
                                    rowActions(
                                      entry.prefix ?? entry.start ?? "",
                                      () => openPd(subnet, entry),
                                      () => confirm({ kind: "deletePd", network: currentNetwork.name, subnet, entry }),
                                    )}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </ScrollArea>
                    </Card>
                  </div>
                </TabsContent>
              )}

              {/* Static mappings */}
              <TabsContent value="static" className="flex-1 mt-0 overflow-hidden">
                <div className="p-6 h-full flex flex-col">
                  <div className="flex flex-wrap items-center gap-4 mb-4">
                    {subnetFilter("dhcpv6-mapping-filter", mappingSubnet, setMappingFilter)}
                    {hasWrite && (
                      <Button
                        size="sm"
                        onClick={() => openMapping(filterSubnet(mappingSubnet), null)}
                        disabled={writeBusy || subnets.length === 0}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        {t("mapping.addTitle")}
                      </Button>
                    )}
                  </div>
                  <Card className="flex-1 overflow-hidden">
                    <ScrollArea className="h-full">
                      {shownMappings.length === 0 ? (
                        emptyState(<MapPin className="h-12 w-12 text-muted-foreground mb-4" />, t("content.noMappings"))
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead>{t("labels.mappingName")}</TableHead>
                              <TableHead>{t("labels.subnet")}</TableHead>
                              <TableHead>{hasMac ? t("labels.duid") : t("labels.identifier")}</TableHead>
                              {hasMac && <TableHead>{t("labels.mac")}</TableHead>}
                              <TableHead>{t("labels.ipv6Addresses")}</TableHead>
                              <TableHead>{t("labels.ipv6Prefixes")}</TableHead>
                              <TableHead>{tc("status")}</TableHead>
                              {hasWrite && <TableHead className="text-right">{tc("actions")}</TableHead>}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {shownMappings.map(({ subnet, mapping }) => (
                              <TableRow key={`${subnet}-${mapping.name}`}>
                                <TableCell className="font-medium">{mapping.name}</TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="font-mono">{subnet}</Badge>
                                </TableCell>
                                <TableCell className="font-mono text-sm">
                                  <Mono value={mapping.duid} />
                                </TableCell>
                                {hasMac && (
                                  <TableCell className="font-mono text-sm">
                                    <Mono value={mapping.mac} />
                                  </TableCell>
                                )}
                                <TableCell className="font-mono text-sm">
                                  <Mono value={mapping.ipv6_addresses.join(", ")} />
                                </TableCell>
                                <TableCell className="font-mono text-sm">
                                  <Mono value={mapping.ipv6_prefixes.join(", ")} />
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      mapping.disabled
                                        ? "bg-red-500/10 text-red-500 border-red-500/20"
                                        : "bg-green-500/10 text-green-500 border-green-500/20",
                                    )}
                                  >
                                    {mapping.disabled ? tc("disabled") : tc("enabled")}
                                  </Badge>
                                </TableCell>
                                {hasWrite &&
                                  rowActions(
                                    mapping.name,
                                    () => openMapping(subnet, mapping),
                                    () =>
                                      confirm({
                                        kind: "deleteMapping",
                                        network: currentNetwork.name,
                                        subnet,
                                        mapping: mapping.name,
                                      }),
                                  )}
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
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center space-y-4">
              <Server className="h-16 w-16 text-muted-foreground mx-auto" />
              <h2 className="text-xl font-semibold">{t("content.noNetworks")}</h2>
              {hasWrite && (
                <Button onClick={() => openNetwork(null)} disabled={writeBusy}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("network.addTitle")}
                </Button>
              )}
            </div>
          </div>
        )}
      </SplitPageContent>

      {/* Modals */}
      <DHCPv6ServerGlobalModal
        key={`global-${modalKey}`}
        open={globalOpen}
        onOpenChange={setGlobalOpen}
        config={config}
        capabilities={caps}
        onSuccess={afterSave}
      />
      <DHCPv6ServerNetworkModal
        key={`network-${modalKey}`}
        open={networkOpen}
        onOpenChange={setNetworkOpen}
        network={editingNetwork}
        config={config}
        capabilities={caps}
        onSuccess={(name) => {
          setSelectedNetwork(name);
          afterSave();
        }}
      />
      {currentNetwork && (
        <>
          <DHCPv6ServerSubnetModal
            key={`subnet-${modalKey}`}
            open={subnetOpen}
            onOpenChange={setSubnetOpen}
            network={currentNetwork}
            subnet={editingSubnet}
            config={config}
            capabilities={caps}
            onSuccess={afterSave}
          />
          <DHCPv6ServerAddressRangeModal
            key={`range-${modalKey}`}
            open={rangeOpen}
            onOpenChange={setRangeOpen}
            network={currentNetwork}
            subnet={editingRange.subnet}
            range={editingRange.range}
            config={config}
            capabilities={caps}
            onSuccess={afterSave}
          />
          <DHCPv6ServerPrefixDelegationModal
            key={`pd-${modalKey}`}
            open={pdOpen}
            onOpenChange={setPdOpen}
            network={currentNetwork}
            subnet={editingPd.subnet}
            entry={editingPd.entry}
            config={config}
            capabilities={caps}
            onSuccess={afterSave}
          />
          <DHCPv6ServerStaticMappingModal
            key={`mapping-${modalKey}`}
            open={mappingOpen}
            onOpenChange={setMappingOpen}
            network={currentNetwork}
            subnet={editingMapping.subnet}
            mapping={editingMapping.mapping}
            config={config}
            capabilities={caps}
            onSuccess={afterSave}
          />
        </>
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={
          pending && text && {
            title: text.title,
            description: text.description,
            confirmLabel: text.confirmLabel,
            failedMessage: text.failed,
            destructive: pending.kind !== "serverToggle" && pending.kind !== "networkToggle",
            run: () => runPending(pending),
            onSuccess: afterSave,
          }
        }
      />
    </SplitPage>
  );
}
