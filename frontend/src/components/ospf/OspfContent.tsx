"use client";

import { NONE_SENTINEL } from "@/lib/named-list-select-options";
import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Network,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Globe,
  Settings2,
  ArrowLeftRight,
  Save,
  Loader2,
  Search,
  AlertCircle,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  ospfService,
  type OspfWriteService,
  OspfConfig,
  OspfCapabilities,
  OspfArea,
  OspfInterface,
  OspfRedistribute,
  OspfAccessList,
  OspfNeighbor,
  OspfSummaryAddress,
  OspfSegmentRouting,
} from "@/lib/api/ospf";
import { ospfAdvancedProblem, ospfAuthMode, ospfRouterIdsWithDraft } from "@/lib/api/ospf-save-ops";
import type { ApiError } from "@/lib/types/api";
import { caughtMessage } from "@/lib/api-error";
import { routeMapService } from "@/lib/api/route-map";
import { accessListService } from "@/lib/api/access-list";
import { bfdService } from "@/lib/api/bfd";
import { staticRoutesService } from "@/lib/api/static-routes";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { OspfAreaModal } from "./OspfAreaModal";
import { OspfInterfaceModal } from "./OspfInterfaceModal";
import { OspfRedistributeModal } from "./OspfRedistributeModal";
import { OspfAdvancedLists } from "./OspfAdvancedLists";
import { DeleteOspfModal } from "./DeleteOspfModal";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { useTranslations } from "next-intl";

/**
 * A host that shows this screen for its own copy of the OSPF tree (a VRF).
 * The host owns the data, the write permission and the page header.
 */
interface OspfScope {
  /** Sends the saves below the host's node. */
  service: OspfWriteService;
  config: OspfConfig;
  capabilities: OspfCapabilities;
  canWrite: boolean;
  /** The only interfaces OSPF can take here (a VRF's members). */
  interfaces: string[];
  /** The host's words where the page's own text says "global" or names the router. */
  text: { overviewDescription: string; deleteDescription: string };
  /** Re-reads the device; ``config`` then arrives as a new prop. */
  reload: () => Promise<void>;
}

