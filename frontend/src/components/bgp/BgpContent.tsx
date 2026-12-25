"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { bgpTabFromSearch } from "@/lib/query-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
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
  Users,
  Globe,
  Save,
  X,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  bgpService,
  BgpConfig,
  BgpCapabilities,
  BgpNeighbor,
  BgpPeerGroup,
  BgpAddressFamily,
  type BgpWriteService,
} from "@/lib/api/bgp";
import { EMPTY_POLICY_NAMES, type BgpPolicyNames } from "./BgpPeerAfFields";
import { vrfService, type VrfInstance } from "@/lib/api/vrf";
import { routeMapService } from "@/lib/api/route-map";
import { prefixListService } from "@/lib/api/prefix-list";
import { accessListService } from "@/lib/api/access-list";
import { asPathListService } from "@/lib/api/as-path-list";
import { bfdService } from "@/lib/api/bfd";
import { staticRoutesService } from "@/lib/api/static-routes";
import { BgpNeighborModal } from "./BgpNeighborModal";
import { BgpPeerGroupModal } from "./BgpPeerGroupModal";
import { BgpAfDistanceCard, BgpAfVpnCard } from "./BgpAfCards";
import { BgpEvpnCard, BgpLocalInstallCard } from "./BgpEvpnCard";
import { BgpInterfacesCard, BgpListenCard, BgpSrv6Card } from "./BgpOverviewCards";
import { bgpProblemText } from "./bgp-problem-text";
import {
  BGP_BESTPATH_FLAGS,
  BGP_PARAMETER_FLAGS,
  bgpBmpMirrorBufferProblem,
  bgpBmpTargetForm,
  bgpBmpTargetProblem,
  bgpDeleteProblem,
  bgpMaximumPathsForm,
  bgpMaximumPathsProblem,
  bgpNetworkProblem,
  bgpOverviewForm,
  bgpOverviewProblem,
  bgpParametersForm,
  bgpParametersProblem,
  bgpPathLimitProblem,
  bgpPeerGroupDeleteProblem,
  bgpRedistributeMetricProblem,
  BLANK_NETWORK,
  discardHolders,
  type BgpBmpTargetForm,
  type BgpNeighborDraft,
  type BgpNetworkForm,
  type BgpOverviewForm,
  type BgpParametersForm,
  type BgpPeerGroupDraft,
} from "@/lib/api/bgp-save-ops";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { afiNameKey, formatUnknownAfi } from "./afi-name";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { afiFamily, bgpRange, neighborSession, peerGroupMembersOf, type BgpRangeKey } from "@/lib/api/bgp-ranges";
import { canonicalPrefix, isFamilyPrefix } from "@/lib/validators/ip-address";
import { wholeText } from "@/lib/validators/number-range";

const DASH = <span className="text-muted-foreground">—</span>;

/** Address-family leaves the VPN card shows a control for. */
const VPN_LEAVES = ["export", "import", "label", "nexthop", "rd", "route-map", "route-map vrf", "route-target", "sid"];

/** The grouped numeric parameters: each leaf of the form with its label and served range. */
const TCP_KEEPALIVE_FIELDS = [
  ["idle", "content.params.tcpKeepalive.idle", "tcp_keepalive_idle"],
  ["interval", "content.params.tcpKeepalive.interval", "tcp_keepalive_interval"],
  ["probes", "content.params.tcpKeepalive.probes", "tcp_keepalive_probes"],
] as const;

const DAMPENING_FIELDS = [
  ["half_life", "content.params.dampening.half_life", "dampening_half_life"],
  ["re_use", "content.params.dampening.re_use", "dampening_re_use"],
  ["start_suppress_time", "content.params.dampening.start_suppress_time", "dampening_start_suppress_time"],
  ["max_suppress_time", "content.params.dampening.max_suppress_time", "dampening_max_suppress_time"],
] as const;

const DISTANCE_FIELDS = [
  ["external", "20"],
  ["internal", "200"],
  ["local", "200"],
] as const;

const BMP_FIELDS = [
  ["address", "content.address", null],
  ["port", "neighborModal.port", "port"],
  ["min_retry", "content.bmp.minRetry", "bmp_min_retry"],
  ["max_retry", "content.bmp.maxRetry", "bmp_max_retry"],
] as const satisfies readonly (readonly [keyof BgpBmpTargetForm, string, BgpRangeKey | null])[];

const NEW_BMP_TARGET: BgpBmpTargetForm = { name: "", address: "", port: "", min_retry: "", max_retry: "" };

/**
 * A host that shows this screen for its own copy of the BGP tree (a VRF).
 * The host owns the data, the write permission and the page header.
 */
export interface BgpScope {
  /** The VRF the host shows; `import vrf` does not offer it (importing itself is meaningless). */
  vrfName: string;
  /** Sends the saves below the host's node. */
  service: BgpWriteService;
  config: BgpConfig;
  capabilities: BgpCapabilities;
  canWrite: boolean;
  /** The host's words where the page's own text speaks of the router-wide BGP instance. */
  text: { overviewDescription: string; afDescription: string; deleteDescription: string };
  /** Re-reads the device; ``config`` then arrives as a new prop. */
  reload: () => Promise<void>;
}

