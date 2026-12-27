"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NONE_SENTINEL } from "@/lib/named-list-select-options";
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
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  ospfv3Service,
  type Ospfv3WriteService,
  Ospfv3Config,
  Ospfv3Capabilities,
  Ospfv3Area,
  Ospfv3Interface,
  Ospfv3Redistribute,
} from "@/lib/api/ospfv3";
import {
  ospfv3DefaultInformationProblem,
  ospfv3DeleteSubjectPresent,
  ospfv3DistanceProblem,
  ospfv3GracefulRestartProblem,
  ospfv3ParametersProblem,
  ospfv3ProblemArgs,
  ospfv3Range,
  ospfv3RouterIdsWithDraft,
  type Ospfv3DeleteSubject,
  type Ospfv3Problem,
} from "@/lib/api/ospfv3-save-ops";
import { parseWhole } from "@/lib/validators/number-range";
import { routeMapService } from "@/lib/api/route-map";
import { bfdService } from "@/lib/api/bfd";
import { accessListService } from "@/lib/api/access-list";
import { isRefused } from "@/lib/refused-reads";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { Ospfv3AreaModal } from "./Ospfv3AreaModal";
import { Ospfv3InterfaceModal } from "./Ospfv3InterfaceModal";
import { Ospfv3RedistributeModal } from "./Ospfv3RedistributeModal";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { useTranslations } from "next-intl";

/**
 * A host that shows this screen for its own copy of the OSPFv3 tree (a VRF).
 * The host owns the data, the write permission and the page header.
 */
interface Ospfv3Scope {
  /** Sends the saves below the host's node. */
  service: Ospfv3WriteService;
  config: Ospfv3Config;
  capabilities: Ospfv3Capabilities;
  canWrite: boolean;
  /** The only interfaces OSPFv3 can take here (a VRF's members). */
  interfaces: string[];
  /** The host's words where the page's own text says "global" or names the router. */
  text: { overviewDescription: string; deleteDescription: string };
  /** Re-reads the device; ``config`` then arrives as a new prop. */
  reload: () => Promise<void>;
}