export function OspfContent({ scope }: { scope?: OspfScope }) {
  const t = useTranslations("ospf");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = scope ? scope.canWrite : canWrite(FeatureGroup.OSPF);
  const service: OspfWriteService = scope?.service ?? ospfService;
  const scopeConfig = scope?.config;
  const scoped = scope !== undefined;

  const [loadedConfig, setConfig] = useState<OspfConfig | null>(null);
  const [loadedCapabilities, setCapabilities] = useState<OspfCapabilities | null>(null);
  const config = scope ? scope.config : loadedConfig;
  const capabilities = scope ? scope.capabilities : loadedCapabilities;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Picker lists that failed to load (a 403 stays silent: the user may not read that feature).
  const [listErrors, setListErrors] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("overview");

  // Policy names for dropdowns
  const [routeMapNames, setRouteMapNames] = useState<string[]>([]);
  const [accessListNames, setAccessListNames] = useState<string[]>([]);
  const [bfdProfileNames, setBfdProfileNames] = useState<string[]>([]);
  const [staticTableIds, setStaticTableIds] = useState<string[]>([]);
  const [grRouterIdError, setGrRouterIdError] = useState<string | null>(null);

  // Search filters
  const [areaSearch, setAreaSearch] = useState("");
  const [ifaceSearch, setIfaceSearch] = useState("");

  // Area modal state
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [editingArea, setEditingArea] = useState<OspfArea | null>(null);
  const [deletingArea, setDeletingArea] = useState<string | null>(null);

  // Interface modal state
  const [ifaceModalOpen, setIfaceModalOpen] = useState(false);
  const [editingIface, setEditingIface] = useState<OspfInterface | null>(null);
  const [deletingIface, setDeletingIface] = useState<string | null>(null);

  // Redistribute modal state
  const [redistModalOpen, setRedistModalOpen] = useState(false);
  const [editingRedist, setEditingRedist] = useState<OspfRedistribute | null>(null);
  const [deletingRedist, setDeletingRedist] = useState<OspfRedistribute | null>(null);
  const [deletingOspf, setDeletingOspf] = useState(false);

  // Overview edit state
  const [overviewEditing, setOverviewEditing] = useState(false);
  const [overviewSaving, setOverviewSaving] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [routerId, setRouterId] = useState("");
  const [abrType, setAbrType] = useState("");
  const [passiveDefault, setPassiveDefault] = useState(false);
  const [logAdjChanges, setLogAdjChanges] = useState(false);
  const [logAdjDetail, setLogAdjDetail] = useState(false);
  const [maxPaths, setMaxPaths] = useState("");
  const [refBandwidth, setRefBandwidth] = useState("");
  const [defaultMetric, setDefaultMetric] = useState("");
  const [opaqueLsa, setOpaqueLsa] = useState(false);
  const [rfc1583, setRfc1583] = useState(false);

  // Advanced edit state
  const [advancedEditing, setAdvancedEditing] = useState(false);
  const [advancedSaving, setAdvancedSaving] = useState(false);
  const [advancedError, setAdvancedError] = useState<string | null>(null);
  const [spfDelay, setSpfDelay] = useState("");
  const [spfInitial, setSpfInitial] = useState("");
  const [spfMax, setSpfMax] = useState("");
  const [distGlobal, setDistGlobal] = useState("");
  const [distExternal, setDistExternal] = useState("");
  const [distInterArea, setDistInterArea] = useState("");
  const [distIntraArea, setDistIntraArea] = useState("");
  const [maxMetricAdmin, setMaxMetricAdmin] = useState(false);
  const [maxMetricShutdown, setMaxMetricShutdown] = useState("");
  const [maxMetricStartup, setMaxMetricStartup] = useState("");
  const [grEnabled, setGrEnabled] = useState(false);
  const [grPeriod, setGrPeriod] = useState("");
  const [grHelperEnable, setGrHelperEnable] = useState(false);
  const [grHelperRouterIds, setGrHelperRouterIds] = useState<string[]>([]);
  const [grHelperRouterIdDraft, setGrHelperRouterIdDraft] = useState("");
  const [grNoStrict, setGrNoStrict] = useState(false);
  const [grPlannedOnly, setGrPlannedOnly] = useState(false);
  const [grSupportedGraceTime, setGrSupportedGraceTime] = useState("");
  const [mplsTeEnable, setMplsTeEnable] = useState(false);
  const [mplsTeRouterAddress, setMplsTeRouterAddress] = useState("");
  const [accessLists, setAccessLists] = useState<OspfAccessList[]>([]);
  const [neighbors, setNeighbors] = useState<OspfNeighbor[]>([]);
  const [summaryAddresses, setSummaryAddresses] = useState<OspfSummaryAddress[]>([]);
  const [segmentRouting, setSegmentRouting] = useState<OspfSegmentRouting>({ prefixes: [] });
  const [ldpSync, setLdpSync] = useState(false);
  const [ldpSyncHolddown, setLdpSyncHolddown] = useState("");
  const [refreshTimers, setRefreshTimers] = useState("");
  const [aggregationTimer, setAggregationTimer] = useState("");
  const [capabilityOpaque, setCapabilityOpaque] = useState(false);

  // Default information edit state
  const [diEditing, setDiEditing] = useState(false);
  const [diSaving, setDiSaving] = useState(false);
  const [diEnabled, setDiEnabled] = useState(false);
  const [diAlways, setDiAlways] = useState(false);
  const [diMetric, setDiMetric] = useState("");
  const [diMetricType, setDiMetricType] = useState("");
  const [diRouteMap, setDiRouteMap] = useState("");
  const [diError, setDiError] = useState<string | null>(null);

  const loadData = useCallback(async (refresh = false) => {
    try {
      setLoading(true);
      setError(null);
      // A host passes its own config and capabilities; only the pick lists load here.
      if (!scoped) {
        const [configData, capData] = await Promise.all([
          ospfService.getConfig(refresh),
          ospfService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capData);
      }

      // Picker names come from features with their own permissions. A 403
      // leaves the picker empty without a message; any other failure says so.
      const failed: string[] = [];
      const names = (load: Promise<string[]>, message: string) =>
        load.catch((err: unknown) => {
          if ((err as ApiError).status !== 403) failed.push(message);
          return [] as string[];
        });
      const [rmNames, aclNames, bfdNames, tableIds] = await Promise.all([
        names(routeMapService.getConfig().then((c) => c.route_maps.map((rm) => rm.name)), t("page.loadRouteMapsFailed")),
        names(accessListService.getConfig().then((c) => c.ipv4_lists.map((al) => al.number)), t("page.loadAccessListsFailed")),
        names(bfdService.getConfig().then((c) => c.profiles.map((p) => p.name)), t("page.loadBfdProfilesFailed")),
        names(
          staticRoutesService.getConfig().then((c) => c.routing_tables.map((rt) => String(rt.table_id))),
          t("page.loadRoutingTablesFailed"),
        ),
      ]);
      setRouteMapNames(rmNames);
      setAccessListNames(aclNames);
      setBfdProfileNames(bfdNames);
      setStaticTableIds(tableIds);
      setListErrors(failed);
    } catch (err) {
      setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t, scoped]);

  // A host's new config is a save or its own Refresh: the pick lists load again with it.
  useEffect(() => {
    loadData();
  }, [loadData, scopeConfig]);

  const reload = () => (scope ? scope.reload() : loadData(true));

  // Stats
  const areaCount = config?.areas.length ?? 0;
  const ifaceCount = config?.interfaces.length ?? 0;
  const redistCount = config?.redistribute.length ?? 0;

  // Filtered lists
  const filteredAreas = config?.areas.filter((a) =>
    !areaSearch || a.area_id.includes(areaSearch) || a.networks.some((n) => n.includes(areaSearch))
  ) ?? [];

  const filteredIfaces = config?.interfaces.filter((i) =>
    !ifaceSearch || i.name.toLowerCase().includes(ifaceSearch.toLowerCase())
  ) ?? [];

  // ==========================================================================
  // Area handlers
  // ==========================================================================

  const vlRetransmitWindow = capabilities?.features?.virtual_links?.retransmit_window === true;
  const ifaceRetransmitWindow = capabilities?.features?.interfaces?.retransmit_window === true;
  // Leaves the daemon takes only in the default VRF; a VRF's capabilities turn them off.
  const ldpSyncSupported = capabilities?.features?.ldp_sync?.supported === true;
  const opaqueLsaSupported = capabilities?.features?.opaque_lsa?.supported === true;
  const mplsTeSupported = capabilities?.features?.mpls_te?.supported === true;
  const segmentRoutingSupported = capabilities?.features?.segment_routing?.supported === true;

  const handleCreateArea = async (area: OspfArea) => {
    await service.createArea(area, vlRetransmitWindow);
    await reload();
  };

  const handleUpdateArea = async (area: OspfArea) => {
    if (!editingArea) return;
    await service.updateArea(editingArea, area, vlRetransmitWindow);
    await reload();
  };

  const handleDeleteArea = async () => {
    if (!deletingArea) return;
    await service.deleteArea(deletingArea);
    setDeletingArea(null);
    await reload();
  };

  // ==========================================================================
  // Interface handlers
  // ==========================================================================

  const handleCreateInterface = async (iface: OspfInterface) => {
    await service.createInterface(iface, ifaceRetransmitWindow);
    await reload();
  };

  const handleUpdateInterface = async (iface: OspfInterface) => {
    if (!editingIface) return;
    await service.updateInterface(editingIface, iface, ifaceRetransmitWindow);
    await reload();
  };

  const handleDeleteInterface = async () => {
    if (!deletingIface) return;
    await service.deleteInterface(deletingIface);
    setDeletingIface(null);
    await reload();
  };

  // ==========================================================================
  // Redistribute handlers
  // ==========================================================================

  const handleSubmitRedistribute = async (entry: OspfRedistribute) => {
    if (editingRedist) {
      await service.updateRedistribute(editingRedist, entry);
    } else {
      await service.addRedistribute(entry);
    }
    await reload();
  };

  const handleDeleteRedistribute = async () => {
    if (!deletingRedist) return;
    await service.removeRedistribute(deletingRedist);
    setDeletingRedist(null);
    await reload();
  };

  const handleDeleteOspf = async () => {
    await service.deleteOspf();
    setDeletingOspf(false);
    await reload();
  };

  // ==========================================================================
  // Overview save
  // ==========================================================================

  const startEditOverview = () => {
    if (!config) return;
    setRouterId(config.parameters.router_id || "");
    setAbrType(config.parameters.abr_type || "");
    setPassiveDefault(config.passive_interface_default);
    setLogAdjChanges(config.log_adjacency_changes === true);
    setLogAdjDetail(config.log_adjacency_changes_detail);
    setMaxPaths(config.maximum_paths != null ? String(config.maximum_paths) : "");
    setRefBandwidth(config.auto_cost_reference_bandwidth != null ? String(config.auto_cost_reference_bandwidth) : "");
    setDefaultMetric(config.default_metric != null ? String(config.default_metric) : "");
    setOpaqueLsa(config.parameters.opaque_lsa);
    setRfc1583(config.parameters.rfc1583_compatibility);
    setOverviewEditing(true);
    setOverviewError(null);
  };

  const saveOverview = async () => {
    if (!config) return;
    try {
      setOverviewSaving(true);
      setOverviewError(null);
      await service.updateParameters(config, {
        router_id: routerId.trim() || null,
        abr_type: abrType || null,
        opaque_lsa: opaqueLsa,
        rfc1583_compatibility: rfc1583,
        passive_interface_default: passiveDefault,
        log_adjacency_changes: logAdjChanges,
        log_adjacency_changes_detail: logAdjChanges && logAdjDetail,
        maximum_paths: maxPaths.trim() ? parseInt(maxPaths.trim(), 10) : null,
        auto_cost_reference_bandwidth: refBandwidth.trim() ? parseInt(refBandwidth.trim(), 10) : null,
        default_metric: defaultMetric.trim() ? parseInt(defaultMetric.trim(), 10) : null,
      });
      await reload();
      setOverviewEditing(false);
    } catch (err) {
      setOverviewError(caughtMessage(err, t("page.saveParametersFailed")));
    } finally {
      setOverviewSaving(false);
    }
  };

  // ==========================================================================
  // Default Information save
  // ==========================================================================

  const startEditDI = () => {
    if (!config) return;
    setDiEnabled(config.default_information.enabled);
    setDiAlways(config.default_information.always);
    setDiMetric(config.default_information.metric != null ? String(config.default_information.metric) : "");
    setDiMetricType(config.default_information.metric_type != null ? String(config.default_information.metric_type) : "");
    setDiRouteMap(config.default_information.route_map || "");
    setDiError(null);
    setDiEditing(true);
  };

  const saveDI = async () => {
    if (!config) return;
    try {
      setDiSaving(true);
      setDiError(null);
      await service.updateDefaultInformation(config.default_information, {
        enabled: diEnabled,
        always: diAlways,
        metric: diMetric.trim() ? parseInt(diMetric.trim(), 10) : null,
        metric_type: diMetricType ? parseInt(diMetricType, 10) : null,
        route_map: diRouteMap || null,
      });
      await reload();
      setDiEditing(false);
    } catch (err) {
      setDiError(caughtMessage(err, t("page.saveDefaultInfoFailed")));
    } finally {
      setDiSaving(false);
    }
  };

  // ==========================================================================
  // Advanced save
  // ==========================================================================

  const startEditAdvanced = () => {
    if (!config) return;
    setSpfDelay(config.timers_throttle_spf.delay != null ? String(config.timers_throttle_spf.delay) : "");
    setSpfInitial(config.timers_throttle_spf.initial_holdtime != null ? String(config.timers_throttle_spf.initial_holdtime) : "");
    setSpfMax(config.timers_throttle_spf.max_holdtime != null ? String(config.timers_throttle_spf.max_holdtime) : "");
    setDistGlobal(config.distance.global_value != null ? String(config.distance.global_value) : "");
    setDistExternal(config.distance.ospf.external != null ? String(config.distance.ospf.external) : "");
    setDistInterArea(config.distance.ospf.inter_area != null ? String(config.distance.ospf.inter_area) : "");
    setDistIntraArea(config.distance.ospf.intra_area != null ? String(config.distance.ospf.intra_area) : "");
    setMaxMetricAdmin(config.max_metric_router_lsa.administrative);
    setMaxMetricShutdown(config.max_metric_router_lsa.on_shutdown != null ? String(config.max_metric_router_lsa.on_shutdown) : "");
    setMaxMetricStartup(config.max_metric_router_lsa.on_startup != null ? String(config.max_metric_router_lsa.on_startup) : "");
    setGrEnabled(config.graceful_restart.enabled);
    setGrPeriod(config.graceful_restart.grace_period != null ? String(config.graceful_restart.grace_period) : "");
    setGrHelperEnable(config.graceful_restart.helper.enable);
    setGrHelperRouterIds([...(config.graceful_restart.helper.router_ids || [])]);
    setGrHelperRouterIdDraft("");
    setGrRouterIdError(null);
    setGrNoStrict(config.graceful_restart.helper.no_strict_lsa_checking);
    setGrPlannedOnly(config.graceful_restart.helper.planned_only);
    setGrSupportedGraceTime(
      config.graceful_restart.helper.supported_grace_time != null ? String(config.graceful_restart.helper.supported_grace_time) : "",
    );
    setMplsTeEnable(config.mpls_te.enable);
    setMplsTeRouterAddress(config.mpls_te.router_address || "");
    setAccessLists(config.access_lists.map((a) => ({ ...a, export: [...a.export] })));
    setNeighbors(config.neighbors.map((n) => ({ ...n })));
    setSummaryAddresses(config.summary_addresses.map((a) => ({ ...a })));
    setSegmentRouting({
      ...config.segment_routing,
      prefixes: (config.segment_routing.prefixes || []).map((p) => ({ ...p })),
    });
    setLdpSync(config.ldp_sync);
    setLdpSyncHolddown(config.ldp_sync_holddown != null ? String(config.ldp_sync_holddown) : "");
    setRefreshTimers(config.refresh_timers != null ? String(config.refresh_timers) : "");
    setAggregationTimer(config.aggregation_timer != null ? String(config.aggregation_timer) : "");
    setCapabilityOpaque(config.capability_opaque);
    setAdvancedEditing(true);
    setAdvancedError(null);
  };

  const intOrNull = (value: string) => (value.trim() ? parseInt(value.trim(), 10) : null);

  // A row the user added and never filled is dropped; a row with data and no name is an error.
  const dropBlank = <T,>(items: T[], blank: (item: T) => boolean) => items.filter((item) => !blank(item));

  const saveAdvanced = async () => {
    if (!config) return;
    const lists = {
      accessLists: dropBlank(accessLists, (a) => !a.acl.trim() && a.export.length === 0)
        .map((a) => ({ ...a, acl: a.acl.trim() })),
      neighbors: dropBlank(neighbors, (n) => !n.address.trim() && n.poll_interval == null && n.priority == null)
        .map((n) => ({ ...n, address: n.address.trim() })),
      summaryAddresses: dropBlank(summaryAddresses, (a) => !a.prefix.trim() && a.tag == null && !a.no_advertise)
        .map((a) => ({ ...a, prefix: a.prefix.trim() })),
      segmentRouting: {
        ...segmentRouting,
        prefixes: dropBlank(
          segmentRouting.prefixes || [],
          (p) => !p.prefix.trim() && p.index_value == null && !p.explicit_null && !p.no_php_flag,
        ).map((p) => ({ ...p, prefix: p.prefix.trim() })),
      },
    };
    const problem = ospfAdvancedProblem(lists);
    if (problem) {
      setAdvancedError(t(`advanced.${problem}`));
      return;
    }
    // A helper router ID typed but not added with "+" is saved too, or blocks the save.
    let helperRouterIds = grHelperRouterIds;
    if (grEnabled && grHelperEnable) {
      const pending = ospfRouterIdsWithDraft(grHelperRouterIds, grHelperRouterIdDraft);
      if (pending.problem) {
        setGrRouterIdError(t(`advanced.${pending.problem}`));
        return;
      }
      helperRouterIds = pending.ids;
    }
    try {
      setAdvancedSaving(true);
      setAdvancedError(null);
      await service.updateAdvanced(config, {
        timers: {
          delay: intOrNull(spfDelay),
          initial_holdtime: intOrNull(spfInitial),
          max_holdtime: intOrNull(spfMax),
        },
        distance: {
          global_value: intOrNull(distGlobal),
          ospf: {
            external: intOrNull(distExternal),
            inter_area: intOrNull(distInterArea),
            intra_area: intOrNull(distIntraArea),
          },
        },
        maxMetric: {
          administrative: maxMetricAdmin,
          on_shutdown: intOrNull(maxMetricShutdown),
          on_startup: intOrNull(maxMetricStartup),
        },
        gracefulRestart: {
          enabled: grEnabled,
          grace_period: intOrNull(grPeriod),
          helper: {
            enable: grHelperEnable,
            router_ids: grHelperEnable ? helperRouterIds : [],
            no_strict_lsa_checking: grNoStrict,
            planned_only: grPlannedOnly,
            supported_grace_time: intOrNull(grSupportedGraceTime),
          },
        },
        mplsTe: {
          enable: mplsTeEnable,
          router_address: mplsTeRouterAddress.trim() || null,
        },
        misc: {
          ldp_sync: ldpSync,
          ldp_sync_holddown: intOrNull(ldpSyncHolddown),
          refresh_timers: intOrNull(refreshTimers),
          aggregation_timer: intOrNull(aggregationTimer),
          capability_opaque: capabilityOpaque,
        },
        ...lists,
      });
      await reload();
      setAdvancedEditing(false);
    } catch (err) {
      setAdvancedError(caughtMessage(err, t("page.saveAdvancedFailed")));
      // The prefix-SID flag commit may have landed before the rest failed; diff the next Save against the device.
      await reload();
    } finally {
      setAdvancedSaving(false);
    }
  };

  // ==========================================================================
  // Render
  // ==========================================================================

  if (loading && !config) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (error && !config) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive">{error}</p>
        <Button variant="outline" onClick={() => loadData()}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className={scoped ? "flex flex-col" : "flex flex-col h-full"}>
        {/* Header */}
        <div className={scoped ? "pb-4 border-b border-border" : "p-6 pb-4 border-b border-border"}>
          <div className={scoped ? "flex items-center justify-end" : "flex items-center justify-between mb-4"}>
            {/* A host has its own title and refresh. */}
            {!scoped && (
              <div>
                <h1 className="text-2xl font-bold text-foreground">{t("page.title")}</h1>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("page.subtitle")}
                </p>
              </div>
            )}
            {/* In a host this row takes no room while it has nothing to show. */}
            <div className={scoped ? "flex items-center gap-2 mb-4 empty:hidden" : "flex items-center gap-2"}>
              {!hasWritePermission && (
                <Badge variant="secondary">{tc("readOnly")}</Badge>
              )}
              {!scoped && (
                <Button variant="outline" size="sm" onClick={() => loadData(true)} disabled={loading}>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  {tc("refresh")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm whitespace-pre-wrap">
              {error}
            </div>
          )}

          {listErrors.length > 0 && (
            <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm space-y-1">
              {listErrors.map((message) => (
                <p key={message} className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  {message}
                </p>
              ))}
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Globe className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{areaCount}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.areas")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <Network className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{ifaceCount}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.interfaces")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <ArrowLeftRight className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{redistCount}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.redistributed")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-orange-500/10">
                    <Settings2 className="h-4 w-4 text-orange-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold font-mono text-base">
                      {config?.parameters.router_id || t("stats.auto")}
                    </p>
                    <p className="text-xs text-muted-foreground">{t("fields.routerId")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Tabs Content */}
        <div className={scoped ? "pt-4" : "flex-1 p-6 pt-4 overflow-auto"}>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="mb-4">
              <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
              <TabsTrigger value="areas">
                {t("tabs.areas")}
                {areaCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{areaCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="interfaces">
                {t("tabs.interfaces")}
                {ifaceCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{ifaceCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="redistribute">
                {t("tabs.redistribute")}
                {redistCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{redistCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="advanced">{t("tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* ============================================================ */}
            {/* Overview Tab */}
            {/* ============================================================ */}
            <TabsContent value="overview">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {scope ? scope.text.overviewDescription : t("overview.description")}
                </p>
                {hasWritePermission && (
                  !overviewEditing ? (
                    <div className="flex gap-2">
                      {config?.configured && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeletingOspf(true)} disabled={loading}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {t("overview.deleteOspf")}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={startEditOverview} disabled={loading}>
                        <Pencil className="h-4 w-4 mr-2" />
                        {t("overview.editParameters")}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setOverviewEditing(false); setOverviewError(null); }} disabled={overviewSaving}>
                        {tc("cancel")}
                      </Button>
                      <Button size="sm" onClick={saveOverview} disabled={overviewSaving}>
                        {overviewSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                        {tc("save")}
                      </Button>
                    </div>
                  )
                )}
              </div>

              {overviewError && (
                <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm whitespace-pre-wrap">
                  {overviewError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                {/* Parameters Card */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("overview.parameters")}</h3>
                    <div className="space-y-4">
                      <div>
                        <Label className="text-sm">{t("fields.routerId")}</Label>
                        <Input
                          value={overviewEditing ? routerId : (config?.parameters.router_id ?? "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setRouterId(e.target.value)}
                          placeholder={t("overview.routerIdPlaceholder")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("overview.abrType")}</Label>
                        <Select
                          value={(overviewEditing ? abrType : config?.parameters.abr_type) || NONE_SENTINEL}
                          onValueChange={(v) => setAbrType(v === NONE_SENTINEL ? "" : v)}
                          disabled={!overviewEditing}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={tc("default")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                            {(capabilities?.features?.parameters?.abr_types || []).map((abr) => (
                              <SelectItem key={abr} value={abr}>{abr}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-sm">{t("overview.maximumPaths")}</Label>
                        <Input
                          type="number"
                          value={overviewEditing ? maxPaths : (config?.maximum_paths != null ? String(config.maximum_paths) : "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setMaxPaths(e.target.value)}
                          placeholder={tc("default")}
                          min={1}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("overview.referenceBandwidth")}</Label>
                        <Input
                          type="number"
                          value={overviewEditing ? refBandwidth : (config?.auto_cost_reference_bandwidth != null ? String(config.auto_cost_reference_bandwidth) : "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setRefBandwidth(e.target.value)}
                          placeholder={t("overview.referenceBandwidthPlaceholder")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("overview.defaultMetric")}</Label>
                        <Input
                          type="number"
                          value={overviewEditing ? defaultMetric : (config?.default_metric != null ? String(config.default_metric) : "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setDefaultMetric(e.target.value)}
                          placeholder={tc("default")}
                          min={0}
                          max={16777214}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Options Card */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("fields.options")}</h3>
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="passive-default"
                          checked={overviewEditing ? passiveDefault : config?.passive_interface_default}
                          disabled={!overviewEditing}
                          onCheckedChange={(checked) => setPassiveDefault(!!checked)}
                        />
                        <Label htmlFor="passive-default">{t("overview.passiveInterfaceDefault")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="log-adj"
                          checked={overviewEditing ? logAdjChanges : config?.log_adjacency_changes === true}
                          disabled={!overviewEditing}
                          onCheckedChange={(checked) => setLogAdjChanges(!!checked)}
                        />
                        <Label htmlFor="log-adj">{t("overview.logAdjacencyChanges")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="log-adj-detail"
                          checked={overviewEditing ? logAdjChanges && logAdjDetail : config?.log_adjacency_changes_detail}
                          disabled={!overviewEditing || !logAdjChanges}
                          onCheckedChange={(checked) => setLogAdjDetail(!!checked)}
                        />
                        <Label htmlFor="log-adj-detail">{t("overview.logAdjacencyChangesDetail")}</Label>
                      </div>
                      {opaqueLsaSupported && (
                        <div className="flex items-center gap-3">
                          <Checkbox
                            id="opaque-lsa"
                            checked={overviewEditing ? opaqueLsa : config?.parameters.opaque_lsa}
                            disabled={!overviewEditing}
                            onCheckedChange={(checked) => setOpaqueLsa(!!checked)}
                          />
                          <Label htmlFor="opaque-lsa">{t("overview.opaqueLsa")}</Label>
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="rfc1583"
                          checked={overviewEditing ? rfc1583 : config?.parameters.rfc1583_compatibility}
                          disabled={!overviewEditing}
                          onCheckedChange={(checked) => setRfc1583(!!checked)}
                        />
                        <Label htmlFor="rfc1583">{t("overview.rfc1583")}</Label>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Default Information Card */}
                <Card className="col-span-2">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold">{t("overview.defaultInformation")}</h3>
                      {hasWritePermission && (
                        !diEditing ? (
                          <Button size="sm" variant="outline" onClick={startEditDI} disabled={loading}>
                            <Pencil className="h-4 w-4 mr-2" />
                            {tc("edit")}
                          </Button>
                        ) : (
                          <div className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => { setDiEditing(false); setDiError(null); }} disabled={diSaving}>
                              {tc("cancel")}
                            </Button>
                            <Button size="sm" onClick={saveDI} disabled={diSaving}>
                              {diSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                              {tc("save")}
                            </Button>
                          </div>
                        )
                      )}
                    </div>
                    <div className="grid grid-cols-5 gap-4 items-end">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="di-enabled"
                          checked={diEditing ? diEnabled : config?.default_information.enabled}
                          disabled={!diEditing}
                          onCheckedChange={(checked) => setDiEnabled(!!checked)}
                        />
                        <Label htmlFor="di-enabled">{tc("enabled")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="di-always"
                          checked={diEditing ? diAlways : config?.default_information.always}
                          disabled={!diEditing || !diEnabled}
                          onCheckedChange={(checked) => setDiAlways(!!checked)}
                        />
                        <Label htmlFor="di-always">{t("overview.always")}</Label>
                      </div>
                      <div>
                        <Label className="text-sm">{t("fields.metric")}</Label>
                        <Input
                          type="number"
                          value={diEditing ? diMetric : (config?.default_information.metric != null ? String(config.default_information.metric) : "")}
                          disabled={!diEditing || !diEnabled}
                          onChange={(e) => setDiMetric(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("fields.metricType")}</Label>
                        <Select
                          value={(diEditing ? diMetricType : (config?.default_information.metric_type != null ? String(config.default_information.metric_type) : "")) || NONE_SENTINEL}
                          onValueChange={(v) => setDiMetricType(v === NONE_SENTINEL ? "" : v)}
                          disabled={!diEditing || !diEnabled}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={tc("default")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                            {(capabilities?.features?.default_information?.metric_types || []).map((mt) => (
                              <SelectItem key={mt} value={mt}>{t("values.type", { type: mt })}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-sm">{t("fields.routeMap")}</Label>
                        <NamedListSelect
                          value={diEditing ? diRouteMap : (config?.default_information.route_map ?? "")}
                          names={routeMapNames}
                          onValueChange={setDiRouteMap}
                          disabled={!diEditing || !diEnabled}
                        />
                      </div>
                    </div>
                    {diError && (
                      <div className="mt-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm whitespace-pre-wrap">
                        {diError}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* ============================================================ */}
            {/* Areas Tab */}
            {/* ============================================================ */}
            <TabsContent value="areas">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <p className="text-sm text-muted-foreground">
                    {t("areas.description")}
                  </p>
                  {areaCount > 3 && (
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        value={areaSearch}
                        onChange={(e) => setAreaSearch(e.target.value)}
                        placeholder={t("areas.filterPlaceholder")}
                        className="pl-8 h-9 w-48"
                      />
                    </div>
                  )}
                </div>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => { setEditingArea(null); setAreaModalOpen(true); }} disabled={loading}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("fields.addArea")}
                  </Button>
                )}
              </div>

              {areaCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Globe className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("areas.emptyTitle")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("areas.emptyHint")}
                    </p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => { setEditingArea(null); setAreaModalOpen(true); }} disabled={loading}>
                        <Plus className="h-4 w-4 mr-2" />
                        {t("fields.addArea")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("fields.areaId")}</TableHead>
                          <TableHead>{t("areas.type")}</TableHead>
                          <TableHead>{t("fields.networks")}</TableHead>
                          <TableHead>{t("areas.ranges")}</TableHead>
                          <TableHead>{t("fields.authentication")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredAreas.map((area) => (
                          <TableRow key={area.area_id}>
                            <TableCell className="font-medium font-mono">{area.area_id}</TableCell>
                            <TableCell>
                              {area.area_type ? (
                                <Badge variant="outline">
                                  {area.area_type}
                                  {area.area_type_no_summary && " (no-summary)"}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">{tc("shown.normal")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {area.networks.length > 0 ? (
                                  area.networks.map((n) => (
                                    <Badge key={n} variant="secondary" className="font-mono text-xs">{n}</Badge>
                                  ))
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {area.ranges.length > 0 ? (
                                <Badge variant="secondary">{area.ranges.length}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {area.authentication ? (
                                <Badge variant="outline">{area.authentication}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.none")}</span>
                              )}
                            </TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={tc("edit")}
                                    disabled={loading}
                                    onClick={() => {
                                      setEditingArea(area);
                                      setAreaModalOpen(true);
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  {area.configured !== false && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      aria-label={tc("delete")}
                                      onClick={() => setDeletingArea(area.area_id)} disabled={loading}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Interfaces Tab */}
            {/* ============================================================ */}
            <TabsContent value="interfaces">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <p className="text-sm text-muted-foreground">
                    {t("interfaces.description")}
                  </p>
                  {ifaceCount > 3 && (
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        value={ifaceSearch}
                        onChange={(e) => setIfaceSearch(e.target.value)}
                        placeholder={t("interfaces.filterPlaceholder")}
                        className="pl-8 h-9 w-48"
                      />
                    </div>
                  )}
                </div>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => { setEditingIface(null); setIfaceModalOpen(true); }} disabled={loading}>
                    <Plus className="h-4 w-4 mr-2" />
                    {tc("addInterface")}
                  </Button>
                )}
              </div>

              {ifaceCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Network className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("interfaces.emptyTitle")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("interfaces.emptyHint")}
                    </p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => { setEditingIface(null); setIfaceModalOpen(true); }} disabled={loading}>
                        <Plus className="h-4 w-4 mr-2" />
                        {tc("addInterface")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("fields.interface")}</TableHead>
                          <TableHead>{t("fields.area")}</TableHead>
                          <TableHead>{t("fields.cost")}</TableHead>
                          <TableHead>{t("fields.priority")}</TableHead>
                          <TableHead>{t("fields.networkType")}</TableHead>
                          <TableHead>{t("fields.passive")}</TableHead>
                          <TableHead>{t("fields.bfd")}</TableHead>
                          <TableHead>{t("interfaces.auth")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredIfaces.map((iface) => (
                          <TableRow key={iface.name}>
                            <TableCell className="font-medium font-mono">{iface.name}</TableCell>
                            <TableCell>
                              {iface.area ? (
                                <Badge variant="secondary" className="font-mono">{iface.area}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.cost != null ? iface.cost : <span className="text-muted-foreground">{t("values.auto")}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.priority != null ? iface.priority : <span className="text-muted-foreground">{t("values.default")}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.network ? (
                                <Badge variant="outline">{iface.network}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.default")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.passive ? (
                                <Badge variant="secondary">{t("values.yes")}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.no")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.bfd ? (
                                <Badge variant="secondary">{t("values.yes")}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.no")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {ospfAuthMode(iface.authentication) ? (
                                <Badge variant="outline">{ospfAuthMode(iface.authentication)}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.none")}</span>
                              )}
                            </TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={tc("edit")}
                                    disabled={loading}
                                    onClick={() => {
                                      setEditingIface(iface);
                                      setIfaceModalOpen(true);
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={tc("delete")}
                                    onClick={() => setDeletingIface(iface.name)} disabled={loading}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Redistribute Tab */}
            {/* ============================================================ */}
            <TabsContent value="redistribute">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("redistribute.description")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => { setEditingRedist(null); setRedistModalOpen(true); }} disabled={loading}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("fields.addRedistribute")}
                  </Button>
                )}
              </div>

              {redistCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <ArrowLeftRight className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("redistribute.emptyTitle")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("redistribute.emptyHint")}
                    </p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => { setEditingRedist(null); setRedistModalOpen(true); }} disabled={loading}>
                        <Plus className="h-4 w-4 mr-2" />
                        {t("fields.addRedistribute")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("fields.protocol")}</TableHead>
                          <TableHead>{t("fields.metric")}</TableHead>
                          <TableHead>{t("fields.metricType")}</TableHead>
                          <TableHead>{t("fields.routeMap")}</TableHead>
                          <TableHead>{t("redistribute.table")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config?.redistribute.map((entry, idx) => (
                          <TableRow key={`${entry.protocol}-${entry.table || idx}`}>
                            <TableCell className="font-medium">{entry.protocol}</TableCell>
                            <TableCell>
                              {entry.metric ?? <span className="text-muted-foreground">{t("values.default")}</span>}
                            </TableCell>
                            <TableCell>
                              {entry.metric_type ? (
                                <Badge variant="outline">{t("values.type", { type: String(entry.metric_type) })}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.default")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {entry.route_map ? (
                                <Badge variant="secondary">{entry.route_map}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {entry.table ?? <span className="text-muted-foreground">-</span>}
                            </TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={tc("edit")}
                                    disabled={loading}
                                    onClick={() => {
                                      setEditingRedist(entry);
                                      setRedistModalOpen(true);
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={tc("delete")}
                                    onClick={() => setDeletingRedist(entry)} disabled={loading}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Advanced Tab */}
            {/* ============================================================ */}
            <TabsContent value="advanced">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("advanced.description")}
                </p>
                {hasWritePermission && (
                  !advancedEditing ? (
                    <Button size="sm" variant="outline" onClick={startEditAdvanced} disabled={loading}>
                      <Pencil className="h-4 w-4 mr-2" />
                      {t("advanced.editAdvanced")}
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setAdvancedEditing(false); setAdvancedError(null); setGrRouterIdError(null); }} disabled={advancedSaving}>
                        {tc("cancel")}
                      </Button>
                      <Button size="sm" onClick={saveAdvanced} disabled={advancedSaving}>
                        {advancedSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                        {tc("save")}
                      </Button>
                    </div>
                  )
                )}
              </div>

              {advancedError && (
                <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm whitespace-pre-wrap">
                  {advancedError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                {/* SPF Timers */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.spfThrottleTimers")}</h3>
                    <div className="space-y-4">
                      <div>
                        <Label className="text-sm">{t("advanced.delayMs")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? spfDelay : (config?.timers_throttle_spf.delay != null ? String(config.timers_throttle_spf.delay) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setSpfDelay(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.initialHoldtimeMs")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? spfInitial : (config?.timers_throttle_spf.initial_holdtime != null ? String(config.timers_throttle_spf.initial_holdtime) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setSpfInitial(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.maxHoldtimeMs")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? spfMax : (config?.timers_throttle_spf.max_holdtime != null ? String(config.timers_throttle_spf.max_holdtime) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setSpfMax(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Distance */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.administrativeDistance")}</h3>
                    <div className="space-y-4">
                      <div>
                        <Label className="text-sm">{t("advanced.globalDistance")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? distGlobal : (config?.distance.global_value != null ? String(config.distance.global_value) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistGlobal(e.target.value)}
                          placeholder="110"
                          min={1}
                          max={255}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.external")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? distExternal : (config?.distance.ospf.external != null ? String(config.distance.ospf.external) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistExternal(e.target.value)}
                          placeholder={tc("default")}
                          min={1}
                          max={255}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.interArea")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? distInterArea : (config?.distance.ospf.inter_area != null ? String(config.distance.ospf.inter_area) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistInterArea(e.target.value)}
                          placeholder={tc("default")}
                          min={1}
                          max={255}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.intraArea")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? distIntraArea : (config?.distance.ospf.intra_area != null ? String(config.distance.ospf.intra_area) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistIntraArea(e.target.value)}
                          placeholder={tc("default")}
                          min={1}
                          max={255}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Max Metric */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.maxMetricRouterLsa")}</h3>
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="max-metric-admin"
                          checked={advancedEditing ? maxMetricAdmin : config?.max_metric_router_lsa.administrative}
                          disabled={!advancedEditing}
                          onCheckedChange={(checked) => setMaxMetricAdmin(!!checked)}
                        />
                        <Label htmlFor="max-metric-admin">{t("advanced.administrative")}</Label>
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.onShutdown")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? maxMetricShutdown : (config?.max_metric_router_lsa.on_shutdown != null ? String(config.max_metric_router_lsa.on_shutdown) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setMaxMetricShutdown(e.target.value)}
                          placeholder={tc("disabled")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.onStartup")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? maxMetricStartup : (config?.max_metric_router_lsa.on_startup != null ? String(config.max_metric_router_lsa.on_startup) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setMaxMetricStartup(e.target.value)}
                          placeholder={tc("disabled")}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Graceful Restart */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.gracefulRestart")}</h3>
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="gr-enabled"
                          checked={advancedEditing ? grEnabled : config?.graceful_restart.enabled}
                          disabled={!advancedEditing}
                          onCheckedChange={(checked) => setGrEnabled(!!checked)}
                        />
                        <Label htmlFor="gr-enabled">{t("advanced.enableGracefulRestart")}</Label>
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.gracePeriod")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? grPeriod : (config?.graceful_restart.grace_period != null ? String(config.graceful_restart.grace_period) : "")}
                          disabled={!advancedEditing || !grEnabled}
                          onChange={(e) => setGrPeriod(e.target.value)}
                          placeholder={t("advanced.gracePeriodPlaceholder")}
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="gr-helper"
                          checked={advancedEditing ? grHelperEnable : config?.graceful_restart.helper.enable}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrHelperEnable(!!checked)}
                        />
                        <Label htmlFor="gr-helper">{t("advanced.enableHelper")}</Label>
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.helperRouterIds")}</Label>
                        <div className="space-y-2 mt-1">
                          {(advancedEditing ? grHelperRouterIds : (config?.graceful_restart.helper.router_ids || [])).map((id) => (
                            <div key={id} className="flex items-center gap-2">
                              <span className="text-sm font-mono">{id}</span>
                              {advancedEditing && grEnabled && grHelperEnable && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={tc("delete")}
                                  onClick={() => setGrHelperRouterIds((ids) => ids.filter((x) => x !== id))}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          ))}
                          {advancedEditing && grEnabled && grHelperEnable && (
                            <div className="flex items-center gap-2">
                              <Input
                                id="ospf-gr-helper-router-id"
                                value={grHelperRouterIdDraft}
                                onChange={(e) => { setGrHelperRouterIdDraft(e.target.value); setGrRouterIdError(null); }}
                                placeholder="192.0.2.1"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={tc("add")}
                                onClick={() => {
                                  const { ids, problem } = ospfRouterIdsWithDraft(grHelperRouterIds, grHelperRouterIdDraft);
                                  if (problem) {
                                    setGrRouterIdError(t(`advanced.${problem}`));
                                    return;
                                  }
                                  setGrHelperRouterIds(ids);
                                  setGrHelperRouterIdDraft("");
                                  setGrRouterIdError(null);
                                }}
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                          {advancedEditing && grEnabled && grHelperEnable && grRouterIdError && (
                            <p className="text-sm text-destructive">{grRouterIdError}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="gr-no-strict"
                          checked={advancedEditing ? grNoStrict : config?.graceful_restart.helper.no_strict_lsa_checking}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrNoStrict(!!checked)}
                        />
                        <Label htmlFor="gr-no-strict">{t("advanced.noStrictLsaChecking")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="gr-planned-only"
                          checked={advancedEditing ? grPlannedOnly : config?.graceful_restart.helper.planned_only}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrPlannedOnly(!!checked)}
                        />
                        <Label htmlFor="gr-planned-only">{t("advanced.plannedOnly")}</Label>
                      </div>
                      <div>
                        <Label htmlFor="gr-supported-grace-time" className="text-sm">{t("advanced.supportedGraceTime")}</Label>
                        <Input
                          id="gr-supported-grace-time"
                          type="number"
                          value={advancedEditing ? grSupportedGraceTime : (config?.graceful_restart.helper.supported_grace_time != null ? String(config.graceful_restart.helper.supported_grace_time) : "")}
                          disabled={!advancedEditing || !grEnabled}
                          onChange={(e) => setGrSupportedGraceTime(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* MPLS-TE */}
                {mplsTeSupported && (
                  <Card>
                    <CardContent className="p-6">
                      <h3 className="font-semibold mb-4">{t("advanced.mplsTe")}</h3>
                      <div className="space-y-4">
                        <div className="flex items-center gap-3">
                          <Checkbox
                            id="mpls-te-enable"
                            checked={advancedEditing ? mplsTeEnable : config?.mpls_te.enable}
                            disabled={!advancedEditing}
                            onCheckedChange={(checked) => setMplsTeEnable(!!checked)}
                          />
                          <Label htmlFor="mpls-te-enable">{tc("enabled")}</Label>
                        </div>
                        <div>
                          <Label htmlFor="mpls-te-router-address" className="text-sm">{t("advanced.routerAddress")}</Label>
                          <Input
                            id="mpls-te-router-address"
                            value={advancedEditing ? mplsTeRouterAddress : (config?.mpls_te.router_address ?? "")}
                            disabled={!advancedEditing}
                            onChange={(e) => setMplsTeRouterAddress(e.target.value)}
                            className="font-mono"
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                <OspfAdvancedLists
                  editing={advancedEditing}
                  accessLists={advancedEditing ? accessLists : config?.access_lists ?? []}
                  onAccessListsChange={setAccessLists}
                  neighbors={advancedEditing ? neighbors : config?.neighbors ?? []}
                  onNeighborsChange={setNeighbors}
                  summaryAddresses={advancedEditing ? summaryAddresses : config?.summary_addresses ?? []}
                  onSummaryAddressesChange={setSummaryAddresses}
                  segmentRouting={advancedEditing ? segmentRouting : config?.segment_routing ?? { prefixes: [] }}
                  onSegmentRoutingChange={setSegmentRouting}
                  accessListNames={accessListNames}
                  exportValues={capabilities?.features?.access_list?.export_values || []}
                  prefixFlags={capabilities?.features?.segment_routing?.prefix_flags || []}
                  segmentRoutingSupported={segmentRoutingSupported}
                />

                {/* Misc Advanced */}
                <Card className="col-span-2">
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.miscellaneous")}</h3>
                    <div className="grid grid-cols-4 gap-4">
                      {ldpSyncSupported && (
                        <>
                          <div className="flex items-end pb-1">
                            <div className="flex items-center gap-3">
                              <Checkbox
                                id="ldp-sync"
                                checked={advancedEditing ? ldpSync : config?.ldp_sync}
                                disabled={!advancedEditing}
                                onCheckedChange={(checked) => setLdpSync(!!checked)}
                              />
                              <Label htmlFor="ldp-sync">{t("interfaceModal.ldpSync")}</Label>
                            </div>
                          </div>
                          <div>
                            <Label htmlFor="ldp-sync-holddown" className="text-sm">{t("advanced.ldpSyncHolddown")}</Label>
                            <Input
                              id="ldp-sync-holddown"
                              type="number"
                              value={advancedEditing ? ldpSyncHolddown : (config?.ldp_sync_holddown != null ? String(config.ldp_sync_holddown) : "")}
                              disabled={!advancedEditing || !ldpSync}
                              onChange={(e) => setLdpSyncHolddown(e.target.value)}
                              placeholder={tc("default")}
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <Label className="text-sm">{t("advanced.refreshTimers")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? refreshTimers : (config?.refresh_timers != null ? String(config.refresh_timers) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setRefreshTimers(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">{t("advanced.aggregationTimer")}</Label>
                        <Input
                          type="number"
                          value={advancedEditing ? aggregationTimer : (config?.aggregation_timer != null ? String(config.aggregation_timer) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setAggregationTimer(e.target.value)}
                          placeholder={tc("default")}
                        />
                      </div>
                      {opaqueLsaSupported && (
                        <div className="flex items-end pb-1">
                          <div className="flex items-center gap-3">
                            <Checkbox
                              id="cap-opaque"
                              checked={advancedEditing ? capabilityOpaque : config?.capability_opaque}
                              disabled={!advancedEditing}
                              onCheckedChange={(checked) => setCapabilityOpaque(!!checked)}
                            />
                            <Label htmlFor="cap-opaque">{t("advanced.capabilityOpaque")}</Label>
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <OspfAreaModal
        open={areaModalOpen}
        onOpenChange={(open) => {
          setAreaModalOpen(open);
          // Cleared on close, not after the save: the open form keeps its row while the reload runs.
          if (!open) setEditingArea(null);
        }}
        onSubmit={editingArea ? handleUpdateArea : handleCreateArea}
        existingArea={editingArea}
        accessListNames={accessListNames}
        capabilities={capabilities}
        existingAreaIds={(config?.areas ?? []).filter((a) => a.configured !== false).map((a) => a.area_id)}
        areas={config?.areas ?? []}
        interfaces={config?.interfaces ?? []}
      />

      <OspfInterfaceModal
        open={ifaceModalOpen}
        onOpenChange={(open) => {
          setIfaceModalOpen(open);
          if (!open) setEditingIface(null);
        }}
        onSubmit={editingIface ? handleUpdateInterface : handleCreateInterface}
        existingInterface={editingIface}
        capabilities={capabilities}
        bfdProfileNames={bfdProfileNames}
        areas={config?.areas ?? []}
        interfaces={config?.interfaces ?? []}
        memberInterfaces={scope?.interfaces}
      />

      <OspfRedistributeModal
        open={redistModalOpen}
        onOpenChange={(open) => {
          setRedistModalOpen(open);
          if (!open) setEditingRedist(null);
        }}
        onSubmit={handleSubmitRedistribute}
        capabilities={capabilities}
        existingProtocols={config?.redistribute.map((r) => r.protocol) ?? []}
        existingEntry={editingRedist}
        routeMapNames={routeMapNames}
        tableIds={staticTableIds.filter(
          (id) => !(config?.redistribute ?? []).some((r) => r.protocol === "table" && r.table === id),
        )}
      />

      {deletingOspf && (
        <DeleteOspfModal
          open={deletingOspf}
          onOpenChange={(open) => !open && setDeletingOspf(false)}
          itemType=""
          itemName=""
          wholeProtocol
          wholeProtocolDescription={scope?.text.deleteDescription}
          onConfirm={handleDeleteOspf}
        />
      )}

      {deletingArea && (
        <DeleteOspfModal
          open={!!deletingArea}
          onOpenChange={(open) => !open && setDeletingArea(null)}
          itemType={t("delete.itemArea")}
          itemName={deletingArea}
          onConfirm={handleDeleteArea}
        />
      )}

      {deletingIface && (
        <DeleteOspfModal
          open={!!deletingIface}
          onOpenChange={(open) => !open && setDeletingIface(null)}
          itemType={t("delete.itemInterface")}
          itemName={deletingIface}
          onConfirm={handleDeleteInterface}
        />
      )}

      {deletingRedist && (
        <DeleteOspfModal
          open={!!deletingRedist}
          onOpenChange={(open) => !open && setDeletingRedist(null)}
          itemType={t("delete.itemRedistribute")}
          itemName={deletingRedist.protocol + (deletingRedist.table ? t("delete.tableSuffix", { table: String(deletingRedist.table) }) : "")}
          onConfirm={handleDeleteRedistribute}
        />
      )}
    </>
  );
}
