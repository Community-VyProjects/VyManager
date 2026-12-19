"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { NamedListSelect } from "@/components/ui/named-list-select";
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
  Settings2,
  ArrowLeftRight,
  Filter,
  Save,
  Loader2,
  Lock,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  babelService,
  BabelConfig,
  BabelCapabilities,
  BabelInterface,
  BabelRedistribute,
  DistributeListFilter,
  DistributeListInterfaceFilter,
} from "@/lib/api/babel";
import {
  babelDeleteSubjectPresent,
  babelDistributeListGlobalsProblem,
  babelParametersProblem,
  babelProblemArgs,
  babelRange,
  babelRedistributeProblem,
  type BabelAddressFamily,
  type BabelDeleteKind,
  type BabelDeleteSubject,
  type BabelDistributeListGlobalsDraft,
  type BabelInterfaceDraft,
  type BabelParametersDraft,
} from "@/lib/api/babel-save-ops";
import { accessListService } from "@/lib/api/access-list";
import { prefixListService } from "@/lib/api/prefix-list";
import { isRefused } from "@/lib/refused-reads";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { BabelInterfaceModal } from "./BabelInterfaceModal";
import {
  BabelDistributeListInterfaceModal,
  type BabelDistributeListInterfaceDraft,
} from "./BabelDistributeListInterfaceModal";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";

/** Access-list or prefix-list names per address family. */
type FamilyNames = Record<BabelAddressFamily, string[]>;
const NO_NAMES: FamilyNames = { ipv4: [], ipv6: [] };

/** The commit each delete dialog runs, by the kind of object it removes. */
const DELETE_ACTIONS: Record<BabelDeleteKind, (name: string) => Promise<unknown>> = {
  interface: (name) => babelService.deleteInterface(name),
  ipv4Filter: (name) => babelService.deleteDistributeListInterface("ipv4", name),
  ipv6Filter: (name) => babelService.deleteDistributeListInterface("ipv6", name),
  babel: () => babelService.deleteBabel(),
};

/** Parameters as the form holds them: numbers as typed text. */
interface ParametersForm {
  diversity: boolean;
  diversity_factor: string;
  resend_delay: string;
  smoothing_half_life: string;
}

const asText = (value: number | null | undefined) => (value != null ? String(value) : "");