export function Ospfv3Content({ scope }: { scope?: Ospfv3Scope }) {
  const t = useTranslations("ospfv3");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = scope ? scope.canWrite : canWrite(FeatureGroup.OSPFV3);
  const service: Ospfv3WriteService = scope?.service ?? ospfv3Service;
  const scopeConfig = scope?.config;
  const scoped = scope !== undefined;

  const [loadedConfig, setConfig] = useState<Ospfv3Config | null>(null);
  const [loadedCapabilities, setCapabilities] = useState<Ospfv3Capabilities | null>(null);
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

  // Search filters
  const [areaSearch, setAreaSearch] = useState("");
  const [ifaceSearch, setIfaceSearch] = useState("");

  // Area modal state
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [editingArea, setEditingArea] = useState<Ospfv3Area | null>(null);

  // Interface modal state
  const [ifaceModalOpen, setIfaceModalOpen] = useState(false);
  const [editingIface, setEditingIface] = useState<Ospfv3Interface | null>(null);

  // Redistribute modal state
  const [redistModalOpen, setRedistModalOpen] = useState(false);
  const [editingRedist, setEditingRedist] = useState<Ospfv3Redistribute | null>(null);
  // The modals seed their fields from props on mount; a new key on every open remounts them.
  const [modalKey, setModalKey] = useState(0);

  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<Ospfv3DeleteSubject | null>(null);

  // Overview edit state
  const [overviewEditing, setOverviewEditing] = useState(false);
  const [overviewSaving, setOverviewSaving] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [routerId, setRouterId] = useState("");
  const [logAdjChanges, setLogAdjChanges] = useState(false);
  const [logAdjDetail, setLogAdjDetail] = useState(false);
  const [refBandwidth, setRefBandwidth] = useState("");

  // Default information edit state
  const [diEditing, setDiEditing] = useState(false);
  const [diSaving, setDiSaving] = useState(false);
  const [diError, setDiError] = useState<string | null>(null);
  const [diEnabled, setDiEnabled] = useState(false);
  const [diAlways, setDiAlways] = useState(false);
  const [diMetric, setDiMetric] = useState("");
  const [diMetricType, setDiMetricType] = useState("");
  const [diRouteMap, setDiRouteMap] = useState("");

  // Advanced edit state
  const [advancedEditing, setAdvancedEditing] = useState(false);
  const [advancedSaving, setAdvancedSaving] = useState(false);
  const [advancedError, setAdvancedError] = useState<string | null>(null);
  const [distGlobal, setDistGlobal] = useState("");
  const [distExternal, setDistExternal] = useState("");
  const [distInterArea, setDistInterArea] = useState("");
  const [distIntraArea, setDistIntraArea] = useState("");
  const [grEnabled, setGrEnabled] = useState(false);
  const [grPeriod, setGrPeriod] = useState("");
  const [grHelperEnable, setGrHelperEnable] = useState(false);
  const [grHelperRouterIds, setGrHelperRouterIds] = useState<string[]>([]);
  const [grHelperRouterIdDraft, setGrHelperRouterIdDraft] = useState("");
  const [grHelperRouterIdError, setGrHelperRouterIdError] = useState<string | null>(null);
  const [grHelperLsaCheck, setGrHelperLsaCheck] = useState(false);
  const [grHelperPlannedOnly, setGrHelperPlannedOnly] = useState(false);
  const [grHelperGraceTime, setGrHelperGraceTime] = useState("");

  const loadData = useCallback(async (refresh = false) => {
    try {
      setLoading(true);
      setError(null);
      // A host passes its own config and capabilities; only the pick lists load here.
      if (!scoped) {
        const [configData, capData] = await Promise.all([
          ospfv3Service.getConfig(refresh),
          ospfv3Service.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capData);
      }

      // Picker names come from features with their own permissions. A 403
      // leaves the picker empty without a message; any other failure says so.
      const failed: string[] = [];
      const names = (load: Promise<string[]>, message: string) =>
        load.catch((err: unknown) => {
          if (!isRefused(err)) failed.push(message);
          return [] as string[];
        });
      const [rmNames, aclNames, bfdNames] = await Promise.all([
        names(routeMapService.getConfig().then((c) => c.route_maps.map((rm) => rm.name)), t("page.loadRouteMapsFailed")),
        names(accessListService.getConfig().then((c) => c.ipv6_lists.map((al) => al.number)), t("page.loadAccessListsFailed")),
        names(bfdService.getConfig().then((c) => c.profiles.map((p) => p.name)), t("page.loadBfdProfilesFailed")),
      ]);
      setRouteMapNames(rmNames);
      setAccessListNames(aclNames);
      setBfdProfileNames(bfdNames);
      setListErrors(failed);
    } catch (err) {
      setError(answeredMessage(err, t("page.loadFailed")));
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
    !areaSearch || a.area_id.includes(areaSearch)
  ) ?? [];

  const filteredIfaces = config?.interfaces.filter((i) =>
    !ifaceSearch || i.name.toLowerCase().includes(ifaceSearch.toLowerCase())
  ) ?? [];

  const problemText = (problem: Ospfv3Problem) => t(`validation.${problem.key}`, ospfv3ProblemArgs(problem));
  const rangeProps = (key: Parameters<typeof ospfv3Range>[1]) => {
    const range = ospfv3Range(capabilities, key);
    return { min: range?.min, max: range?.max };
  };

  // ==========================================================================
  // Area handlers
  // ==========================================================================

  const handleCreateArea = async (area: Ospfv3Area) => {
    await service.createArea(area);
    await reload();
  };

  const handleUpdateArea = async (area: Ospfv3Area) => {
    if (!editingArea) return;
    await service.updateArea(editingArea, area);
    await reload();
  };

  // ==========================================================================
  // Interface handlers
  // ==========================================================================

  const handleCreateInterface = async (iface: Ospfv3Interface) => {
    await service.createInterface(iface);
    await reload();
  };

  const handleUpdateInterface = async (iface: Ospfv3Interface) => {
    if (!editingIface) return;
    await service.updateInterface(editingIface, iface);
    await reload();
  };

  // ==========================================================================
  // Redistribute handlers
  // ==========================================================================

  const handleSubmitRedistribute = async (entry: Ospfv3Redistribute) => {
    if (editingRedist) {
      await service.updateRedistribute(editingRedist, entry);
    } else {
      await service.addRedistribute(entry);
    }
    await reload();
  };

  // ==========================================================================
  // Modal opens
  // ==========================================================================

  const openAreaModal = (area: Ospfv3Area | null) => {
    setEditingArea(area);
    setModalKey((k) => k + 1);
    setAreaModalOpen(true);
  };

  const openIfaceModal = (iface: Ospfv3Interface | null) => {
    setEditingIface(iface);
    setModalKey((k) => k + 1);
    setIfaceModalOpen(true);
  };

  const openRedistModal = (entry: Ospfv3Redistribute | null) => {
    setEditingRedist(entry);
    setModalKey((k) => k + 1);
    setRedistModalOpen(true);
  };

  // ==========================================================================
  // Page deletes
  // ==========================================================================

  const openDelete = (subject: Ospfv3DeleteSubject) => {
    if (!hasWritePermission) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

  /** Each named-object delete; the whole-protocol delete is its own branch below. */
  const DELETE_ACTIONS = {
    area: (name: string) => service.deleteArea(name),
    interface: (name: string) => service.deleteInterface(name),
    redistribute: (protocol: string) => service.removeRedistribute(protocol),
  };

  /** The confirm for a page delete; a refused commit keeps it open with the device error. */
  const pageConfirm = (subject: Ospfv3DeleteSubject): PageConfirmAction => {
    const shared = { failedMessage: tc("deleteFailed"), destructive: true, onSuccess: () => void reload() };
    if (subject.kind === "ospfv3") {
      return {
        ...shared,
        title: t("overview.deleteOspfv3"),
        description: scope ? scope.text.deleteDescription : t("delete.allDescription"),
        confirmLabel: t("overview.deleteOspfv3"),
        run: () => service.deleteOspfv3(),
      };
    }
    return {
      ...shared,
      title: t("delete.title", { type: subject.kind }),
      description: t.rich("delete.description", { type: subject.kind, name: subject.name, mono }),
      confirmLabel: t("delete.confirm", { type: subject.kind }),
      run: () => DELETE_ACTIONS[subject.kind](subject.name),
    };
  };

  // A refresh that drops the subject closes its confirm instead of offering a delete the device would refuse.
  const subjectPresent = !!config && !!confirmSubject && ospfv3DeleteSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ==========================================================================
  // Overview save
  // ==========================================================================

  const startEditOverview = () => {
    if (!config) return;
    setRouterId(config.parameters.router_id || "");
    setLogAdjChanges(config.log_adjacency_changes === true);
    setLogAdjDetail(config.log_adjacency_changes_detail);
    setRefBandwidth(config.auto_cost_reference_bandwidth != null ? String(config.auto_cost_reference_bandwidth) : "");
    setOverviewEditing(true);
    setOverviewError(null);
  };

  const saveOverview = async () => {
    if (!config) return;
    const draft = {
      router_id: routerId.trim() || null,
      log_adjacency_changes: logAdjChanges,
      log_adjacency_changes_detail: logAdjChanges && logAdjDetail,
      auto_cost_reference_bandwidth: parseWhole(refBandwidth),
    };
    const problem = ospfv3ParametersProblem(draft, capabilities);
    if (problem) {
      setOverviewError(problemText(problem));
      return;
    }
    try {
      setOverviewSaving(true);
      setOverviewError(null);
      await service.updateParameters(config, draft);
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
    setDiEditing(true);
    setDiError(null);
  };

  const saveDI = async () => {
    if (!config) return;
    const draft = {
      enabled: diEnabled,
      always: diAlways,
      metric: parseWhole(diMetric),
      metric_type: parseWhole(diMetricType),
      route_map: diRouteMap || null,
    };
    const problem = ospfv3DefaultInformationProblem(draft, capabilities);
    if (problem) {
      setDiError(problemText(problem));
      return;
    }
    try {
      setDiSaving(true);
      setDiError(null);
      await service.updateDefaultInformation(config.default_information, draft);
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
    setDistGlobal(config.distance.global_value != null ? String(config.distance.global_value) : "");
    setDistExternal(config.distance.ospfv3.external != null ? String(config.distance.ospfv3.external) : "");
    setDistInterArea(config.distance.ospfv3.inter_area != null ? String(config.distance.ospfv3.inter_area) : "");
    setDistIntraArea(config.distance.ospfv3.intra_area != null ? String(config.distance.ospfv3.intra_area) : "");
    setGrEnabled(config.graceful_restart.enabled);
    setGrPeriod(config.graceful_restart.grace_period != null ? String(config.graceful_restart.grace_period) : "");
    setGrHelperEnable(config.graceful_restart.helper.enable);
    setGrHelperRouterIds([...(config.graceful_restart.helper.router_ids || [])]);
    setGrHelperRouterIdDraft("");
    setGrHelperRouterIdError(null);
    setGrHelperLsaCheck(config.graceful_restart.helper.lsa_check_disable);
    setGrHelperPlannedOnly(config.graceful_restart.helper.planned_only);
    setGrHelperGraceTime(config.graceful_restart.helper.supported_grace_time != null ? String(config.graceful_restart.helper.supported_grace_time) : "");
    setAdvancedEditing(true);
    setAdvancedError(null);
  };

  const saveAdvanced = async () => {
    if (!config) return;
    // A helper router ID typed but not added is saved too, or blocks the save.
    let helperRouterIds = grHelperRouterIds;
    if (grEnabled && grHelperEnable) {
      const pending = ospfv3RouterIdsWithDraft(grHelperRouterIds, grHelperRouterIdDraft);
      if (pending.problem) {
        setGrHelperRouterIdError(problemText(pending.problem));
        setAdvancedError(problemText(pending.problem));
        return;
      }
      helperRouterIds = pending.ids;
    }
    const distance = {
      global_value: parseWhole(distGlobal),
      ospfv3: {
        external: parseWhole(distExternal),
        inter_area: parseWhole(distInterArea),
        intra_area: parseWhole(distIntraArea),
      },
    };
    const gracefulRestart = {
      enabled: grEnabled,
      grace_period: parseWhole(grPeriod),
      helper: {
        enable: grHelperEnable,
        router_ids: grHelperEnable ? helperRouterIds : [],
        lsa_check_disable: grHelperLsaCheck,
        planned_only: grHelperPlannedOnly,
        supported_grace_time: parseWhole(grHelperGraceTime),
      },
    };
    const problem = ospfv3DistanceProblem(distance, capabilities)
      ?? ospfv3GracefulRestartProblem(gracefulRestart, capabilities);
    if (problem) {
      setAdvancedError(problemText(problem));
      return;
    }
    try {
      setAdvancedSaving(true);
      setAdvancedError(null);
      await service.updateAdvanced(config, { distance, gracefulRestart });
      await reload();
      setAdvancedEditing(false);
    } catch (err) {
      setAdvancedError(caughtMessage(err, t("page.saveAdvancedFailed")));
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
        <FormErrorLine message={error} />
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
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {listErrors.length > 0 && (
            <div className="mb-4">
              <FormErrorLine message={listErrors.join("\n")} />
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
                          onClick={() => openDelete({ kind: "ospfv3" })} disabled={loading}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {t("overview.deleteOspfv3")}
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
                <div className="mb-4">
                  <FormErrorLine message={overviewError} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                {/* Parameters Card */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("overview.parameters")}</h3>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="ospfv3-router-id" className="text-sm">{t("fields.routerId")}</Label>
                        <Input
                          id="ospfv3-router-id"
                          value={overviewEditing ? routerId : (config?.parameters.router_id ?? "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setRouterId(e.target.value)}
                          placeholder={t("overview.routerIdPlaceholder")}
                        />
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-ref-bandwidth" className="text-sm">{t("overview.referenceBandwidth")}</Label>
                        <Input
                          id="ospfv3-ref-bandwidth"
                          type="number"
                          value={overviewEditing ? refBandwidth : (config?.auto_cost_reference_bandwidth != null ? String(config.auto_cost_reference_bandwidth) : "")}
                          disabled={!overviewEditing}
                          onChange={(e) => setRefBandwidth(e.target.value)}
                          {...rangeProps("reference_bandwidth")}
                          placeholder={t("overview.referenceBandwidthPlaceholder")}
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
                          id="ospfv3-log-adj"
                          checked={overviewEditing ? logAdjChanges : config?.log_adjacency_changes === true}
                          disabled={!overviewEditing}
                          onCheckedChange={(checked) => setLogAdjChanges(!!checked)}
                        />
                        <Label htmlFor="ospfv3-log-adj">{t("overview.logAdjacencyChanges")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-log-adj-detail"
                          checked={overviewEditing ? logAdjChanges && logAdjDetail : config?.log_adjacency_changes_detail}
                          disabled={!overviewEditing || !logAdjChanges}
                          onCheckedChange={(checked) => setLogAdjDetail(!!checked)}
                        />
                        <Label htmlFor="ospfv3-log-adj-detail">{t("overview.logAdjacencyChangesDetail")}</Label>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Default Information Card */}
                <Card className="col-span-2">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-semibold">{t("fields.defaultInformation")}</h3>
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

                    {diError && (
                      <div className="mb-4">
                        <FormErrorLine message={diError} />
                      </div>
                    )}

                    <div className="grid grid-cols-5 gap-4 items-end">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-di-enabled"
                          checked={diEditing ? diEnabled : config?.default_information.enabled}
                          disabled={!diEditing}
                          onCheckedChange={(checked) => setDiEnabled(!!checked)}
                        />
                        <Label htmlFor="ospfv3-di-enabled">{tc("enabled")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-di-always"
                          checked={diEditing ? diAlways : config?.default_information.always}
                          disabled={!diEditing || !diEnabled}
                          onCheckedChange={(checked) => setDiAlways(!!checked)}
                        />
                        <Label htmlFor="ospfv3-di-always">{t("overview.always")}</Label>
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-di-metric" className="text-sm">{t("fields.metric")}</Label>
                        <Input
                          id="ospfv3-di-metric"
                          type="number"
                          value={diEditing ? diMetric : (config?.default_information.metric != null ? String(config.default_information.metric) : "")}
                          disabled={!diEditing || !diEnabled}
                          onChange={(e) => setDiMetric(e.target.value)}
                          {...rangeProps("metric")}
                          placeholder={tc("default")}
                        />
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-di-metric-type" className="text-sm">{t("fields.metricType")}</Label>
                        <Select
                          value={(diEditing ? diMetricType : (config?.default_information.metric_type != null ? String(config.default_information.metric_type) : "")) || NONE_SENTINEL}
                          onValueChange={(v) => setDiMetricType(v === NONE_SENTINEL ? "" : v)}
                          disabled={!diEditing || !diEnabled}
                        >
                          <SelectTrigger id="ospfv3-di-metric-type">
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
                        <Label htmlFor="ospfv3-di-route-map" className="text-sm">{t("fields.routeMap")}</Label>
                        <NamedListSelect
                          id="ospfv3-di-route-map"
                          value={diEditing ? diRouteMap : (config?.default_information.route_map ?? "")}
                          names={routeMapNames}
                          disabled={!diEditing || !diEnabled}
                          onValueChange={setDiRouteMap}
                        />
                      </div>
                    </div>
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
                        aria-label={t("areas.filterPlaceholder")}
                        className="pl-8 h-9 w-48"
                      />
                    </div>
                  )}
                </div>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openAreaModal(null)} disabled={loading}>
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
                      <Button size="sm" onClick={() => openAreaModal(null)} disabled={loading}>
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
                          <TableHead>{t("fields.ranges")}</TableHead>
                          <TableHead>{t("fields.exportList")}</TableHead>
                          <TableHead>{t("fields.importList")}</TableHead>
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
                              {area.ranges.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {area.ranges.map((r) => (
                                    <Badge key={r.prefix} variant="secondary" className="font-mono text-xs">
                                      {r.prefix}
                                    </Badge>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {area.export_list ? (
                                <Badge variant="secondary">{area.export_list}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {area.import_list ? (
                                <Badge variant="secondary">{area.import_list}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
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
                                    onClick={() => openAreaModal(area)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  {/* No area node to delete when only an interface names the area. */}
                                  {area.configured !== false && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      aria-label={tc("delete")}
                                      onClick={() => openDelete({ kind: "area", name: area.area_id })} disabled={loading}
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
                        aria-label={t("interfaces.filterPlaceholder")}
                        className="pl-8 h-9 w-48"
                      />
                    </div>
                  )}
                </div>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openIfaceModal(null)} disabled={loading}>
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
                      <Button size="sm" onClick={() => openIfaceModal(null)} disabled={loading}>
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
                          <TableHead>{t("fields.instanceId")}</TableHead>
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
                                <Badge variant="secondary">
                                  {iface.bfd_profile ? iface.bfd_profile : t("values.yes")}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("values.no")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.instance_id != null ? iface.instance_id : <span className="text-muted-foreground">-</span>}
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
                                    onClick={() => openIfaceModal(iface)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={tc("delete")}
                                    onClick={() => openDelete({ kind: "interface", name: iface.name })} disabled={loading}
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
                  <Button size="sm" onClick={() => openRedistModal(null)} disabled={loading}>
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
                      <Button size="sm" onClick={() => openRedistModal(null)} disabled={loading}>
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
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config?.redistribute.map((entry) => (
                          <TableRow key={entry.protocol}>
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
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={tc("edit")}
                                    disabled={loading}
                                    onClick={() => openRedistModal(entry)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={tc("delete")}
                                    onClick={() => openDelete({ kind: "redistribute", name: entry.protocol })} disabled={loading}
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
                      <Button size="sm" variant="outline" onClick={() => { setAdvancedEditing(false); setAdvancedError(null); }} disabled={advancedSaving}>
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
                <div className="mb-4">
                  <FormErrorLine message={advancedError} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                {/* Distance */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("advanced.administrativeDistance")}</h3>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="ospfv3-dist-global" className="text-sm">{t("advanced.globalDistance")}</Label>
                        <Input
                          id="ospfv3-dist-global"
                          type="number"
                          value={advancedEditing ? distGlobal : (config?.distance.global_value != null ? String(config.distance.global_value) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistGlobal(e.target.value)}
                          placeholder="110"
                          {...rangeProps("distance")}
                        />
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-dist-external" className="text-sm">{t("advanced.external")}</Label>
                        <Input
                          id="ospfv3-dist-external"
                          type="number"
                          value={advancedEditing ? distExternal : (config?.distance.ospfv3.external != null ? String(config.distance.ospfv3.external) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistExternal(e.target.value)}
                          placeholder={tc("default")}
                          {...rangeProps("distance")}
                        />
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-dist-inter-area" className="text-sm">{t("advanced.interArea")}</Label>
                        <Input
                          id="ospfv3-dist-inter-area"
                          type="number"
                          value={advancedEditing ? distInterArea : (config?.distance.ospfv3.inter_area != null ? String(config.distance.ospfv3.inter_area) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistInterArea(e.target.value)}
                          placeholder={tc("default")}
                          {...rangeProps("distance")}
                        />
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-dist-intra-area" className="text-sm">{t("advanced.intraArea")}</Label>
                        <Input
                          id="ospfv3-dist-intra-area"
                          type="number"
                          value={advancedEditing ? distIntraArea : (config?.distance.ospfv3.intra_area != null ? String(config.distance.ospfv3.intra_area) : "")}
                          disabled={!advancedEditing}
                          onChange={(e) => setDistIntraArea(e.target.value)}
                          placeholder={tc("default")}
                          {...rangeProps("distance")}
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
                          id="ospfv3-gr-enabled"
                          checked={advancedEditing ? grEnabled : config?.graceful_restart.enabled}
                          disabled={!advancedEditing}
                          onCheckedChange={(checked) => setGrEnabled(!!checked)}
                        />
                        <Label htmlFor="ospfv3-gr-enabled">{t("advanced.enableGracefulRestart")}</Label>
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-gr-period" className="text-sm">{t("advanced.gracePeriod")}</Label>
                        <Input
                          id="ospfv3-gr-period"
                          type="number"
                          value={advancedEditing ? grPeriod : (config?.graceful_restart.grace_period != null ? String(config.graceful_restart.grace_period) : "")}
                          disabled={!advancedEditing || !grEnabled}
                          onChange={(e) => setGrPeriod(e.target.value)}
                          {...rangeProps("grace_period")}
                          placeholder={t("advanced.gracePeriodPlaceholder")}
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-gr-helper"
                          checked={advancedEditing ? grHelperEnable : config?.graceful_restart.helper.enable}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrHelperEnable(!!checked)}
                        />
                        <Label htmlFor="ospfv3-gr-helper">{t("advanced.enableHelper")}</Label>
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-gr-helper-router-id" className="text-sm">{t("advanced.helperRouterIds")}</Label>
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
                                id="ospfv3-gr-helper-router-id"
                                value={grHelperRouterIdDraft}
                                onChange={(e) => { setGrHelperRouterIdDraft(e.target.value); setGrHelperRouterIdError(null); }}
                                placeholder="192.0.2.1"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={tc("add")}
                                onClick={() => {
                                  const { ids, problem } = ospfv3RouterIdsWithDraft(grHelperRouterIds, grHelperRouterIdDraft);
                                  if (problem) {
                                    setGrHelperRouterIdError(problemText(problem));
                                    return;
                                  }
                                  setGrHelperRouterIds(ids);
                                  setGrHelperRouterIdDraft("");
                                  setGrHelperRouterIdError(null);
                                }}
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                          {advancedEditing && grHelperRouterIdError && (
                            <FormErrorLine message={grHelperRouterIdError} />
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-gr-lsa-check"
                          checked={advancedEditing ? grHelperLsaCheck : config?.graceful_restart.helper.lsa_check_disable}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrHelperLsaCheck(!!checked)}
                        />
                        <Label htmlFor="ospfv3-gr-lsa-check">{t("advanced.disableLsaCheck")}</Label>
                      </div>
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="ospfv3-gr-planned"
                          checked={advancedEditing ? grHelperPlannedOnly : config?.graceful_restart.helper.planned_only}
                          disabled={!advancedEditing || !grEnabled}
                          onCheckedChange={(checked) => setGrHelperPlannedOnly(!!checked)}
                        />
                        <Label htmlFor="ospfv3-gr-planned">{t("advanced.plannedOnly")}</Label>
                      </div>
                      <div>
                        <Label htmlFor="ospfv3-gr-grace-time" className="text-sm">{t("advanced.supportedGraceTime")}</Label>
                        <Input
                          id="ospfv3-gr-grace-time"
                          type="number"
                          value={advancedEditing ? grHelperGraceTime : (config?.graceful_restart.helper.supported_grace_time != null ? String(config.graceful_restart.helper.supported_grace_time) : "")}
                          disabled={!advancedEditing || !grEnabled}
                          onChange={(e) => setGrHelperGraceTime(e.target.value)}
                          {...rangeProps("supported_grace_time")}
                          placeholder={tc("default")}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <Ospfv3AreaModal
        key={`area-${modalKey}`}
        open={areaModalOpen}
        onOpenChange={setAreaModalOpen}
        onSubmit={editingArea ? handleUpdateArea : handleCreateArea}
        existingArea={editingArea}
        existingAreaIds={config?.areas.map((a) => a.area_id) ?? []}
        accessListNames={accessListNames}
        capabilities={capabilities}
      />

      <Ospfv3InterfaceModal
        key={`iface-${modalKey}`}
        open={ifaceModalOpen}
        onOpenChange={setIfaceModalOpen}
        onSubmit={editingIface ? handleUpdateInterface : handleCreateInterface}
        existingInterface={editingIface}
        capabilities={capabilities}
        bfdProfileNames={bfdProfileNames}
        areaIds={(config?.areas ?? []).map((a) => a.area_id)}
        configuredInterfaces={(config?.interfaces ?? []).map((i) => i.name)}
        memberInterfaces={scope?.interfaces}
      />

      <Ospfv3RedistributeModal
        key={`redist-${modalKey}`}
        open={redistModalOpen}
        onOpenChange={setRedistModalOpen}
        onSubmit={handleSubmitRedistribute}
        capabilities={capabilities}
        existingProtocols={config?.redistribute.map((r) => r.protocol) ?? []}
        existingEntry={editingRedist}
        routeMapNames={routeMapNames}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