export function BgpContent({ scope }: { scope?: BgpScope }) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = scope ? scope.canWrite : canWrite(FeatureGroup.BGP);
  const service: BgpWriteService = scope?.service ?? bgpService;
  const scopeConfig = scope?.config;
  const scoped = scope !== undefined;
  const [loadedConfig, setConfig] = useState<BgpConfig | null>(null);
  const [loadedCapabilities, setCapabilities] = useState<BgpCapabilities | null>(null);
  const config = scope ? scope.config : loadedConfig;
  const capabilities = scope ? scope.capabilities : loadedCapabilities;
  const ranges = capabilities?.ranges;
  const deleteProblem = bgpDeleteProblem(config?.dependent_vrfs, scoped);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Picker lists that failed to load for a reason other than a refused read.
  const [listErrors, setListErrors] = useState<string[]>([]);
  const searchParams = useSearchParams();
  // The tab query parameter belongs to the BGP page, not to a host's URL. The
  // user's pick holds until the URL names another tab.
  const urlTab = scoped ? null : bgpTabFromSearch((key) => searchParams.get(key));
  const [tabPick, setTabPick] = useState<{ tab: string; urlTab: string | null } | null>(null);
  const activeTab = tabPick && tabPick.urlTab === urlTab ? tabPick.tab : urlTab ?? "overview";

  // Modals. The subject stays set after close so the dialog keeps its text
  // while it animates out; modalKey remounts the modal on every open.
  const [modalKey, setModalKey] = useState(0);
  const [neighborModalOpen, setNeighborModalOpen] = useState(false);
  const [editingNeighbor, setEditingNeighbor] = useState<BgpNeighbor | null>(null);
  const [peerGroupModalOpen, setPeerGroupModalOpen] = useState(false);
  const [editingPeerGroup, setEditingPeerGroup] = useState<BgpPeerGroup | null>(null);

  // Overview edit state (null: the loaded values show).
  const [overviewForm, setOverviewForm] = useState<BgpOverviewForm | null>(null);
  const [overviewSaving, setOverviewSaving] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const overviewEditing = overviewForm !== null;

  // Address Family state
  // Only the user's pick is state; the shown AFI falls back to the first one.
  const [pickedAfi, setPickedAfi] = useState<string>("");
  const [afNetwork, setAfNetwork] = useState<BgpNetworkForm>(BLANK_NETWORK);
  // The user's path-limit edit of one configured network (null: the loaded values show).
  const [pathLimitEdit, setPathLimitEdit] = useState<{ afi: string; prefix: string; value: string } | null>(null);
  const [afRedistProto, setAfRedistProto] = useState("");
  const [afRedistRouteMap, setAfRedistRouteMap] = useState("");
  const [afRedistMetric, setAfRedistMetric] = useState("");
  const [afRedistTable, setAfRedistTable] = useState("");
  const [afAggPrefix, setAfAggPrefix] = useState("");
  const [afAggAsSet, setAfAggAsSet] = useState(false);
  const [afAggSummaryOnly, setAfAggSummaryOnly] = useState(false);
  const [afAggRouteMap, setAfAggRouteMap] = useState("");
  const [afSaving, setAfSaving] = useState(false);
  const [afError, setAfError] = useState<string | null>(null);
  // The user's maximum-paths edit, for the AFI it was typed in (null: the loaded values show).
  const [maxPathsEdit, setMaxPathsEdit] = useState<{ afi: string; ebgp: string; ibgp: string } | null>(null);

  // Route-map, BFD profile and static table names for dropdowns
  const [routeMapNames, setRouteMapNames] = useState<string[]>([]);
  const [policyNames, setPolicyNames] = useState<BgpPolicyNames>(EMPTY_POLICY_NAMES);
  const [bfdProfileNames, setBfdProfileNames] = useState<string[]>([]);
  const [staticTableIds, setStaticTableIds] = useState<string[]>([]);
  const [vrfInstances, setVrfInstances] = useState<VrfInstance[]>([]);

  // Parameters edit state (null: the loaded values show).
  const [paramsForm, setParamsForm] = useState<BgpParametersForm | null>(null);
  const [paramsSaving, setParamsSaving] = useState(false);
  const [paramsError, setParamsError] = useState<string | null>(null);
  const paramsEditing = paramsForm !== null;

  const [bmpError, setBmpError] = useState<string | null>(null);
  const [bmpSaving, setBmpSaving] = useState(false);
  const [bmpNew, setBmpNew] = useState<BgpBmpTargetForm>(NEW_BMP_TARGET);
  // The user's mirror buffer limit edit (null: the loaded value shows).
  const [bmpBufferEdit, setBmpBufferEdit] = useState<string | null>(null);
  const [bmpEdits, setBmpEdits] = useState<Record<string, Partial<BgpBmpTargetForm>>>({});
  // Page confirm. The action stays set after close so the dialog text does not change while it animates out.
  const [pageConfirm, setPageConfirm] = useState<PageConfirmAction | null>(null);
  const [pageConfirmOpen, setPageConfirmOpen] = useState(false);

  const fetchData = useCallback(async (refresh: boolean) => {
    // Picker names come from features with their own permissions. A 403
    // leaves the picker empty without a message; any other failure says so.
    const failed: string[] = [];
    const names = <T,>(load: Promise<T>, empty: T, message: string) =>
      load.catch((err: unknown) => {
        if (!isRefused(err)) failed.push(message);
        return empty;
      });
    // A host passes its own config and capabilities; only the pick lists load here.
    const own = scoped ? null : Promise.all([bgpService.getConfig(refresh), bgpService.getCapabilities()]);
    const [loaded, rmNames, bfdNames, tableIds, vrfs, prefixLists, accessLists, asPathLists] = await Promise.all([
      own,
      names(routeMapService.getConfig().then((c) => c.route_maps.map((rm) => rm.name)), [], t("content.loadRouteMapsFailed")),
      names(bfdService.getConfig().then((c) => c.profiles.map((p) => p.name)), [], t("content.loadBfdProfilesFailed")),
      names(
        staticRoutesService.getConfig().then((c) => c.routing_tables.map((rt) => String(rt.table_id))),
        [],
        t("content.loadStaticTablesFailed"),
      ),
      names(vrfService.getConfig().then((c) => c.instances), [] as VrfInstance[], t("content.loadVrfsFailed")),
      names(
        prefixListService.getConfig().then((c) => ({
          ipv4: c.ipv4_lists.map((pl) => pl.name),
          ipv6: c.ipv6_lists.map((pl) => pl.name),
        })),
        EMPTY_POLICY_NAMES.prefixLists,
        t("content.loadPrefixListsFailed"),
      ),
      names(
        accessListService.getConfig().then((c) => ({
          ipv4: c.ipv4_lists.map((al) => al.number),
          ipv6: c.ipv6_lists.map((al) => al.number),
        })),
        EMPTY_POLICY_NAMES.accessLists,
        t("content.loadAccessListsFailed"),
      ),
      names(asPathListService.getConfig().then((c) => c.as_path_lists.map((l) => l.name)), [], t("content.loadAsPathListsFailed")),
    ]);
    if (loaded) {
      setConfig(loaded[0]);
      setCapabilities(loaded[1]);
    }
    setRouteMapNames(rmNames);
    setPolicyNames({ routeMaps: rmNames, prefixLists, accessLists, asPathLists });
    setBfdProfileNames(bfdNames);
    setStaticTableIds(tableIds);
    setVrfInstances(vrfs);
    setListErrors(failed);
    setError(null);
  }, [t, scoped]);

  // A host's new config is a save or its own Refresh: the pick lists load again with it.
  useEffect(() => {
    fetchData(false)
      .catch((err) => setError(answeredMessage(err, t("content.loadFailed"))))
      .finally(() => setLoading(false));
  }, [fetchData, t, scopeConfig]);

  const retry = () => {
    setLoading(true);
    fetchData(true)
      .catch((err) => setError(answeredMessage(err, t("content.loadFailed"))))
      .finally(() => setLoading(false));
  };

  /** Re-reads the device after a save: the host's own read in a host. */
  const reload = async () => {
    if (scope) return scope.reload();
    setRefreshing(true);
    try {
      await fetchData(true);
    } catch (err) {
      setError(answeredMessage(err, t("content.loadFailed")));
    } finally {
      setRefreshing(false);
    }
  };

  const firstAfi = capabilities?.address_family_types.global[0];
  const selectedAfi = pickedAfi || firstAfi || "";

  /** A new AFI pick drops the picks and edits made for the previous one. */
  const handlePickAfi = (afi: string) => {
    setPickedAfi(afi);
    setAfRedistProto("");
    setAfRedistTable("");
    setMaxPathsEdit(null);
    setAfNetwork(BLANK_NETWORK);
    setPathLimitEdit(null);
  };

  const loadedBmpBuffer = wholeText(config?.bmp?.mirror_buffer_limit);
  const bmpBuffer = bmpBufferEdit ?? loadedBmpBuffer;

  // Stats
  const neighborCount = config?.neighbors.length ?? 0;
  const activeNeighbors = config?.neighbors.filter((n) => !n.shutdown).length ?? 0;
  const peerGroupCount = config?.peer_groups.length ?? 0;
  const afCount = config?.address_families.length ?? 0;

  /**
   * One section save: the save check's text, or the device error of a refused
   * commit, shows in the section's error line; `done` runs after the reload.
   */
  const runSave = async (
    section: { setSaving: (saving: boolean) => void; setError: (error: string | null) => void; failed: string },
    problem: Parameters<typeof bgpProblemText>[1] | null,
    run: () => Promise<unknown>,
    done?: () => void,
  ) => {
    if (problem) {
      section.setError(bgpProblemText(t, problem));
      return;
    }
    section.setSaving(true);
    section.setError(null);
    try {
      await run();
      await reload();
      done?.();
    } catch (err) {
      section.setError(caughtMessage(err, section.failed));
    } finally {
      section.setSaving(false);
    }
  };
  const afSection = (failed: string) => ({ setSaving: setAfSaving, setError: setAfError, failed });
  const bmpSection = { setSaving: setBmpSaving, setError: setBmpError, failed: t("content.saveFailed") };

  // ==========================================================================
  // Overview handlers
  // ==========================================================================

  const handleOverviewSave = () => {
    if (!config || !overviewForm) return;
    void runSave(
      { setSaving: setOverviewSaving, setError: setOverviewError, failed: t("content.saveOverviewFailed") },
      bgpOverviewProblem(overviewForm, ranges),
      () => service.saveOverview(config, overviewForm),
      () => setOverviewForm(null),
    );
  };

  const handleOverviewEdit = () => {
    if (!config) return;
    // Seed the draft from the loaded config when editing starts, so a later reload does not wipe it.
    setOverviewForm(bgpOverviewForm(config));
    setOverviewError(null);
  };

  const handleOverviewCancel = () => {
    setOverviewForm(null);
    setOverviewError(null);
  };

  const updateOverview = (patch: Partial<BgpOverviewForm>) => setOverviewForm((prev) => (prev ? { ...prev, ...patch } : prev));

  // ==========================================================================
  // Page confirm
  // ==========================================================================

  /**
   * Opens the page Cancel / Apply dialog for one change. `blocked` is a save check's text; it and a
   * refused commit keep the dialog open with the message. A committed change reloads the config before it closes.
   * `clearError` drops the error its section still shows from an earlier attempt once this change runs.
   */
  const confirmChange = ({
    commit,
    blocked,
    clearError,
    ...action
  }: Omit<PageConfirmAction, "run"> & { commit: () => Promise<unknown>; blocked?: string | null; clearError?: () => void }) => {
    setPageConfirm({
      ...action,
      run: async () => {
        clearError?.();
        if (blocked) throw new Error(blocked);
        try {
          await commit();
        } catch (err) {
          throw new Error(caughtMessage(err, action.failedMessage));
        }
        await reload();
      },
    });
    setPageConfirmOpen(true);
  };

  /** The dialog text of a change to one BMP target's settings. */
  const bmpChange = (target: string) => ({
    title: t("content.applyChange"),
    description: target,
    confirmLabel: tc("save"),
    failedMessage: t("content.saveFailed"),
    clearError: () => setBmpError(null),
  });

  /** The warning a delete shows when it removes discarded path attributes (#1952). */
  const discardWarning = (names: string[]) =>
    names.length > 0 ? (
      <span className="mt-2 block text-destructive">
        {t("discardDeleteWarning", { names: names.join(t("listSeparator")) })}
      </span>
    ) : null;
  const discarding = config ? discardHolders(config) : [];

  // ==========================================================================
  // Neighbor and peer-group handlers
  // ==========================================================================

  const openNeighborModal = (neighbor: BgpNeighbor | null) => {
    setEditingNeighbor(neighbor);
    setModalKey((key) => key + 1);
    setNeighborModalOpen(true);
  };

  const openPeerGroupModal = (group: BgpPeerGroup | null) => {
    setEditingPeerGroup(group);
    setModalKey((key) => key + 1);
    setPeerGroupModalOpen(true);
  };

  const handleSubmitNeighbor = async (draft: BgpNeighborDraft) => {
    await (editingNeighbor ? service.updateNeighbor(editingNeighbor, draft) : service.createNeighbor(draft));
    await reload();
  };

  const handleSubmitPeerGroup = async (draft: BgpPeerGroupDraft) => {
    await (editingPeerGroup ? service.updatePeerGroup(editingPeerGroup, draft) : service.createPeerGroup(draft));
    await reload();
  };

  // ==========================================================================
  // Address Family handlers
  // ==========================================================================

  const currentAf: BgpAddressFamily | undefined = config?.address_families.find(
    (af) => af.afi === selectedAfi
  );
  const afLeaves = capabilities?.address_family_leaves?.global?.[selectedAfi] || [];
  const loadedMaxPaths = bgpMaximumPathsForm(currentAf);
  const loadedMaxEbgp = loadedMaxPaths.ebgp;
  const loadedMaxIbgp = loadedMaxPaths.ibgp;
  const maxPathsEdited = maxPathsEdit?.afi === selectedAfi ? maxPathsEdit : null;
  const afMaxEbgp = maxPathsEdited?.ebgp ?? loadedMaxEbgp;
  const afMaxIbgp = maxPathsEdited?.ibgp ?? loadedMaxIbgp;
  const editMaxPaths = (field: "ebgp" | "ibgp", value: string) =>
    setMaxPathsEdit({ afi: selectedAfi, ebgp: afMaxEbgp, ibgp: afMaxIbgp, [field]: value });
  const isL2vpnEvpn = selectedAfi === "l2vpn-evpn";
  const metricRange = bgpRange(ranges, "redistribute_metric");
  const pathLimitRange = bgpRange(ranges, "network_path_limit");

  const handleAddNetwork = () => {
    void runSave(
      afSection(t("content.addNetworkFailed")),
      bgpNetworkProblem(selectedAfi, afLeaves, currentAf?.networks || [], afNetwork, ranges),
      () => service.addNetwork(selectedAfi, afLeaves, afNetwork),
      () => setAfNetwork(BLANK_NETWORK),
    );
  };

  const handleSavePathLimit = () => {
    const network = currentAf?.networks.find((n) => n.prefix === pathLimitEdit?.prefix);
    if (!pathLimitEdit || !network) return;
    void runSave(
      afSection(t("content.saveFailed")),
      bgpPathLimitProblem(pathLimitEdit.value, ranges),
      () => service.saveNetworkPathLimit(selectedAfi, network, pathLimitEdit.value),
      () => setPathLimitEdit(null),
    );
  };

  const handleAddRedistribute = () => {
    if (!afRedistProto) return;
    void runSave(
      afSection(t("content.addRedistributeFailed")),
      bgpRedistributeMetricProblem(afRedistMetric, ranges),
      () => service.addRedistribute(selectedAfi, afRedistProto, afRedistRouteMap, afRedistMetric),
      () => {
        setAfRedistProto("");
        setAfRedistRouteMap("");
        setAfRedistMetric("");
      },
    );
  };

  const handleAddRedistributeTable = () => {
    if (!afRedistTable) return;
    void runSave(
      afSection(t("content.addRedistributeFailed")),
      bgpRedistributeMetricProblem(afRedistMetric, ranges),
      () => service.addRedistributeTable(selectedAfi, afRedistTable, afRedistRouteMap, afRedistMetric),
      () => {
        setAfRedistTable("");
        setAfRedistRouteMap("");
        setAfRedistMetric("");
      },
    );
  };

  const handleAddAggregate = () => {
    const prefix = afAggPrefix.trim();
    if (!prefix) return;
    const problem: Parameters<typeof bgpProblemText>[1] | null = !isFamilyPrefix(prefix, afiFamily(selectedAfi))
      ? { key: "content.prefixInvalid", values: { prefix, afi: selectedAfi } }
      : currentAf?.aggregate_addresses.some((a) => canonicalPrefix(a.prefix) === canonicalPrefix(prefix))
        ? { key: "content.aggregateExists", values: { prefix } }
        : null;
    void runSave(
      afSection(t("content.addAggregateFailed")),
      problem,
      () => service.addAggregateAddress(selectedAfi, { prefix, asSet: afAggAsSet, summaryOnly: afAggSummaryOnly, routeMap: afAggRouteMap }),
      () => {
        setAfAggPrefix("");
        setAfAggAsSet(false);
        setAfAggSummaryOnly(false);
        setAfAggRouteMap("");
      },
    );
  };

  const handleSaveMaximumPaths = () => {
    const form = { ebgp: afMaxEbgp, ibgp: afMaxIbgp };
    void runSave(
      afSection(t("content.saveFailed")),
      bgpMaximumPathsProblem(form, ranges),
      () => service.saveMaximumPaths(selectedAfi, currentAf, form),
      // Saved: the reloaded config shows.
      () => setMaxPathsEdit(null),
    );
  };

  // ==========================================================================
  // Parameters handlers
  // ==========================================================================

  const handleParamsEdit = () => {
    if (!config) return;
    setParamsForm(bgpParametersForm(config.parameters));
    setParamsError(null);
  };

  const handleParamsSave = () => {
    if (!config || !paramsForm) return;
    void runSave(
      { setSaving: setParamsSaving, setError: setParamsError, failed: t("content.saveParamsFailed") },
      bgpParametersProblem(config, paramsForm, ranges),
      () => service.saveParameters(config.parameters, paramsForm),
      () => setParamsForm(null),
    );
  };

  const handleParamsCancel = () => {
    setParamsForm(null);
    setParamsError(null);
  };

  const updateParams = (patch: Partial<BgpParametersForm>) => setParamsForm((prev) => (prev ? { ...prev, ...patch } : prev));
  /** The parameters the tab shows: the form while editing, else the loaded ones. */
  const params = paramsForm ?? (config ? bgpParametersForm(config.parameters) : null);

  /** A numeric parameter: an input while editing, else the loaded value or its default. */
  const numberParam = (
    id: string,
    label: string,
    value: string,
    rangeKey: BgpRangeKey,
    onChange: (value: string) => void,
    fallback?: string,
  ) => (
    <div key={id} className="space-y-2">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      {paramsEditing ? (
        <Input
          id={id}
          inputMode="numeric"
          value={value}
          disabled={paramsSaving}
          onChange={(e) => onChange(e.target.value)}
          placeholder={fallback ?? tc("rangePlaceholder", { ...bgpRange(ranges, rangeKey) })}
          className="h-9"
        />
      ) : (
        <p className="text-sm font-mono p-2 bg-muted rounded-md">
          {value || (
            <span className="text-muted-foreground">
              {fallback ? t("content.defaultValue", { value: fallback }) : tc("notSet")}
            </span>
          )}
        </p>
      )}
    </div>
  );

  // ==========================================================================
  // BMP handlers
  // ==========================================================================

  const bmpNames = (config?.bmp?.targets || []).map((target) => target.name);
  const dropBmpEdit = (name: string) =>
    setBmpEdits((prev) => {
      const next = { ...prev };
      delete next[name];
      return next;
    });

  const handleSaveBmpBuffer = () => {
    if (wholeText(bmpBuffer) === loadedBmpBuffer) return;
    void runSave(
      bmpSection,
      bgpBmpMirrorBufferProblem(bmpBuffer, ranges),
      () => service.saveBmpMirrorBufferLimit(config?.bmp?.mirror_buffer_limit ?? null, bmpBuffer),
      // Saved: the reloaded config shows.
      () => setBmpBufferEdit(null),
    );
  };

  const handleAddBmpTarget = () => {
    void runSave(
      bmpSection,
      bgpBmpTargetProblem(null, bmpNew, { ranges, configuredNames: bmpNames }),
      () => service.saveBmpTarget(null, bmpNew),
      () => setBmpNew(NEW_BMP_TARGET),
    );
  };

  // ==========================================================================
  // Helpers
  // ==========================================================================

  const formatAfi = (afi: string): string => {
    const key = afiNameKey(afi);
    if (key) return t(`content.afiNames.${key}`);
    return formatUnknownAfi(afi);
  };

  const networkHas = (leaf: string) => afLeaves.includes(`network ${leaf}`);
  const peerGroupMembers = peerGroupMembersOf(config?.neighbors ?? []);
  const afRedistributeAll = (selectedAfi === "ipv6-unicast"
    ? capabilities?.features.redistribute.protocols["ipv6-unicast"]
    : selectedAfi === "ipv4-unicast"
      ? capabilities?.features.redistribute.protocols["ipv4-unicast"]
      : []) || [];
  const redistributeProtocols = afRedistributeAll.filter((p) => !currentAf?.redistribute.some((r) => r.protocol === p));
  // The post-save reload leaves the page mounted; nothing else is committed until the new config shows.
  const writeBusy = refreshing || overviewSaving || afSaving || paramsSaving || bmpSaving;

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
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  const afBadges = (families: Record<string, unknown>) => (
    <div className="flex flex-wrap gap-1">
      {Object.keys(families).length > 0
        ? Object.keys(families).map((afi) => (
            <Badge key={afi} variant="outline" className="text-xs">
              {formatAfi(afi)}
            </Badge>
          ))
        : DASH}
    </div>
  );

  const statusBadge = (shutdown: boolean) =>
    shutdown ? (
      <Badge variant="secondary" className="bg-red-500/10 text-red-600">
        {t("content.shutdown")}
      </Badge>
    ) : (
      <Badge variant="secondary" className="bg-green-500/10 text-green-600">
        {t("content.active")}
      </Badge>
    );

  const overviewNumber = (
    id: string,
    label: string,
    field: "systemAs" | "keepalive" | "holdtime",
    rangeKey: BgpRangeKey,
    unset: string,
    fallback?: string,
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {overviewForm ? (
        <Input
          id={id}
          inputMode="numeric"
          value={overviewForm[field]}
          disabled={overviewSaving}
          onChange={(e) => updateOverview({ [field]: e.target.value })}
          placeholder={fallback ?? tc("rangePlaceholder", { ...bgpRange(ranges, rangeKey) })}
        />
      ) : (
        <p className="text-sm font-mono p-2 bg-muted rounded-md">
          {(config && bgpOverviewForm(config)[field]) || <span className="text-muted-foreground">{unset}</span>}
        </p>
      )}
    </div>
  );

  return (
    <>
      <div className={scoped ? "flex flex-col" : "flex flex-col h-full"}>
        {/* Header */}
        <div className={scoped ? "pb-4 border-b border-border" : "p-6 pb-4 border-b border-border"}>
          <div className={scoped ? "flex items-center justify-end" : "flex items-center justify-between mb-4"}>
            {/* A host has its own title and refresh. */}
            {!scoped && (
              <div>
                <h1 className="text-2xl font-bold text-foreground">BGP</h1>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("content.subtitle")}
                  {config?.system_as && (
                    <span className="ml-2 font-mono text-foreground">AS {config.system_as}</span>
                  )}
                </p>
              </div>
            )}
            {/* In a host this row takes no room while it has nothing to show. */}
            <div className={scoped ? "flex items-center gap-2 mb-4 empty:hidden" : "flex items-center gap-2"}>
              {!hasWritePermission && (
                <Badge variant="secondary">{tc("readOnly")}</Badge>
              )}
              {hasWritePermission && config?.configured && deleteProblem && (
                <p className="text-xs text-muted-foreground">{bgpProblemText(t, deleteProblem)}</p>
              )}
              {hasWritePermission && config?.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={deleteProblem !== null || writeBusy}
                  onClick={() =>
                    confirmChange({
                      title: t("content.deleteBgp.title"),
                      description: (
                        <>
                          {scope ? scope.text.deleteDescription : t("content.deleteBgp.description")}
                          {discardWarning(discarding)}
                        </>
                      ),
                      confirmLabel: t("content.deleteBgp.confirm"),
                      failedMessage: t("content.saveFailed"),
                      destructive: true,
                      commit: () => service.deleteBgp(),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("content.deleteBgp.title")}
                </Button>
              )}
              {!scoped && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void reload()}
                  disabled={refreshing}
                >
                  <RefreshCw className={`h-4 w-4 mr-2${refreshing ? " animate-spin" : ""}`} />
                  {tc("refresh")}
                </Button>
              )}
            </div>
          </div>

          <div className="mb-4 space-y-2 empty:hidden">
            <FormErrorLine message={error} />
            <FormErrorLine message={listErrors.join("\n")} />
          </div>

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            {([
              [Users, "bg-primary/10", "text-primary", neighborCount, t("content.neighbors")],
              [Network, "bg-green-500/10", "text-green-500", activeNeighbors, t("content.active")],
              [Users, "bg-blue-500/10", "text-blue-500", peerGroupCount, t("content.peerGroups")],
              [Globe, "bg-orange-500/10", "text-orange-500", afCount, t("content.addressFamilies")],
            ] as const).map(([Icon, background, colour, count, label]) => (
              <Card key={label}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className={`rounded-md p-2 ${background}`}>
                      <Icon className={`h-4 w-4 ${colour}`} />
                    </div>
                    <div>
                      <p className="text-2xl font-bold">{count}</p>
                      <p className="text-xs text-muted-foreground">{label}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        {/* Tabs Content */}
        <div className={scoped ? "pt-4" : "flex-1 p-6 pt-4 overflow-auto"}>
          <Tabs value={activeTab} onValueChange={(tab) => setTabPick({ tab, urlTab })}>
            <TabsList className="mb-4">
              <TabsTrigger value="overview">{t("content.overviewTab")}</TabsTrigger>
              <TabsTrigger value="neighbors">
                {t("content.neighbors")}
                {neighborCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{neighborCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="peer-groups">
                {t("content.peerGroups")}
                {peerGroupCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{peerGroupCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="address-families">
                {t("content.addressFamilies")}
                {afCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{afCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="parameters">{t("content.parametersTab")}</TabsTrigger>
              <TabsTrigger value="bmp">{t("content.bmpTab")}</TabsTrigger>
            </TabsList>

            {/* ============================================================ */}
            {/* Overview Tab */}
            {/* ============================================================ */}
            <TabsContent value="overview">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    {scope ? scope.text.overviewDescription : t("content.overview.description")}
                  </p>
                  {!hasWritePermission ? null : !overviewEditing ? (
                    <Button size="sm" variant="outline" onClick={handleOverviewEdit} disabled={writeBusy}>
                      <Pencil className="h-4 w-4 mr-2" />
                      {tc("edit")}
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={handleOverviewCancel} disabled={overviewSaving}>
                        <X className="h-4 w-4 mr-2" />
                        {tc("cancel")}
                      </Button>
                      <Button size="sm" onClick={handleOverviewSave} disabled={overviewSaving || refreshing}>
                        {overviewSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {tc("save")}
                      </Button>
                    </div>
                  )}
                </div>

                <FormErrorLine message={overviewError} />

                <Card>
                  <CardContent className="p-6">
                    <div className="grid grid-cols-2 gap-6">
                      {overviewNumber("bgp-overview-system-as", t("content.overview.systemAs"), "systemAs", "asn", t("content.overview.notConfigured"))}
                      <div className="space-y-2">
                        <Label htmlFor="bgp-overview-router-id">{t("content.overview.routerId")}</Label>
                        {overviewForm ? (
                          <Input
                            id="bgp-overview-router-id"
                            value={overviewForm.routerId}
                            disabled={overviewSaving}
                            onChange={(e) => updateOverview({ routerId: e.target.value })}
                            placeholder={t("eg", { value: "10.0.0.1" })}
                          />
                        ) : (
                          <p className="text-sm font-mono p-2 bg-muted rounded-md">
                            {config?.parameters.router_id || <span className="text-muted-foreground">{t("content.overview.autoDetect")}</span>}
                          </p>
                        )}
                      </div>
                      {overviewNumber(
                        "bgp-overview-keepalive", t("content.overview.keepalive"), "keepalive", "timers_keepalive",
                        t("content.defaultValue", { value: "60" }), "60",
                      )}
                      {overviewNumber(
                        "bgp-overview-holdtime", t("content.overview.holdTime"), "holdtime", "timers_holdtime",
                        t("content.defaultValue", { value: "180" }), "180",
                      )}
                    </div>
                  </CardContent>
                </Card>

                {config && (
                  <>
                    <BgpListenCard config={config} capabilities={capabilities} service={service} canEdit={hasWritePermission} onSaved={reload} />
                    {capabilities?.features.srv6?.supported && (
                      <BgpSrv6Card config={config} capabilities={capabilities} service={service} canEdit={hasWritePermission} onSaved={reload} />
                    )}
                    <BgpInterfacesCard config={config} capabilities={capabilities} service={service} canEdit={hasWritePermission} onSaved={reload} />
                  </>
                )}
              </div>
            </TabsContent>

            {/* ============================================================ */}
            {/* Neighbors Tab */}
            {/* ============================================================ */}
            <TabsContent value="neighbors">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("content.neighborsTab.description")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openNeighborModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.neighborsTab.add")}
                  </Button>
                )}
              </div>

              {neighborCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Users className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("content.neighborsTab.empty")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("content.neighborsTab.emptyHint")}
                    </p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => openNeighborModal(null)} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-2" />
                        {t("content.neighborsTab.add")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.address")}</TableHead>
                          <TableHead>{t("content.remoteAs")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("content.peerGroup")}</TableHead>
                          <TableHead>{t("content.bfd")}</TableHead>
                          <TableHead>{t("content.addressFamilies")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config?.neighbors.map((neighbor) => {
                          const session = neighborSession(neighbor);
                          return (
                          <TableRow key={neighbor.address}>
                            <TableCell className="font-medium font-mono">
                              {neighbor.address}
                            </TableCell>
                            <TableCell className="font-mono">{session.remoteAs || DASH}</TableCell>
                            <TableCell className="max-w-[200px] truncate">{neighbor.description || DASH}</TableCell>
                            <TableCell>{statusBadge(neighbor.shutdown)}</TableCell>
                            <TableCell>
                              {session.peerGroup ? <Badge variant="secondary">{session.peerGroup}</Badge> : DASH}
                            </TableCell>
                            <TableCell>
                              {neighbor.bfd.enabled ? <Badge variant="outline" className="text-xs">{t("content.bfd")}</Badge> : DASH}
                            </TableCell>
                            <TableCell>{afBadges(neighbor.address_families)}</TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    aria-label={tc("edit")}
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    disabled={writeBusy}
                                    onClick={() => openNeighborModal(neighbor)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    aria-label={tc("delete")}
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    disabled={writeBusy}
                                    onClick={() =>
                                      confirmChange({
                                        title: t("deleteNeighbor.title"),
                                        description: (
                                          <>
                                            {t.rich("deleteNeighbor.description", {
                                              address: neighbor.address,
                                              mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
                                            })}
                                            {discardWarning(discarding.filter((name) => name === neighbor.address))}
                                          </>
                                        ),
                                        confirmLabel: t("deleteNeighbor.confirm"),
                                        failedMessage: t("content.saveFailed"),
                                        destructive: true,
                                        commit: () => service.deleteNeighbor(neighbor.address),
                                      })
                                    }
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Peer Groups Tab */}
            {/* ============================================================ */}
            <TabsContent value="peer-groups">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("content.peerGroupsTab.description")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openPeerGroupModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("content.peerGroupsTab.add")}
                  </Button>
                )}
              </div>

              {peerGroupCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Users className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("content.peerGroupsTab.empty")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("content.peerGroupsTab.emptyHint")}
                    </p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => openPeerGroupModal(null)} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-2" />
                        {t("content.peerGroupsTab.add")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("content.remoteAs")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("content.bfd")}</TableHead>
                          <TableHead>{t("content.peerGroupsTab.members")}</TableHead>
                          <TableHead>{t("content.addressFamilies")}</TableHead>
                          {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config?.peer_groups.map((pg) => {
                          const memberCount = peerGroupMembers[pg.name]?.length ?? 0;
                          const listenProblem = bgpPeerGroupDeleteProblem(config, pg.name);
                          return (
                            <TableRow key={pg.name}>
                              <TableCell className="font-medium font-mono">{pg.name}</TableCell>
                              <TableCell className="font-mono">{pg.remote_as || DASH}</TableCell>
                              <TableCell className="max-w-[200px] truncate">{pg.description || DASH}</TableCell>
                              <TableCell>{statusBadge(pg.shutdown)}</TableCell>
                              <TableCell>
                                {pg.bfd.enabled ? <Badge variant="outline" className="text-xs">{t("content.bfd")}</Badge> : DASH}
                              </TableCell>
                              <TableCell>
                                {memberCount > 0 ? (
                                  <Badge variant="secondary">
                                    {t("content.peerGroupsTab.memberCount", { count: memberCount })}
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground">{tc("none")}</span>
                                )}
                              </TableCell>
                              <TableCell>{afBadges(pg.address_families)}</TableCell>
                              {hasWritePermission && (
                                <TableCell className="text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      aria-label={tc("edit")}
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      disabled={writeBusy}
                                      onClick={() => openPeerGroupModal(pg)}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      aria-label={tc("delete")}
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive"
                                      disabled={writeBusy}
                                      onClick={() =>
                                        confirmChange({
                                          title: t("deletePeerGroup.title"),
                                          description: (
                                            <>
                                              {t.rich("deletePeerGroup.description", {
                                                name: pg.name,
                                                mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
                                              })}
                                              {memberCount > 0 && (
                                                <>
                                                  {" "}
                                                  {t.rich("deletePeerGroup.membersWarning", {
                                                    count: memberCount,
                                                    b: (chunks) => <span className="font-semibold">{chunks}</span>,
                                                  })}
                                                </>
                                              )}
                                              {discardWarning(discarding.filter((name) => name === pg.name))}
                                            </>
                                          ),
                                          confirmLabel: t("deletePeerGroup.confirm"),
                                          failedMessage: t("content.saveFailed"),
                                          destructive: true,
                                          // A listen range names it: the router refuses the delete.
                                          blocked: listenProblem ? bgpProblemText(t, listenProblem) : null,
                                          commit: () => service.deletePeerGroup(pg.name),
                                        })
                                      }
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Address Families Tab */}
            {/* ============================================================ */}
            <TabsContent value="address-families">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    {scope ? scope.text.afDescription : t("content.af.description")}
                  </p>
                  <Select value={selectedAfi} onValueChange={handlePickAfi}>
                    <SelectTrigger className="w-[220px]" aria-label={t("content.af.selectPlaceholder")}>
                      <SelectValue placeholder={t("content.af.selectPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(capabilities?.address_family_types.global || []).map((afi) => (
                        <SelectItem key={afi} value={afi}>
                          {formatAfi(afi)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <FormErrorLine message={afError} />

                {selectedAfi && (
                  <div className="space-y-6">
                    {isL2vpnEvpn && (
                      <BgpEvpnCard
                        key={`evpn-${selectedAfi}`}
                        afi={selectedAfi}
                        af={currentAf}
                        service={service}
                        capabilities={capabilities}
                        routeMapNames={routeMapNames}
                        canEdit={hasWritePermission}
                        onSaved={reload}
                      />
                    )}

                    {afLeaves.includes("local-install") && capabilities?.features.flowspec_local_install?.supported && (
                      <BgpLocalInstallCard
                        key={`local-install-${selectedAfi}`}
                        afi={selectedAfi}
                        af={currentAf}
                        service={service}
                        capabilities={capabilities}
                        canEdit={hasWritePermission}
                        onSaved={reload}
                      />
                    )}

                    {/* Networks */}
                    {afLeaves.includes("network") && (
                    <Card>
                      <CardContent className="p-6">
                        <h3 className="text-sm font-medium mb-4">{t("content.af.networks")}</h3>
                        <p className="text-xs text-muted-foreground mb-4">
                          {t("content.af.networksHelp")}
                        </p>

                        {currentAf && currentAf.networks.length > 0 && (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t("content.prefix")}</TableHead>
                                {networkHas("route-map") && <TableHead>{t("content.routeMap")}</TableHead>}
                                {networkHas("backdoor") && <TableHead>{t("content.af.backdoor")}</TableHead>}
                                {networkHas("path-limit") && <TableHead>{t("content.af.pathLimit")}</TableHead>}
                                {networkHas("rd") && <TableHead>{t("content.af.evpn.rd")}</TableHead>}
                                {networkHas("label") && <TableHead>{t("content.af.label")}</TableHead>}
                                {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {currentAf.networks.map((net) => {
                                const limitEdit = pathLimitEdit?.afi === selectedAfi && pathLimitEdit.prefix === net.prefix ? pathLimitEdit : null;
                                return (
                                <TableRow key={net.prefix}>
                                  <TableCell className="font-mono">{net.prefix}</TableCell>
                                  {networkHas("route-map") && <TableCell>{net.route_map || DASH}</TableCell>}
                                  {networkHas("backdoor") && (
                                    <TableCell>
                                      {hasWritePermission ? (
                                        <Checkbox
                                          aria-label={t("content.af.backdoorOf", { prefix: net.prefix })}
                                          checked={net.backdoor}
                                          disabled={writeBusy}
                                          onCheckedChange={(c) =>
                                            confirmChange({
                                              title: t("content.applyChange"),
                                              description: t("content.af.backdoorOf", { prefix: net.prefix }),
                                              confirmLabel: tc("save"),
                                              failedMessage: t("content.saveFailed"),
                                              clearError: () => setAfError(null),
                                              commit: () => service.setNetworkBackdoor(selectedAfi, net.prefix, c === true),
                                            })
                                          }
                                        />
                                      ) : net.backdoor ? t("content.yes") : t("content.no")}
                                    </TableCell>
                                  )}
                                  {networkHas("path-limit") && (
                                    <TableCell className="font-mono">
                                      {limitEdit ? (
                                        <div className="flex items-center gap-1">
                                          <Input
                                            aria-label={t("content.af.pathLimitOf", { prefix: net.prefix })}
                                            inputMode="numeric"
                                            value={limitEdit.value}
                                            disabled={writeBusy}
                                            onChange={(e) => setPathLimitEdit({ ...limitEdit, value: e.target.value })}
                                            placeholder={tc("rangePlaceholder", { ...pathLimitRange })}
                                            className="h-8 w-[110px]"
                                          />
                                          <Button
                                            aria-label={tc("save")}
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8"
                                            disabled={writeBusy}
                                            onClick={handleSavePathLimit}
                                          >
                                            <Save className="h-4 w-4" />
                                          </Button>
                                          <Button
                                            aria-label={tc("cancel")}
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8"
                                            disabled={writeBusy}
                                            onClick={() => setPathLimitEdit(null)}
                                          >
                                            <X className="h-4 w-4" />
                                          </Button>
                                        </div>
                                      ) : (
                                        <div className="flex items-center gap-1">
                                          {net.path_limit != null ? net.path_limit : DASH}
                                          {hasWritePermission && (
                                            <Button
                                              aria-label={t("content.af.pathLimitOf", { prefix: net.prefix })}
                                              variant="ghost"
                                              size="icon"
                                              className="h-8 w-8"
                                              disabled={writeBusy}
                                              onClick={() => {
                                                setAfError(null);
                                                setPathLimitEdit({ afi: selectedAfi, prefix: net.prefix, value: wholeText(net.path_limit) });
                                              }}
                                            >
                                              <Pencil className="h-4 w-4" />
                                            </Button>
                                          )}
                                        </div>
                                      )}
                                    </TableCell>
                                  )}
                                  {networkHas("rd") && <TableCell className="font-mono">{net.rd || DASH}</TableCell>}
                                  {networkHas("label") && <TableCell className="font-mono">{net.label || DASH}</TableCell>}
                                  {hasWritePermission && (
                                    <TableCell className="text-right">
                                      <Button
                                        aria-label={tc("removeValue", { value: net.prefix })}
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                        onClick={() =>
                                          confirmChange({
                                            title: t("content.applyChange"),
                                            description: net.prefix,
                                            confirmLabel: tc("delete"),
                                            failedMessage: t("content.deleteNetworkFailed"),
                                            destructive: true,
                                            clearError: () => setAfError(null),
                                            commit: () => service.deleteNetwork(selectedAfi, net.prefix),
                                          })
                                        }
                                        disabled={writeBusy}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </TableCell>
                                  )}
                                </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        )}

                        {hasWritePermission && (
                          <div className="flex flex-wrap items-end gap-3 mt-4">
                            <div className="flex-1 min-w-[180px] space-y-1">
                              <Label htmlFor="bgp-af-network-prefix" className="text-xs">{t("content.prefix")}</Label>
                              <Input
                                id="bgp-af-network-prefix"
                                value={afNetwork.prefix}
                                disabled={writeBusy}
                                onChange={(e) => setAfNetwork({ ...afNetwork, prefix: e.target.value })}
                                placeholder={t("eg", { value: afiFamily(selectedAfi) === "ipv6" ? "2001:db8::/32" : "10.0.0.0/24" })}
                                className="h-9"
                              />
                            </div>
                            {networkHas("route-map") && (
                              <div className="flex-1 min-w-[180px] space-y-1">
                                <Label htmlFor="bgp-af-network-route-map" className="text-xs">{t("content.routeMapOptional")}</Label>
                                <NamedListSelect
                                  id="bgp-af-network-route-map"
                                  value={afNetwork.route_map}
                                  names={routeMapNames}
                                  disabled={writeBusy}
                                  onValueChange={(route_map) => setAfNetwork({ ...afNetwork, route_map })}
                                />
                              </div>
                            )}
                            {networkHas("path-limit") && (
                              <div className="w-[120px] space-y-1">
                                <Label htmlFor="bgp-af-network-path-limit" className="text-xs">{t("content.af.pathLimit")}</Label>
                                <Input
                                  id="bgp-af-network-path-limit"
                                  inputMode="numeric"
                                  value={afNetwork.path_limit}
                                  disabled={writeBusy}
                                  onChange={(e) => setAfNetwork({ ...afNetwork, path_limit: e.target.value })}
                                  placeholder={tc("rangePlaceholder", { ...pathLimitRange })}
                                  className="h-9"
                                />
                              </div>
                            )}
                            {networkHas("rd") && (
                              <div className="w-[150px] space-y-1">
                                <Label htmlFor="bgp-af-network-rd" className="text-xs">{t("content.af.evpn.rd")}</Label>
                                <Input
                                  id="bgp-af-network-rd"
                                  value={afNetwork.rd}
                                  disabled={writeBusy}
                                  onChange={(e) => setAfNetwork({ ...afNetwork, rd: e.target.value })}
                                  placeholder={t("eg", { value: "65001:100" })}
                                  className="h-9"
                                />
                              </div>
                            )}
                            {networkHas("label") && (
                              <div className="w-[150px] space-y-1">
                                <Label htmlFor="bgp-af-network-label" className="text-xs">{t("content.af.label")}</Label>
                                <Input
                                  id="bgp-af-network-label"
                                  inputMode="numeric"
                                  value={afNetwork.label}
                                  disabled={writeBusy}
                                  onChange={(e) => setAfNetwork({ ...afNetwork, label: e.target.value })}
                                  placeholder={tc("rangePlaceholder", { ...bgpRange(ranges, "label") })}
                                  className="h-9"
                                />
                              </div>
                            )}
                            {networkHas("backdoor") && (
                              <div className="flex items-center gap-1.5 pb-2">
                                <Checkbox
                                  id="bgp-af-network-backdoor"
                                  checked={afNetwork.backdoor}
                                  disabled={writeBusy}
                                  onCheckedChange={(c) => setAfNetwork({ ...afNetwork, backdoor: c === true })}
                                />
                                <Label htmlFor="bgp-af-network-backdoor" className="text-xs cursor-pointer">{t("content.af.backdoor")}</Label>
                              </div>
                            )}
                            <Button size="sm" onClick={handleAddNetwork} disabled={writeBusy || !afNetwork.prefix.trim()}>
                              {afSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
                              {tc("add")}
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                    )}

                    {/* Redistribute */}
                    {afRedistributeAll.length > 0 && (
                    <Card>
                      <CardContent className="p-6">
                        <h3 className="text-sm font-medium mb-4">{t("content.af.redistribute")}</h3>
                        <p className="text-xs text-muted-foreground mb-4">
                          {t("content.af.redistributeHelp")}
                        </p>

                        {currentAf && currentAf.redistribute.length > 0 && (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t("content.af.protocol")}</TableHead>
                                <TableHead>{t("content.routeMap")}</TableHead>
                                <TableHead>{t("content.af.metric")}</TableHead>
                                {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {currentAf.redistribute.map((rd) => {
                                const source = rd.protocol === "table" ? t("content.af.tableNumber", { table: rd.table ?? "" }) : rd.protocol;
                                return (
                                <TableRow key={`${rd.protocol}-${rd.table ?? ""}`}>
                                  <TableCell className="font-mono">{source}</TableCell>
                                  <TableCell>{rd.route_map || DASH}</TableCell>
                                  <TableCell className="font-mono">{rd.metric || DASH}</TableCell>
                                  {hasWritePermission && (
                                    <TableCell className="text-right">
                                      <Button
                                        aria-label={tc("removeValue", { value: source })}
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                        onClick={() =>
                                          confirmChange({
                                            title: t("content.applyChange"),
                                            description: source,
                                            confirmLabel: tc("delete"),
                                            failedMessage: t("content.deleteRedistributeFailed"),
                                            destructive: true,
                                            clearError: () => setAfError(null),
                                            commit: () => (rd.protocol === "table" && rd.table
                                              ? service.deleteRedistributeTable(selectedAfi, rd.table)
                                              : service.deleteRedistribute(selectedAfi, rd.protocol)),
                                          })
                                        }
                                        disabled={writeBusy}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </TableCell>
                                  )}
                                </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        )}

                        {hasWritePermission && (
                          <div className="flex items-end gap-3 mt-4">
                            <div className="w-[160px] space-y-1">
                              <Label htmlFor="bgp-af-redist-protocol" className="text-xs">{t("content.af.protocol")}</Label>
                              <Select value={afRedistProto} onValueChange={setAfRedistProto} disabled={writeBusy}>
                                <SelectTrigger id="bgp-af-redist-protocol" className="h-9">
                                  <SelectValue placeholder={t("content.af.selectEllipsis")} />
                                </SelectTrigger>
                                <SelectContent>
                                  {redistributeProtocols.map((p) => (
                                    <SelectItem key={p} value={p}>{p}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="flex-1 space-y-1">
                              <Label htmlFor="bgp-af-redist-route-map" className="text-xs">{t("content.routeMapOptional")}</Label>
                              <NamedListSelect
                                id="bgp-af-redist-route-map"
                                value={afRedistRouteMap}
                                names={routeMapNames}
                                disabled={writeBusy}
                                onValueChange={setAfRedistRouteMap}
                              />
                            </div>
                            <div className="w-[140px] space-y-1">
                              <Label htmlFor="bgp-af-redist-metric" className="text-xs">{t("content.af.metric")}</Label>
                              <Input
                                id="bgp-af-redist-metric"
                                inputMode="numeric"
                                value={afRedistMetric}
                                disabled={writeBusy}
                                onChange={(e) => setAfRedistMetric(e.target.value)}
                                placeholder={tc("rangePlaceholder", { ...metricRange })}
                                className="h-9"
                              />
                            </div>
                            <Button size="sm" onClick={handleAddRedistribute} disabled={writeBusy || !afRedistProto}>
                              {afSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
                              {tc("add")}
                            </Button>
                          </div>
                        )}
                        {hasWritePermission && (capabilities?.redistribute_table_afis || []).includes(selectedAfi) && (
                          <div className="flex items-end gap-3 mt-4">
                            <div className="w-[160px] space-y-1">
                              <Label htmlFor="bgp-af-redist-table" className="text-xs">{t("content.af.table")}</Label>
                              <NamedListSelect
                                id="bgp-af-redist-table"
                                value={afRedistTable}
                                names={staticTableIds.filter(
                                  (id) => !(currentAf?.redistribute ?? []).some((r) => r.protocol === "table" && wholeText(r.table) === wholeText(id)),
                                )}
                                disabled={writeBusy}
                                onValueChange={setAfRedistTable}
                              />
                            </div>
                            <Button size="sm" disabled={writeBusy || !afRedistTable} onClick={handleAddRedistributeTable}>
                              {tc("add")}
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                    )}

                    {/* Aggregate Addresses */}
                    {afLeaves.includes("aggregate-address") && (
                    <Card>
                      <CardContent className="p-6">
                        <h3 className="text-sm font-medium mb-4">{t("content.af.aggregate")}</h3>
                        <p className="text-xs text-muted-foreground mb-4">
                          {t("content.af.aggregateHelp")}
                        </p>

                        {currentAf && currentAf.aggregate_addresses.length > 0 && (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t("content.prefix")}</TableHead>
                                <TableHead>{t("content.af.asSet")}</TableHead>
                                <TableHead>{t("content.af.summaryOnly")}</TableHead>
                                <TableHead>{t("content.routeMap")}</TableHead>
                                {hasWritePermission && <TableHead className="text-right">{tc("actions")}</TableHead>}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {currentAf.aggregate_addresses.map((agg) => (
                                <TableRow key={agg.prefix}>
                                  <TableCell className="font-mono">{agg.prefix}</TableCell>
                                  <TableCell>{agg.as_set ? t("content.yes") : t("content.no")}</TableCell>
                                  <TableCell>{agg.summary_only ? t("content.yes") : t("content.no")}</TableCell>
                                  <TableCell>{agg.route_map || DASH}</TableCell>
                                  {hasWritePermission && (
                                    <TableCell className="text-right">
                                      <Button
                                        aria-label={tc("removeValue", { value: agg.prefix })}
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                        onClick={() =>
                                          confirmChange({
                                            title: t("content.applyChange"),
                                            description: agg.prefix,
                                            confirmLabel: tc("delete"),
                                            failedMessage: t("content.deleteAggregateFailed"),
                                            destructive: true,
                                            clearError: () => setAfError(null),
                                            commit: () => service.deleteAggregateAddress(selectedAfi, agg.prefix),
                                          })
                                        }
                                        disabled={writeBusy}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </TableCell>
                                  )}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}

                        {hasWritePermission && (
                          <div className="flex items-end gap-3 mt-4">
                            <div className="flex-1 space-y-1">
                              <Label htmlFor="bgp-af-agg-prefix" className="text-xs">{t("content.prefix")}</Label>
                              <Input
                                id="bgp-af-agg-prefix"
                                value={afAggPrefix}
                                disabled={writeBusy}
                                onChange={(e) => setAfAggPrefix(e.target.value)}
                                placeholder={t("eg", { value: afiFamily(selectedAfi) === "ipv6" ? "2001:db8::/32" : "10.0.0.0/8" })}
                                className="h-9"
                              />
                            </div>
                            <div className="flex-1 space-y-1">
                              <Label htmlFor="bgp-af-agg-route-map" className="text-xs">{t("content.routeMapOptional")}</Label>
                              <NamedListSelect
                                id="bgp-af-agg-route-map"
                                value={afAggRouteMap}
                                names={routeMapNames}
                                disabled={writeBusy}
                                onValueChange={setAfAggRouteMap}
                              />
                            </div>
                            <div className="flex items-center gap-3 pb-0.5">
                              <div className="flex items-center gap-1.5">
                                <Checkbox
                                  id="agg-as-set"
                                  checked={afAggAsSet}
                                  disabled={writeBusy}
                                  onCheckedChange={(c) => setAfAggAsSet(c === true)}
                                />
                                <Label htmlFor="agg-as-set" className="text-xs cursor-pointer">{t("content.af.asSet")}</Label>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Checkbox
                                  id="agg-summary"
                                  checked={afAggSummaryOnly}
                                  disabled={writeBusy}
                                  onCheckedChange={(c) => setAfAggSummaryOnly(c === true)}
                                />
                                <Label htmlFor="agg-summary" className="text-xs cursor-pointer">{t("content.af.summaryOnly")}</Label>
                              </div>
                            </div>
                            <Button size="sm" onClick={handleAddAggregate} disabled={writeBusy || !afAggPrefix.trim()}>
                              {afSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
                              {tc("add")}
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                    )}

                    {afLeaves.includes("distance") && (
                      <BgpAfDistanceCard
                        key={`distance-${selectedAfi}`}
                        afi={selectedAfi}
                        af={currentAf}
                        service={service}
                        capabilities={capabilities}
                        canEdit={hasWritePermission}
                        onSaved={reload}
                      />
                    )}

                    {VPN_LEAVES.some((leaf) => afLeaves.includes(leaf)) && (
                      <BgpAfVpnCard
                        key={`vpn-${selectedAfi}`}
                        afi={selectedAfi}
                        af={currentAf}
                        leaves={afLeaves}
                        routeMapNames={routeMapNames}
                        vrfs={scope ? vrfInstances.filter((vrf) => vrf.name !== scope.vrfName) : vrfInstances}
                        service={service}
                        capabilities={capabilities}
                        canEdit={hasWritePermission}
                        onSaved={reload}
                      />
                    )}

                    {/* Maximum Paths */}
                    {(capabilities?.maximum_paths_afis || []).includes(selectedAfi) && (
                      <Card>
                        <CardContent className="p-6">
                          <h3 className="text-sm font-medium mb-4">{t("content.af.maximumPaths")}</h3>
                          <div className="flex items-end gap-3">
                            {(["ebgp", "ibgp"] as const).map((field) => (
                              <div key={field} className="w-[160px] space-y-1">
                                <Label htmlFor={`bgp-af-max-paths-${field}`} className="text-xs">{t(`content.af.${field}`)}</Label>
                                <Input
                                  id={`bgp-af-max-paths-${field}`}
                                  type="text"
                                  inputMode="numeric"
                                  value={field === "ebgp" ? afMaxEbgp : afMaxIbgp}
                                  onChange={(e) => editMaxPaths(field, e.target.value)}
                                  placeholder={tc("rangePlaceholder", { ...bgpRange(ranges, "maximum_paths") })}
                                  className="h-9"
                                  disabled={writeBusy || !hasWritePermission}
                                />
                              </div>
                            ))}
                            {hasWritePermission && (
                              <Button
                                size="sm"
                                onClick={handleSaveMaximumPaths}
                                disabled={writeBusy || (
                                  wholeText(afMaxEbgp) === loadedMaxEbgp
                                  && wholeText(afMaxIbgp) === loadedMaxIbgp
                                )}
                              >
                                {afSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                                {tc("save")}
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* ============================================================ */}
            {/* Parameters Tab */}
            {/* ============================================================ */}
            <TabsContent value="parameters">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    {t("content.params.description")}
                  </p>
                  {!hasWritePermission ? null : !paramsEditing ? (
                    <Button size="sm" variant="outline" onClick={handleParamsEdit} disabled={writeBusy}>
                      <Pencil className="h-4 w-4 mr-2" />
                      {tc("edit")}
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={handleParamsCancel} disabled={paramsSaving}>
                        <X className="h-4 w-4 mr-2" />
                        {tc("cancel")}
                      </Button>
                      <Button size="sm" onClick={handleParamsSave} disabled={paramsSaving || refreshing}>
                        {paramsSaving ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        {tc("save")}
                      </Button>
                    </div>
                  )}
                </div>

                <FormErrorLine message={paramsError} />

                {params && (
                <fieldset disabled={paramsSaving} className="space-y-4">
                {/* General Settings */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.general")}</h3>
                    <div className="grid grid-cols-2 gap-4 mb-6">
                      <div className="space-y-2">
                        <Label htmlFor="bgp-param-cluster-id" className="text-xs">{t("content.params.clusterId")}</Label>
                        {paramsEditing ? (
                          <Input
                            id="bgp-param-cluster-id"
                            value={params.cluster_id}
                            onChange={(e) => updateParams({ cluster_id: e.target.value })}
                            placeholder={t("eg", { value: "10.0.0.1" })}
                            className="h-9"
                          />
                        ) : (
                          <p className="text-sm font-mono p-2 bg-muted rounded-md">
                            {params.cluster_id || <span className="text-muted-foreground">{tc("notSet")}</span>}
                          </p>
                        )}
                      </div>
                      {numberParam(
                        "bgp-param-local-pref", t("content.params.defaultLocalPref"), params.default_local_pref, "default_local_pref",
                        (default_local_pref) => updateParams({ default_local_pref }), "100",
                      )}
                      {numberParam(
                        "bgp-param-minimum-holdtime", t("content.params.minimumHoldtime"), params.minimum_holdtime, "minimum_holdtime",
                        (minimum_holdtime) => updateParams({ minimum_holdtime }),
                      )}
                      {capabilities?.features.labeled_unicast?.supported && (
                        <div className="space-y-2">
                          <Label htmlFor="bgp-param-labeled-unicast" className="text-xs">{t("content.params.labeledUnicast")}</Label>
                          {paramsEditing ? (
                            <NamedListSelect
                              id="bgp-param-labeled-unicast"
                              value={params.labeled_unicast}
                              names={capabilities.features.labeled_unicast.values || []}
                              disabled={paramsSaving}
                              onValueChange={(labeled_unicast) => updateParams({ labeled_unicast })}
                            />
                          ) : (
                            <p className="text-sm font-mono p-2 bg-muted rounded-md">
                              {params.labeled_unicast || <span className="text-muted-foreground">{tc("notSet")}</span>}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Boolean flags */}
                    <h4 className="text-xs font-medium text-muted-foreground mb-3">{t("content.params.behaviorFlags")}</h4>
                    <div className="space-y-3 rounded-lg border p-4">
                      {BGP_PARAMETER_FLAGS.map((key) => (
                        <div key={key} className="flex items-center space-x-3">
                          <Checkbox
                            id={`param-${key}`}
                            checked={params.flags[key]}
                            disabled={!paramsEditing || paramsSaving}
                            onCheckedChange={(c) => updateParams({ flags: { ...params.flags, [key]: c === true } })}
                          />
                          <div className="flex-1">
                            <Label
                              htmlFor={`param-${key}`}
                              className={`cursor-pointer text-sm ${key === "shutdown" ? "text-destructive" : ""}`}
                            >
                              {t(`content.params.flags.${key}.label`)}
                            </Label>
                            <p className="text-xs text-muted-foreground">{t(`content.params.flags.${key}.desc`)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Bestpath Selection */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.bestpathTitle")}</h3>
                    <div className="space-y-3 rounded-lg border p-4">
                      {BGP_BESTPATH_FLAGS.map((key) => (
                        <div key={key} className="flex items-center space-x-3">
                          <Checkbox
                            id={`bp-${key}`}
                            checked={params.bestpath[key]}
                            disabled={!paramsEditing || paramsSaving}
                            onCheckedChange={(c) => updateParams({ bestpath: { ...params.bestpath, [key]: c === true } })}
                          />
                          <div className="flex-1">
                            <Label htmlFor={`bp-${key}`} className="cursor-pointer text-sm">{t(`content.params.bestpath.${key}.label`)}</Label>
                            <p className="text-xs text-muted-foreground">{t(`content.params.bestpath.${key}.desc`)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    {(capabilities?.features.bestpath_bandwidth?.supported
                      || capabilities?.features.bestpath_med?.supported) && (
                      <div className="grid grid-cols-2 gap-4 mt-4">
                        {capabilities?.features.bestpath_bandwidth?.supported && (
                          <div className="space-y-2">
                            <Label htmlFor="bgp-param-bestpath-bandwidth" className="text-xs">{t("content.params.bestpath.bandwidth.label")}</Label>
                            {paramsEditing ? (
                              <NamedListSelect
                                id="bgp-param-bestpath-bandwidth"
                                value={params.bestpath.bandwidth}
                                names={capabilities.features.bestpath_bandwidth.values || []}
                                disabled={paramsSaving}
                                onValueChange={(bandwidth) => updateParams({ bestpath: { ...params.bestpath, bandwidth } })}
                              />
                            ) : (
                              <p className="text-sm font-mono p-2 bg-muted rounded-md">
                                {params.bestpath.bandwidth || <span className="text-muted-foreground">{tc("notSet")}</span>}
                              </p>
                            )}
                          </div>
                        )}
                        {capabilities?.features.bestpath_med?.supported && (
                          <div className="space-y-2">
                            <p className="text-xs font-medium">{t("content.params.bestpath.med.label")}</p>
                            <div className="space-y-2 rounded-lg border p-4">
                              {(capabilities.features.bestpath_med.values || []).map((value) => (
                                <div key={value} className="flex items-center space-x-3">
                                  <Checkbox
                                    id={`bp-med-${value}`}
                                    checked={params.bestpath.med.includes(value)}
                                    disabled={!paramsEditing || paramsSaving}
                                    onCheckedChange={(c) =>
                                      updateParams({
                                        bestpath: {
                                          ...params.bestpath,
                                          med: c === true
                                            ? [...params.bestpath.med.filter((item) => item !== value), value]
                                            : params.bestpath.med.filter((item) => item !== value),
                                        },
                                      })
                                    }
                                  />
                                  <Label htmlFor={`bp-med-${value}`} className="cursor-pointer text-sm">{value}</Label>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.sessionTitle")}</h3>
                    <div className="grid grid-cols-2 gap-4">
                      {capabilities?.features.as_notation?.supported && (
                        <div className="space-y-2">
                          <Label htmlFor="bgp-param-as-notation" className="text-xs">{t("content.params.asNotation")}</Label>
                          {paramsEditing ? (
                            <NamedListSelect
                              id="bgp-param-as-notation"
                              value={params.as_notation}
                              names={capabilities.features.as_notation.values || []}
                              disabled={paramsSaving}
                              onValueChange={(as_notation) => updateParams({ as_notation })}
                            />
                          ) : (
                            <p className="text-sm font-mono p-2 bg-muted rounded-md">
                              {params.as_notation || <span className="text-muted-foreground">{tc("notSet")}</span>}
                            </p>
                          )}
                        </div>
                      )}
                      {capabilities?.features.input_queue_limit?.supported && numberParam(
                        "bgp-param-input-queue", t("content.params.inputQueueLimit"), params.input_queue_limit, "input_queue_limit",
                        (input_queue_limit) => updateParams({ input_queue_limit }),
                      )}
                      {capabilities?.features.output_queue_limit?.supported && numberParam(
                        "bgp-param-output-queue", t("content.params.outputQueueLimit"), params.output_queue_limit, "output_queue_limit",
                        (output_queue_limit) => updateParams({ output_queue_limit }),
                      )}
                      {capabilities?.features.update_delay?.supported && (
                        <>
                          {numberParam(
                            "bgp-param-update-delay-wait", t("content.params.updateDelayEstablishWait"), params.update_delay_establish_wait,
                            "update_delay_establish_wait", (update_delay_establish_wait) => updateParams({ update_delay_establish_wait }),
                          )}
                          {numberParam(
                            "bgp-param-update-delay-max", t("content.params.updateDelayMaxDelay"), params.update_delay_max_delay,
                            "update_delay_max_delay", (update_delay_max_delay) => updateParams({ update_delay_max_delay }),
                          )}
                        </>
                      )}
                      {numberParam(
                        "bgp-param-stalepath-time", t("content.params.stalepathTime"), params.stalepath_time, "graceful_restart_stalepath_time",
                        (stalepath_time) => updateParams({ stalepath_time }),
                      )}
                      {numberParam(
                        "bgp-param-cond-adv-timer", t("content.params.conditionalAdvertisementTimer"), params.conditional_advertisement_timer,
                        "conditional_advertisement_timer", (conditional_advertisement_timer) => updateParams({ conditional_advertisement_timer }),
                      )}
                    </div>
                    <h4 className="text-xs font-medium text-muted-foreground mt-6 mb-3">{t("content.params.tcpKeepalive.title")}</h4>
                    <div className="grid grid-cols-3 gap-4">
                      {TCP_KEEPALIVE_FIELDS.map(([key, label, rangeKey]) =>
                        numberParam(`bgp-param-tcp-keepalive-${key}`, t(label), params.tcp_keepalive[key], rangeKey, (value) =>
                          updateParams({ tcp_keepalive: { ...params.tcp_keepalive, [key]: value } }),
                        ),
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.dampening.title")}</h3>
                    <div className="grid grid-cols-4 gap-4">
                      {DAMPENING_FIELDS.map(([key, label, rangeKey]) =>
                        numberParam(`bgp-param-dampening-${key}`, t(label), params.dampening[key], rangeKey, (value) =>
                          updateParams({ dampening: { ...params.dampening, [key]: value } }),
                        ),
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.confederationTitle")}</h3>
                    <div className="grid grid-cols-2 gap-4">
                      {numberParam(
                        "bgp-param-confederation-id", t("content.params.confederationIdentifier"), params.confederation.identifier, "asn",
                        (identifier) => updateParams({ confederation: { ...params.confederation, identifier } }),
                      )}
                      {paramsEditing ? (
                        <MultiValueInput
                          id="bgp-param-confederation-peers"
                          label={t("content.params.confederationPeers")}
                          values={params.confederation.peers}
                          onChange={(peers) => updateParams({ confederation: { ...params.confederation, peers } })}
                          draft={params.confederation.peersInput}
                          onDraftChange={(peersInput) => updateParams({ confederation: { ...params.confederation, peersInput } })}
                          placeholder={tc("rangePlaceholder", { ...bgpRange(ranges, "asn") })}
                          addLabel={tc("addValue", { label: t("content.params.confederationPeers") })}
                          removeLabel={(value) => tc("removeValue", { value })}
                          disabled={paramsSaving}
                        />
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs font-medium">{t("content.params.confederationPeers")}</p>
                          <p className="text-sm font-mono p-2 bg-muted rounded-md">
                            {params.confederation.peers.length > 0
                              ? params.confederation.peers.join(t("listSeparator"))
                              : <span className="text-muted-foreground">{tc("notSet")}</span>}
                          </p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Administrative Distance */}
                <Card>
                  <CardContent className="p-6">
                    <h3 className="text-sm font-medium mb-4">{t("content.params.distanceTitle")}</h3>
                    <div className="grid grid-cols-3 gap-4">
                      {DISTANCE_FIELDS.map(([key, fallback]) =>
                        numberParam(`bgp-param-distance-${key}`, t(`content.params.distance.${key}`), params.distance[key], "distance", (value) =>
                          updateParams({ distance: { ...params.distance, [key]: value } }), fallback,
                        ),
                      )}
                    </div>
                    <div className="space-y-2 mt-4">
                      <p className="text-xs font-medium text-muted-foreground">{t("content.af.distancePrefixes")}</p>
                      {params.distance_prefixes.length === 0 && !paramsEditing && (
                        <p className="text-sm text-muted-foreground">{tc("notSet")}</p>
                      )}
                      {params.distance_prefixes.map((row, index) => {
                        const setRow = (patch: Partial<typeof row>) =>
                          updateParams({ distance_prefixes: params.distance_prefixes.map((other, i) => (i === index ? { ...other, ...patch } : other)) });
                        return (
                          // Index keys: the prefix is editable, a name key would remount the row while typing.
                          <div key={index} className="flex items-end gap-3">
                            <div className="flex-1 space-y-1">
                              <Label htmlFor={`bgp-param-distance-prefix-${index}`} className="text-xs">{t("content.prefix")}</Label>
                              <Input
                                id={`bgp-param-distance-prefix-${index}`}
                                value={row.prefix}
                                disabled={!paramsEditing}
                                onChange={(e) => setRow({ prefix: e.target.value })}
                                placeholder={t("eg", { value: "10.0.0.0/24" })}
                                className="h-9 font-mono"
                              />
                            </div>
                            <div className="w-[140px] space-y-1">
                              <Label htmlFor={`bgp-param-distance-prefix-${index}-distance`} className="text-xs">{t("content.af.distance")}</Label>
                              <Input
                                id={`bgp-param-distance-prefix-${index}-distance`}
                                inputMode="numeric"
                                value={row.distance}
                                disabled={!paramsEditing}
                                onChange={(e) => setRow({ distance: e.target.value })}
                                placeholder={tc("rangePlaceholder", { ...bgpRange(ranges, "distance") })}
                                className="h-9 font-mono"
                              />
                            </div>
                            {paramsEditing && (
                              <Button
                                type="button"
                                aria-label={tc("removeValue", { value: row.prefix || t("content.prefix") })}
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 text-destructive hover:text-destructive"
                                onClick={() => updateParams({ distance_prefixes: params.distance_prefixes.filter((_, i) => i !== index) })}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      {paramsEditing && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => updateParams({ distance_prefixes: [...params.distance_prefixes, { prefix: "", distance: "" }] })}
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          {t("content.af.addDistancePrefix")}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
                </fieldset>
                )}
              </div>
            </TabsContent>

            <TabsContent value="bmp">
              <div className="space-y-4">
                <FormErrorLine message={bmpError} />
                <div className="flex items-end gap-3">
                  <div className="w-[220px] space-y-1">
                    <Label htmlFor="bgp-bmp-buffer" className="text-xs">{t("content.bmp.mirrorBufferLimit")}</Label>
                    <Input
                      id="bgp-bmp-buffer"
                      inputMode="numeric"
                      value={bmpBuffer}
                      onChange={(e) => setBmpBufferEdit(e.target.value)}
                      placeholder={tc("rangePlaceholder", { ...bgpRange(ranges, "bmp_mirror_buffer_limit") })}
                      className="h-9"
                      disabled={!hasWritePermission || writeBusy}
                    />
                  </div>
                  {hasWritePermission && (
                    <Button size="sm" disabled={writeBusy} onClick={handleSaveBmpBuffer}>
                      {tc("save")}
                    </Button>
                  )}
                </div>
                {hasWritePermission && (
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-[140px] space-y-1">
                      <Label htmlFor="bgp-bmp-new-name" className="text-xs">{tc("name")}</Label>
                      <Input
                        id="bgp-bmp-new-name"
                        value={bmpNew.name}
                        disabled={writeBusy}
                        onChange={(e) => setBmpNew({ ...bmpNew, name: e.target.value })}
                        className="h-9"
                      />
                    </div>
                    {BMP_FIELDS.map(([key, label, rangeKey]) => (
                      <div key={key} className={rangeKey ? "w-[150px] space-y-1" : "w-[160px] space-y-1"}>
                        <Label htmlFor={`bgp-bmp-new-${key}`} className="text-xs">{t(label)}</Label>
                        <Input
                          id={`bgp-bmp-new-${key}`}
                          inputMode={rangeKey ? "numeric" : undefined}
                          value={bmpNew[key]}
                          disabled={writeBusy}
                          onChange={(e) => setBmpNew({ ...bmpNew, [key]: e.target.value })}
                          placeholder={rangeKey ? tc("rangePlaceholder", { ...bgpRange(ranges, rangeKey) }) : undefined}
                          className="h-9"
                        />
                      </div>
                    ))}
                    <Button size="sm" disabled={writeBusy || !bmpNew.name.trim()} onClick={handleAddBmpTarget}>
                      {tc("add")}
                    </Button>
                  </div>
                )}
                {(config?.bmp?.targets ?? []).length === 0 && (
                  <p className="text-sm text-muted-foreground">{tc("notSet")}</p>
                )}
                {(config?.bmp?.targets ?? []).map((target) => {
                  const form: BgpBmpTargetForm = { ...bgpBmpTargetForm(target), ...bmpEdits[target.name] };
                  return (
                  <Card key={target.name}>
                    <CardContent className="p-6 space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-mono">{target.name}</p>
                        {hasWritePermission && (
                          <Button size="sm" variant="ghost" aria-label={tc("removeValue", { value: target.name })} disabled={writeBusy} onClick={() =>
                            confirmChange({
                              title: t("content.bmp.deleteTarget"),
                              description: target.name,
                              confirmLabel: tc("delete"),
                              failedMessage: t("content.saveFailed"),
                              destructive: true,
                              clearError: () => setBmpError(null),
                              commit: async () => {
                                await service.deleteBmpTarget(target.name);
                                // A target re-created under this name starts from its loaded values.
                                dropBmpEdit(target.name);
                              },
                            })
                          }>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        {BMP_FIELDS.map(([key, label, rangeKey]) => (
                          <div key={key} className="space-y-1">
                            <Label htmlFor={`bgp-bmp-${target.name}-${key}`} className="text-xs">{t(label)}</Label>
                            <Input
                              id={`bgp-bmp-${target.name}-${key}`}
                              inputMode={rangeKey ? "numeric" : undefined}
                              value={form[key]}
                              onChange={(e) => setBmpEdits((prev) => ({
                                ...prev,
                                [target.name]: { ...prev[target.name], [key]: e.target.value },
                              }))}
                              placeholder={rangeKey ? tc("rangePlaceholder", { ...bgpRange(ranges, rangeKey) }) : undefined}
                              className="h-9"
                              disabled={!hasWritePermission || writeBusy}
                            />
                          </div>
                        ))}
                      </div>
                      {hasWritePermission && (
                        <Button
                          size="sm"
                          disabled={writeBusy}
                          onClick={() =>
                            void runSave(
                              bmpSection,
                              bgpBmpTargetProblem(target, form, { ranges, configuredNames: bmpNames }),
                              () => service.saveBmpTarget(target, form),
                              () => dropBmpEdit(target.name),
                            )
                          }
                        >
                          {tc("save")}
                        </Button>
                      )}
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id={`bmp-mirror-${target.name}`}
                          checked={target.mirror}
                          disabled={!hasWritePermission || writeBusy}
                          onCheckedChange={(checked) =>
                            confirmChange({ ...bmpChange(target.name), commit: () => service.setBmpMirror(target.name, checked === true) })
                          }
                        />
                        <Label htmlFor={`bmp-mirror-${target.name}`}>{t("content.bmp.mirror")}</Label>
                      </div>
                      {capabilities?.features.bmp?.source_interface && (
                        <div className="space-y-1">
                          <Label htmlFor={`bmp-source-${target.name}`} className="text-xs">{tc("sourceInterface")}</Label>
                          <InterfaceSelect
                            id={`bmp-source-${target.name}`}
                            value={target.source_interface || ""}
                            disabled={!hasWritePermission || writeBusy}
                            noneOption={{ label: tc("none"), value: "" }}
                            onValueChange={(value) =>
                              confirmChange({ ...bmpChange(target.name), commit: () => service.setBmpSourceInterface(target.name, value || null) })
                            }
                          />
                        </div>
                      )}
                      {(capabilities?.features.bmp?.monitor_afis || []).map((afi) => (
                        <div key={afi} className="space-y-2">
                          <p className="text-xs text-muted-foreground">{formatAfi(afi)}</p>
                          <div className="flex flex-wrap gap-4">
                            {(capabilities?.features.bmp?.monitor_policies || []).map((policy) => (
                              <div key={`${afi}-${policy}`} className="flex items-center space-x-2">
                                <Checkbox
                                  id={`bmp-${target.name}-${afi}-${policy}`}
                                  checked={target.monitors.some((item) => item.afi === afi && item.policy === policy)}
                                  disabled={!hasWritePermission || writeBusy}
                                  onCheckedChange={(checked) =>
                                    confirmChange({ ...bmpChange(target.name), commit: () => service.setBmpMonitor(target.name, afi, policy, checked === true) })
                                  }
                                />
                                <Label htmlFor={`bmp-${target.name}-${afi}-${policy}`}>{policy}</Label>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                  );
                })}
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <BgpNeighborModal
        key={`neighbor-${modalKey}`}
        open={neighborModalOpen}
        onOpenChange={setNeighborModalOpen}
        existingNeighbor={editingNeighbor}
        peerGroups={config?.peer_groups.map((pg) => pg.name) ?? []}
        peerGroupRemoteAs={Object.fromEntries(config?.peer_groups.map((pg) => [pg.name, pg.remote_as]) ?? [])}
        systemAs={config?.system_as ?? null}
        peerGroupMembers={peerGroupMembers}
        configuredAddresses={config?.neighbors.map((n) => n.address) ?? []}
        capabilities={capabilities}
        policyNames={policyNames}
        deterministicMed={config?.parameters.deterministic_med ?? false}
        bfdProfileNames={bfdProfileNames}
        onSubmit={handleSubmitNeighbor}
      />

      <BgpPeerGroupModal
        key={`peer-group-${modalKey}`}
        open={peerGroupModalOpen}
        onOpenChange={setPeerGroupModalOpen}
        existingPeerGroup={editingPeerGroup}
        configuredNames={config?.peer_groups.map((pg) => pg.name) ?? []}
        systemAs={config?.system_as ?? null}
        peerGroupMembers={peerGroupMembers}
        capabilities={capabilities}
        policyNames={policyNames}
        deterministicMed={config?.parameters.deterministic_med ?? false}
        bfdProfileNames={bfdProfileNames}
        onSubmit={handleSubmitPeerGroup}
      />

      <PageConfirmDialog open={pageConfirmOpen} onOpenChange={setPageConfirmOpen} action={pageConfirm} />
    </>
  );
}