export function BabelContent() {
  const t = useTranslations("babel");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.BABEL);

  const [config, setConfig] = useState<BabelConfig | null>(null);
  const [capabilities, setCapabilities] = useState<BabelCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  // A re-read after a save; the page stays mounted and every write control waits.
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Picker lists that failed to load (a 403 stays silent: the user may not read that feature).
  const [listErrors, setListErrors] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("interfaces");

  const [accessListNames, setAccessListNames] = useState<FamilyNames>(NO_NAMES);
  const [prefixListNames, setPrefixListNames] = useState<FamilyNames>(NO_NAMES);

  // Parameters editing
  const [editingParams, setEditingParams] = useState(false);
  const [paramsDraft, setParamsDraft] = useState<ParametersForm | null>(null);
  const [savingParams, setSavingParams] = useState(false);
  const [paramsError, setParamsError] = useState<string | null>(null);

  // Redistribute editing
  const [editingRedist, setEditingRedist] = useState(false);
  const [redistDraft, setRedistDraft] = useState<BabelRedistribute | null>(null);
  const [savingRedist, setSavingRedist] = useState(false);
  const [redistError, setRedistError] = useState<string | null>(null);

  // Global distribute-list editing
  const [editingDistList, setEditingDistList] = useState(false);
  const [distListDraft, setDistListDraft] = useState<BabelDistributeListGlobalsDraft | null>(null);
  const [savingDistList, setSavingDistList] = useState(false);
  const [distListError, setDistListError] = useState<string | null>(null);

  // Modal state. The subject stays set after close so the dialog keeps its
  // text while it animates out; modalKey remounts the modal on every open.
  const [modalKey, setModalKey] = useState(0);
  const [ifaceModalOpen, setIfaceModalOpen] = useState(false);
  const [editingIface, setEditingIface] = useState<BabelInterface | null>(null);
  const [dlIfaceModalOpen, setDlIfaceModalOpen] = useState(false);
  const [editingDlIface, setEditingDlIface] = useState<BabelDistributeListInterfaceDraft | null>(null);
  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<BabelDeleteSubject | null>(null);

  // ============================================================
  // Load
  // ============================================================

  const fetchData = useCallback(async (refresh: boolean) => {
    // Picker names come from features with their own permissions. A 403
    // leaves the picker empty without a message; any other failure says so.
    const failed: string[] = [];
    const names = (load: Promise<FamilyNames>, message: string) =>
      load.catch((err: unknown) => {
        if (!isRefused(err)) failed.push(message);
        return NO_NAMES;
      });
    const [configData, capData, accessLists, prefixLists] = await Promise.all([
      babelService.getConfig(refresh),
      babelService.getCapabilities(),
      names(
        accessListService.getConfig().then((c) => ({
          ipv4: c.ipv4_lists.map((al) => al.number),
          ipv6: c.ipv6_lists.map((al) => al.number),
        })),
        t("page.loadAccessListsFailed"),
      ),
      names(
        prefixListService.getConfig().then((c) => ({
          ipv4: c.ipv4_lists.map((pl) => pl.name),
          ipv6: c.ipv6_lists.map((pl) => pl.name),
        })),
        t("page.loadPrefixListsFailed"),
      ),
    ]);
    setConfig(configData);
    setCapabilities(capData);
    setAccessListNames(accessLists);
    setPrefixListNames(prefixLists);
    setListErrors(failed);
    setError(null);
  }, [t]);

  useEffect(() => {
    fetchData(false)
      .catch((err) => setError(answeredMessage(err, t("page.loadFailed"))))
      .finally(() => setLoading(false));
  }, [fetchData, t]);

  const retry = () => {
    setLoading(true);
    fetchData(true)
      .catch((err) => setError(answeredMessage(err, t("page.loadFailed"))))
      .finally(() => setLoading(false));
  };

  const reload = async () => {
    setRefreshing(true);
    try {
      await fetchData(true);
    } catch (err) {
      setError(answeredMessage(err, t("page.loadFailed")));
    } finally {
      setRefreshing(false);
    }
  };

  // ============================================================
  // Parameters
  // ============================================================

  const startEditParams = () => {
    if (!config) return;
    const p = config.parameters;
    setParamsDraft({
      diversity: p.diversity,
      diversity_factor: asText(p.diversity_factor),
      resend_delay: asText(p.resend_delay),
      smoothing_half_life: asText(p.smoothing_half_life),
    });
    setParamsError(null);
    setEditingParams(true);
  };

  const cancelEditParams = () => {
    setEditingParams(false);
    setParamsError(null);
  };

  const saveParams = async () => {
    if (!config || !paramsDraft) return;
    const draft: BabelParametersDraft = paramsDraft;
    const problem = babelParametersProblem(config.parameters, draft, capabilities);
    if (problem) {
      setParamsError(t(`validation.${problem.key}`, babelProblemArgs(problem)));
      return;
    }
    try {
      setSavingParams(true);
      setParamsError(null);
      await babelService.updateParameters(config.parameters, draft);
      await reload();
      setEditingParams(false);
    } catch (err) {
      setParamsError(caughtMessage(err, t("page.saveParametersFailed")));
    } finally {
      setSavingParams(false);
    }
  };

  // ============================================================
  // Redistribute
  // ============================================================

  const startEditRedist = () => {
    if (!config) return;
    setRedistDraft({ ipv4: [...config.redistribute.ipv4], ipv6: [...config.redistribute.ipv6] });
    setRedistError(null);
    setEditingRedist(true);
  };

  const cancelEditRedist = () => {
    setEditingRedist(false);
    setRedistError(null);
  };

  const saveRedist = async () => {
    if (!config || !redistDraft) return;
    const problem = babelRedistributeProblem(config.redistribute, redistDraft, capabilities);
    if (problem) {
      setRedistError(t(`validation.${problem.key}`, babelProblemArgs(problem)));
      return;
    }
    try {
      setSavingRedist(true);
      setRedistError(null);
      await babelService.updateRedistribute(config.redistribute, redistDraft);
      await reload();
      setEditingRedist(false);
    } catch (err) {
      setRedistError(caughtMessage(err, t("page.saveRedistributionFailed")));
    } finally {
      setSavingRedist(false);
    }
  };

  const toggleRedist = (af: BabelAddressFamily, proto: string) => {
    if (!redistDraft) return;
    const list = redistDraft[af];
    const next = list.includes(proto) ? list.filter((p) => p !== proto) : [...list, proto];
    setRedistDraft({ ...redistDraft, [af]: next });
  };

  // ============================================================
  // Global distribute lists
  // ============================================================

  const startEditDistList = () => {
    if (!config) return;
    setDistListDraft({ ipv4: { ...config.distribute_list.ipv4 }, ipv6: { ...config.distribute_list.ipv6 } });
    setDistListError(null);
    setEditingDistList(true);
  };

  const cancelEditDistList = () => {
    setEditingDistList(false);
    setDistListError(null);
  };

  const saveDistList = async () => {
    if (!config || !distListDraft) return;
    const problem = babelDistributeListGlobalsProblem(config.distribute_list, distListDraft, capabilities);
    if (problem) {
      setDistListError(t(`validation.${problem.key}`, babelProblemArgs(problem)));
      return;
    }
    try {
      setSavingDistList(true);
      setDistListError(null);
      // IPv4 and IPv6 global filters go to the router as one commit.
      await babelService.updateDistributeListGlobals(config.distribute_list, distListDraft);
      await reload();
      setEditingDistList(false);
    } catch (err) {
      setDistListError(caughtMessage(err, t("page.saveDistributeListFailed")));
    } finally {
      setSavingDistList(false);
    }
  };

  // ============================================================
  // Modal and delete handlers
  // ============================================================

  const openIfaceModal = (iface: BabelInterface | null) => {
    setEditingIface(iface);
    setModalKey((k) => k + 1);
    setIfaceModalOpen(true);
  };

  const submitIface = async (iface: BabelInterfaceDraft) => {
    if (editingIface) await babelService.updateInterface(editingIface, iface);
    else await babelService.createInterface(iface);
    await reload();
  };

  const openDlIfaceModal = (entry: BabelDistributeListInterfaceDraft | null) => {
    setEditingDlIface(entry);
    setModalKey((k) => k + 1);
    setDlIfaceModalOpen(true);
  };

  const submitDlIface = async (family: BabelAddressFamily, entry: DistributeListInterfaceFilter) => {
    if (editingDlIface) await babelService.updateDistributeListInterface(family, editingDlIface, entry);
    else await babelService.createDistributeListInterface(family, entry);
    await reload();
  };

  const openDelete = (kind: BabelDeleteKind, name: string) => {
    if (!hasWritePermission) return;
    setConfirmSubject({ kind, name });
    setConfirmOpen(true);
  };

  const familyLabel = (af: BabelAddressFamily) => (af === "ipv4" ? t("dlModal.ipv4") : t("dlModal.ipv6"));
  const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

  /** The confirm for a page delete; a refused commit keeps it open with the device error. */
  const pageConfirm = (subject: BabelDeleteSubject): PageConfirmAction => {
    const shown =
      subject.kind === "babel"
        ? { title: t("page.deleteBabel"), description: t("delete.babelDescription"), confirmLabel: t("page.deleteBabel") }
        : subject.kind === "interface"
          ? {
              title: t("delete.title"),
              description: t.rich("delete.description", { name: subject.name, mono }),
              confirmLabel: tc("deleteInterface"),
            }
          : {
              title: t("delete.filterTitle"),
              description: t.rich("delete.filterDescription", {
                family: familyLabel(subject.kind === "ipv4Filter" ? "ipv4" : "ipv6"),
                name: subject.name,
                mono,
              }),
              confirmLabel: t("delete.filterConfirm"),
            };
    return {
      ...shown,
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: async () => {
        await DELETE_ACTIONS[subject.kind](subject.name);
      },
      onSuccess: () => void reload(),
    };
  };

  // A refresh that drops the subject closes its confirm instead of offering a delete the device would refuse.
  const subjectPresent = !!config && !!confirmSubject && babelDeleteSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ============================================================
  // Derived values
  // ============================================================

  // Every write control waits for any running section commit and the re-read after it.
  const writeBusy = refreshing || savingParams || savingRedist || savingDistList;

  const interfaceCount = config?.interfaces.length ?? 0;
  const redistCount = (config?.redistribute.ipv4.length ?? 0) + (config?.redistribute.ipv6.length ?? 0);
  const filterRows: BabelDistributeListInterfaceDraft[] = [
    ...(config?.distribute_list.ipv4_interfaces ?? []).map((f) => ({ ...f, addressFamily: "ipv4" as const })),
    ...(config?.distribute_list.ipv6_interfaces ?? []).map((f) => ({ ...f, addressFamily: "ipv6" as const })),
  ];
  const globalFilters = config ? [config.distribute_list.ipv4, config.distribute_list.ipv6] : [];
  const hasDistList =
    filterRows.length > 0 ||
    globalFilters.some((f) => !!(f.access_list_in || f.access_list_out || f.prefix_list_in || f.prefix_list_out));

  const diversityFactorRange = babelRange(capabilities, "decay");
  const resendDelayRange = babelRange(capabilities, "interval");
  const smoothingRange = babelRange(capabilities, "smoothing_half_life");

  const unset = <span className="text-muted-foreground">—</span>;

  // ============================================================
  // Render helpers
  // ============================================================

  const renderParamNumber = (
    id: string,
    label: string,
    field: "diversity_factor" | "resend_delay" | "smoothing_half_life",
    range: { min: number; max: number } | null,
  ) => (
    <div>
      <Label htmlFor={id} className="text-sm">{label}</Label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder={range ? tc("rangePlaceholder", range) : ""}
        value={editingParams ? (paramsDraft?.[field] ?? "") : asText(config?.parameters[field])}
        disabled={!editingParams || savingParams}
        onChange={(e) => paramsDraft && setParamsDraft({ ...paramsDraft, [field]: e.target.value })}
      />
    </div>
  );

  const renderGlobalFilter = (
    af: BabelAddressFamily,
    label: string,
    field: keyof DistributeListFilter,
    names: string[],
    id: string,
  ) => {
    const draft = distListDraft?.[af];
    const value = (editingDistList ? draft?.[field] : config?.distribute_list[af][field]) ?? "";
    return (
      <div>
        <Label htmlFor={id} className="text-sm">{label}</Label>
        <NamedListSelect
          id={id}
          value={value}
          names={names}
          disabled={!editingDistList || !draft || savingDistList}
          onValueChange={(next) => {
            if (distListDraft && draft) setDistListDraft({ ...distListDraft, [af]: { ...draft, [field]: next || null } });
          }}
        />
      </div>
    );
  };

  const renderGlobalCard = (af: BabelAddressFamily, title: string) => (
    <Card>
      <CardContent className="p-6">
        <h3 className="font-semibold mb-4">{title}</h3>
        <div className="grid grid-cols-2 gap-4">
          {renderGlobalFilter(af, t("distributeList.accessListIn"), "access_list_in", accessListNames[af], `babel-dl-${af}-acl-in`)}
          {renderGlobalFilter(af, t("distributeList.accessListOut"), "access_list_out", accessListNames[af], `babel-dl-${af}-acl-out`)}
          {renderGlobalFilter(af, t("distributeList.prefixListIn"), "prefix_list_in", prefixListNames[af], `babel-dl-${af}-pl-in`)}
          {renderGlobalFilter(af, t("distributeList.prefixListOut"), "prefix_list_out", prefixListNames[af], `babel-dl-${af}-pl-out`)}
        </div>
      </CardContent>
    </Card>
  );

  const renderRedistCard = (af: BabelAddressFamily, title: string) => (
    <Card>
      <CardContent className="p-6">
        <h3 className="font-semibold mb-4">{title}</h3>
        <div className="space-y-3">
          {(capabilities?.features.redistribute.protocols[af] ?? []).map((proto) => (
            <div key={proto} className="flex items-center gap-3">
              <Checkbox
                id={`redist-${af}-${proto}`}
                checked={editingRedist ? redistDraft?.[af].includes(proto) : config?.redistribute[af].includes(proto)}
                disabled={!editingRedist || savingRedist}
                onCheckedChange={() => toggleRedist(af, proto)}
              />
              <Label htmlFor={`redist-${af}-${proto}`} className="font-mono text-sm">
                {proto}
              </Label>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );

  const sectionButtons = (
    editing: boolean,
    saving: boolean,
    start: () => void,
    cancel: () => void,
    save: () => void,
    editLabel: string,
  ) =>
    hasWritePermission &&
    (!editing ? (
      <Button size="sm" variant="outline" onClick={start} disabled={writeBusy}>
        <Pencil className="h-4 w-4 mr-2" />
        {editLabel}
      </Button>
    ) : (
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={cancel} disabled={saving}>
          {tc("cancel")}
        </Button>
        <Button size="sm" onClick={save} disabled={writeBusy}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          {tc("save")}
        </Button>
      </div>
    ));

  // ============================================================
  // Loading / Error states
  // ============================================================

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
        <Button variant="outline" onClick={retry}>{tc("retry")}</Button>
      </div>
    );
  }

  // ============================================================
  // Render
  // ============================================================

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-foreground">{t("page.title")}</h1>
                {!hasWritePermission && (
                  <Badge variant="secondary" className="flex items-center gap-1">
                    <Lock className="h-3 w-3" />
                    {tc("readOnly")}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                {t("page.subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {hasWritePermission && config?.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openDelete("babel", "")}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("page.deleteBabel")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2${refreshing ? " animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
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
                    <Network className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{interfaceCount}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.interfaces")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <Settings2 className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">
                      {config?.parameters.diversity ? t("values.on") : t("values.off")}
                    </p>
                    <p className="text-xs text-muted-foreground">{t("stats.diversity")}</p>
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
                    <Filter className="h-4 w-4 text-orange-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{hasDistList ? t("values.active") : tc("none")}</p>
                    <p className="text-xs text-muted-foreground">{t("stats.filters")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Tabs Content */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="mb-4">
              <TabsTrigger value="interfaces">
                {t("tabs.interfaces")}
                {interfaceCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{interfaceCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="parameters">{t("tabs.parameters")}</TabsTrigger>
              <TabsTrigger value="redistribute">
                {t("tabs.redistribute")}
                {redistCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{redistCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="distribute-list">{t("tabs.distributeList")}</TabsTrigger>
            </TabsList>

            {/* ============================================================ */}
            {/* Interfaces Tab */}
            {/* ============================================================ */}
            <TabsContent value="interfaces">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("interfaces.description")}
                </p>
                {hasWritePermission && (
                  <Button size="sm" onClick={() => openIfaceModal(null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {tc("addInterface")}
                  </Button>
                )}
              </div>

              {interfaceCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Network className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("interfaces.emptyTitle")}</p>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => openIfaceModal(null)} disabled={writeBusy}>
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
                          <TableHead>{t("fields.type")}</TableHead>
                          <TableHead>{t("fields.channel")}</TableHead>
                          <TableHead>{t("interfaces.helloInt")}</TableHead>
                          <TableHead>{t("interfaces.updateInt")}</TableHead>
                          <TableHead>{t("interfaces.rxCost")}</TableHead>
                          <TableHead>{t("fields.splitHorizon")}</TableHead>
                          <TableHead>{t("interfaces.timestamps")}</TableHead>
                          <TableHead className="text-right">{tc("actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {config?.interfaces.map((iface) => (
                          <TableRow key={iface.name}>
                            <TableCell className="font-medium font-mono">{iface.name}</TableCell>
                            <TableCell>
                              {iface.type ? <Badge variant="outline">{iface.type}</Badge> : unset}
                            </TableCell>
                            <TableCell>{iface.channel ?? unset}</TableCell>
                            <TableCell>
                              {iface.hello_interval != null ? `${iface.hello_interval}ms` : <span className="text-muted-foreground">{t("values.default")}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.update_interval != null ? `${iface.update_interval}ms` : <span className="text-muted-foreground">{t("values.default")}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.rxcost ?? <span className="text-muted-foreground">{t("values.default")}</span>}
                            </TableCell>
                            <TableCell>
                              {/* `default` is a value the CLI takes, so an unset leaf reads differently from it. */}
                              {iface.split_horizon ? (
                                <Badge variant="outline">{iface.split_horizon}</Badge>
                              ) : (
                                <span className="text-muted-foreground">{tc("notSet")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.enable_timestamps ? <Badge variant="secondary">{tc("enabled")}</Badge> : unset}
                            </TableCell>
                            <TableCell className="text-right">
                              {hasWritePermission && (
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")}
                                    disabled={writeBusy}
                                    onClick={() => openIfaceModal(iface)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")}
                                    disabled={writeBusy}
                                    onClick={() => openDelete("interface", iface.name)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* ============================================================ */}
            {/* Parameters Tab */}
            {/* ============================================================ */}
            <TabsContent value="parameters">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("parameters.description")}
                </p>
                {sectionButtons(editingParams, savingParams, startEditParams, cancelEditParams, saveParams, t("fields.editParameters"))}
              </div>

              {paramsError && (
                <div className="mb-4">
                  <FormErrorLine message={paramsError} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("parameters.diversityRouting")}</h3>
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          id="babel-diversity"
                          checked={editingParams ? paramsDraft?.diversity : config?.parameters.diversity}
                          disabled={!editingParams || savingParams}
                          onCheckedChange={(checked) =>
                            paramsDraft && setParamsDraft({ ...paramsDraft, diversity: checked === true })
                          }
                        />
                        <Label htmlFor="babel-diversity">{t("parameters.enableDiversity")}</Label>
                      </div>
                      {renderParamNumber("babel-diversity-factor", t("parameters.diversityFactor"), "diversity_factor", diversityFactorRange)}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold mb-4">{t("parameters.timing")}</h3>
                    <div className="space-y-4">
                      {renderParamNumber("babel-resend-delay", t("parameters.resendDelay"), "resend_delay", resendDelayRange)}
                      {renderParamNumber("babel-smoothing-half-life", t("parameters.smoothingHalfLife"), "smoothing_half_life", smoothingRange)}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* ============================================================ */}
            {/* Redistribute Tab */}
            {/* ============================================================ */}
            <TabsContent value="redistribute">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("redistribute.description")}
                </p>
                {sectionButtons(editingRedist, savingRedist, startEditRedist, cancelEditRedist, saveRedist, tc("edit"))}
              </div>

              {redistError && (
                <div className="mb-4">
                  <FormErrorLine message={redistError} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                {renderRedistCard("ipv4", t("redistribute.ipv4Protocols"))}
                {renderRedistCard("ipv6", t("redistribute.ipv6Protocols"))}
              </div>
            </TabsContent>

            {/* ============================================================ */}
            {/* Distribute List Tab */}
            {/* ============================================================ */}
            <TabsContent value="distribute-list">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("distributeList.description")}
                </p>
                {sectionButtons(editingDistList, savingDistList, startEditDistList, cancelEditDistList, saveDistList, tc("edit"))}
              </div>

              {distListError && (
                <div className="mb-4">
                  <FormErrorLine message={distListError} />
                </div>
              )}

              <div className="space-y-6">
                {renderGlobalCard("ipv4", t("distributeList.ipv4Global"))}
                {renderGlobalCard("ipv6", t("distributeList.ipv6Global"))}

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold">{t("distributeList.perInterface")}</h3>
                    {hasWritePermission && (
                      <Button size="sm" onClick={() => openDlIfaceModal(null)} disabled={writeBusy}>
                        <Plus className="h-4 w-4 mr-2" />
                        {tc("add")}
                      </Button>
                    )}
                  </div>
                  {filterRows.length === 0 ? (
                    <Card>
                      <CardContent className="flex flex-col items-center justify-center py-8">
                        <p className="text-sm text-muted-foreground">{t("distributeList.perInterfaceEmpty")}</p>
                      </CardContent>
                    </Card>
                  ) : (
                    <Card>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("distributeList.addressFamily")}</TableHead>
                            <TableHead>{t("fields.interface")}</TableHead>
                            <TableHead>{t("distributeList.aclIn")}</TableHead>
                            <TableHead>{t("distributeList.aclOut")}</TableHead>
                            <TableHead>{t("distributeList.prefixIn")}</TableHead>
                            <TableHead>{t("distributeList.prefixOut")}</TableHead>
                            <TableHead className="text-right">{tc("actions")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filterRows.map((f) => (
                            <TableRow key={`${f.addressFamily}-${f.interface}`}>
                              <TableCell><Badge variant="outline">{familyLabel(f.addressFamily)}</Badge></TableCell>
                              <TableCell className="font-mono">{f.interface}</TableCell>
                              <TableCell>{f.access_list_in ?? unset}</TableCell>
                              <TableCell>{f.access_list_out ?? unset}</TableCell>
                              <TableCell>{f.prefix_list_in ?? unset}</TableCell>
                              <TableCell>{f.prefix_list_out ?? unset}</TableCell>
                              <TableCell className="text-right">
                                {hasWritePermission && (
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      variant="ghost" size="icon" className="h-8 w-8" aria-label={tc("edit")}
                                      disabled={writeBusy}
                                      onClick={() => openDlIfaceModal(f)}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={tc("delete")}
                                      disabled={writeBusy}
                                      onClick={() => openDelete(f.addressFamily === "ipv4" ? "ipv4Filter" : "ipv6Filter", f.interface)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </Card>
                  )}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      <BabelInterfaceModal
        key={`iface-${modalKey}`}
        open={ifaceModalOpen}
        onOpenChange={setIfaceModalOpen}
        existingInterface={editingIface}
        configuredInterfaces={config?.interfaces.map((i) => i.name) ?? []}
        capabilities={capabilities}
        onSubmit={submitIface}
      />

      <BabelDistributeListInterfaceModal
        key={`dl-${modalKey}`}
        open={dlIfaceModalOpen}
        onOpenChange={setDlIfaceModalOpen}
        existingEntry={editingDlIface}
        configured={{
          ipv4: config?.distribute_list.ipv4_interfaces.map((f) => f.interface) ?? [],
          ipv6: config?.distribute_list.ipv6_interfaces.map((f) => f.interface) ?? [],
        }}
        accessListNames={accessListNames}
        prefixListNames={prefixListNames}
        capabilities={capabilities}
        onSubmit={submitDlIface}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
