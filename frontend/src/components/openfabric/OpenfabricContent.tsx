"use client";

import { useState, useEffect, useCallback, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Network,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Save,
  Loader2,
  Search,
  X,
  Settings2,
  Shield,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  openfabricService,
  type OpenfabricConfig,
  type OpenfabricCapabilities,
  type OpenfabricDomainConfig,
  type OpenfabricInterfaceConfig,
  type OpenfabricPasswordType,
} from "@/lib/api/openfabric";
import { openfabricNetProblem } from "@/lib/api/openfabric-save-ops";
import { pimProblemArgs } from "@/lib/api/pim-save-ops";
import { OpenfabricDomainModal } from "./OpenfabricDomainModal";
import { OpenfabricInterfaceModal } from "./OpenfabricInterfaceModal";
import { OpenfabricDeleteDialog } from "./OpenfabricDeleteDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import type { ApiError } from "@/lib/types/api";

/** What the delete dialog was opened for, by name, so a refresh re-reads the stored row. */
type DeleteRequest = { kind: "domain"; domain: string } | { kind: "interface"; domain: string; iface: string };

export function OpenfabricContent() {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.OPENFABRIC);

  const [config, setConfig] = useState<OpenfabricConfig | null>(null);
  const [capabilities, setCapabilities] = useState<OpenfabricCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  // Modals mount on open with a fresh key (seeded from props) and unmount on close.
  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<OpenfabricDomainConfig | null>(null);
  const [ifaceModalOpen, setIfaceModalOpen] = useState(false);
  const [ifaceModalDomain, setIfaceModalDomain] = useState("");
  const [editingIface, setEditingIface] = useState<OpenfabricInterfaceConfig | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [domainSearch, setDomainSearch] = useState("");
  const [selectedDomain, setSelectedDomain] = useState("");

  // NET editing
  const [netEditing, setNetEditing] = useState(false);
  const [netValue, setNetValue] = useState("");
  const [netSaving, setNetSaving] = useState(false);
  const [netError, setNetError] = useState<string | null>(null);

  // Remove OpenFabric: the `enabled` state the confirm was opened for; a refresh that changes it closes it.
  const [removeOpenFor, setRemoveOpenFor] = useState<boolean | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Load data
  // -------------------------------------------------------------------------

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [configData, capsData] = await Promise.all([
          openfabricService.getConfig(refreshData),
          openfabricService.getCapabilities(),
        ]);
        setConfig(configData);
        setCapabilities(capsData);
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

  // -------------------------------------------------------------------------
  // Render guards
  // -------------------------------------------------------------------------

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  // Version guard
  if (!capabilities.features.openfabric.supported) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">{t("content.notAvailable")}</p>
      </div>
    );
  }

  if (removeOpenFor !== null && removeOpenFor !== config.enabled && !removing) {
    setRemoveOpenFor(null);
  }
  const removeOpen = removeOpenFor !== null && removeOpenFor === config.enabled;
  const writeBusy = refreshing || removing || netSaving;

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  const startEditNet = () => {
    setNetValue(config.net || "");
    setNetEditing(true);
    setNetError(null);
  };

  const saveNet = async () => {
    const problem = openfabricNetProblem(netValue, capabilities);
    if (problem) {
      setNetError(t(`validation.${problem.key}`, pimProblemArgs(problem)));
      return;
    }
    setNetSaving(true);
    setNetError(null);
    try {
      await openfabricService.updateNet(config, netValue);
      setNetEditing(false);
      void refresh();
    } catch (err) {
      setNetError((err as ApiError).message || t("content.saveNetFailed"));
    } finally {
      setNetSaving(false);
    }
  };

  const openDomainModal = (domain: OpenfabricDomainConfig | null) => {
    setEditingDomain(domain);
    setModalKey((k) => k + 1);
    setDomainModalOpen(true);
  };

  const openIfaceModal = (domain: string, iface: OpenfabricInterfaceConfig | null) => {
    setIfaceModalDomain(domain);
    setEditingIface(iface);
    setModalKey((k) => k + 1);
    setIfaceModalOpen(true);
  };

  const openDelete = (request: DeleteRequest) => {
    setDeleteRequest(request);
    setModalKey((k) => k + 1);
    setDeleteOpen(true);
  };

  const openRemove = () => {
    setRemoveError(null);
    setRemoveOpenFor(config.enabled);
  };

  const handleRemoveOpenChange = (next: boolean) => {
    if (!next && removing) return;
    if (!next) setRemoveOpenFor(null);
  };

  const handleRemove = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWritePermission) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      await openfabricService.removeOpenfabric();
      setRemoveOpenFor(null);
      void refresh();
    } catch (err) {
      setRemoveError((err as ApiError).message || t("content.removeFailed"));
    } finally {
      setRemoving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Derived data
  // -------------------------------------------------------------------------

  const passwordLabel = (type: OpenfabricPasswordType) =>
    type === "md5" ? t("shared.md5") : t("shared.plaintext");

  const totalInterfaces = config.domains.reduce((sum, d) => sum + d.interfaces.length, 0);
  const domainCount = config.domains.length;
  const search = domainSearch.trim().toLowerCase();
  const filteredDomains = config.domains.filter((d) => !search || d.name.toLowerCase().includes(search));

  const activeDomain = config.domains.some((d) => d.name === selectedDomain)
    ? selectedDomain
    : (config.domains[0]?.name ?? "");
  const currentDomain = config.domains.find((d) => d.name === activeDomain);

  const deleteDomain = deleteRequest ? config.domains.find((d) => d.name === deleteRequest.domain) : undefined;
  const deleteTarget =
    deleteRequest && deleteDomain
      ? deleteRequest.kind === "domain"
        ? { kind: "domain" as const, domain: deleteDomain }
        : deleteDomain.interfaces.some((i) => i.name === deleteRequest.iface)
          ? { kind: "interface" as const, domain: deleteDomain, iface: deleteRequest.iface }
          : null
      : null;
  // A refresh that dropped the domain or interface closes the confirm.
  if (deleteOpen && !deleteTarget) setDeleteOpen(false);

  const domainActions = (domain: OpenfabricDomainConfig) => (
    <div className="flex gap-1">
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t("content.editDomain", { name: domain.name })}
        disabled={writeBusy}
        onClick={() => openDomainModal(domain)}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8 text-destructive hover:text-destructive"
        aria-label={t("content.deleteDomainLabel", { name: domain.name })}
        disabled={writeBusy}
        onClick={() => openDelete({ kind: "domain", domain: domain.name })}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  const addDomainButton = (
    <Button size="sm" onClick={() => openDomainModal(null)} disabled={writeBusy}>
      <Plus className="h-4 w-4 mr-2" />
      {t("shared.addDomain")}
    </Button>
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
              <p className="text-sm text-muted-foreground mt-1">{t("content.subtitle")}</p>
            </div>
            <div className="flex items-center gap-2">
              {!hasWritePermission && <Badge variant="secondary">{tc("readOnly")}</Badge>}
              {hasWritePermission && config.enabled && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={openRemove}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("shared.removeOpenfabric")}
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

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Shield className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{t("shared.netAddress")}</p>
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">{config.net || tc("notSet")}</p>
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
                    <p className="text-2xl font-bold">{domainCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.domainsStat", { count: domainCount })}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <Network className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{totalInterfaces}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("content.interfacesStat", { count: totalInterfaces })}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex-1 p-6 pt-4 overflow-auto">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="mb-4">
              <TabsTrigger value="overview">{t("content.overviewTab")}</TabsTrigger>
              <TabsTrigger value="domains">
                {t("shared.domains")}
                {domainCount > 0 && <Badge variant="secondary" className="ml-2">{domainCount}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="interfaces">
                {t("shared.interfaces")}
                {totalInterfaces > 0 && <Badge variant="secondary" className="ml-2">{totalInterfaces}</Badge>}
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview">
              <Card className="mb-6">
                <CardContent className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">{t("shared.netAddress")}</h3>
                    {hasWritePermission && config.enabled && !netEditing && (
                      <Button size="sm" variant="outline" onClick={startEditNet} disabled={writeBusy}>
                        <Pencil className="h-4 w-4 mr-2" />
                        {tc("edit")}
                      </Button>
                    )}
                    {netEditing && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={netSaving}
                          onClick={() => {
                            setNetEditing(false);
                            setNetError(null);
                          }}
                        >
                          {tc("cancel")}
                        </Button>
                        <Button size="sm" onClick={saveNet} disabled={netSaving || refreshing}>
                          {netSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                          {tc("save")}
                        </Button>
                      </div>
                    )}
                  </div>
                  {netEditing && (
                    <div className="mb-3">
                      <FormErrorLine message={netError} />
                    </div>
                  )}
                  {netEditing ? (
                    <Input
                      aria-label={t("shared.netAddress")}
                      value={netValue}
                      onChange={(e) => {
                        setNetValue(e.target.value);
                        setNetError(null);
                      }}
                      placeholder={t("eg", { value: "49.0001.1921.6800.1001.00" })}
                      className="font-mono text-sm"
                    />
                  ) : (
                    <p className="font-mono text-sm text-muted-foreground">
                      {config.net || t("content.noNet")}
                    </p>
                  )}
                </CardContent>
              </Card>

              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">{t("shared.domains")}</h3>
                {hasWritePermission && addDomainButton}
              </div>

              {domainCount === 0 ? (
                <p className="text-sm text-muted-foreground">{t("content.noDomains")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  {config.domains.map((domain) => (
                    <Card key={domain.name}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <p className="font-medium">{domain.name}</p>
                            <div className="flex items-center gap-2 mt-1">
                              {domain.fabric_tier != null && (
                                <Badge variant="outline">{t("content.tier", { tier: String(domain.fabric_tier) })}</Badge>
                              )}
                              <span className="text-xs text-muted-foreground">
                                {t("content.interfaceCount", { count: domain.interfaces.length })}
                              </span>
                            </div>
                          </div>
                          {hasWritePermission && domainActions(domain)}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {domain.log_adjacency_changes && <Badge variant="secondary" className="text-xs">{t("content.logAdj")}</Badge>}
                          {domain.purge_originator && <Badge variant="secondary" className="text-xs">{t("content.purgeOrig")}</Badge>}
                          {domain.set_overload_bit && <Badge variant="secondary" className="text-xs">{t("content.overload")}</Badge>}
                          {domain.domain_password_type && (
                            <Badge variant="secondary" className="text-xs">
                              {t("content.auth", { type: passwordLabel(domain.domain_password_type) })}
                            </Badge>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Domains Tab */}
            <TabsContent value="domains">
              <div className="flex items-center justify-between mb-4">
                <div className="relative w-64">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder={t("content.searchDomains")}
                    aria-label={t("content.searchDomains")}
                    value={domainSearch}
                    onChange={(e) => setDomainSearch(e.target.value)}
                    className="pl-8"
                  />
                  {domainSearch && (
                    <button
                      type="button"
                      aria-label={t("content.clearSearch")}
                      onClick={() => setDomainSearch("")}
                      className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {hasWritePermission && addDomainButton}
              </div>

              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("shared.fabricTier")}</TableHead>
                      <TableHead>{t("shared.interfaces")}</TableHead>
                      <TableHead>{t("shared.flags")}</TableHead>
                      <TableHead>{t("shared.password")}</TableHead>
                      {hasWritePermission && <TableHead className="w-[100px]">{tc("actions")}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredDomains.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={hasWritePermission ? 6 : 5} className="text-center text-muted-foreground">
                          {search ? t("content.noMatchingDomains") : t("content.noDomains")}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredDomains.map((domain) => (
                        <TableRow key={domain.name}>
                          <TableCell className="font-medium">{domain.name}</TableCell>
                          <TableCell>
                            {domain.fabric_tier != null ? (
                              <Badge variant="outline">{t("content.tier", { tier: String(domain.fabric_tier) })}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-sm">{t("content.auto")}</span>
                            )}
                          </TableCell>
                          <TableCell>{domain.interfaces.length}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {domain.log_adjacency_changes && <Badge variant="secondary" className="text-xs">{t("content.logAdj")}</Badge>}
                              {domain.purge_originator && <Badge variant="secondary" className="text-xs">{t("content.purgeOrig")}</Badge>}
                              {domain.set_overload_bit && <Badge variant="secondary" className="text-xs">{t("content.overload")}</Badge>}
                              {!domain.log_adjacency_changes && !domain.purge_originator && !domain.set_overload_bit && (
                                <span className="text-muted-foreground text-sm">{tc("none")}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            {domain.domain_password_type ? (
                              <Badge variant="outline" className="text-xs">{passwordLabel(domain.domain_password_type)}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-sm">{tc("none")}</span>
                            )}
                          </TableCell>
                          {hasWritePermission && <TableCell>{domainActions(domain)}</TableCell>}
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            {/* Interfaces Tab */}
            <TabsContent value="interfaces">
              <div className="flex items-center justify-between mb-4">
                <div className="w-64">
                  <Select value={activeDomain} onValueChange={setSelectedDomain}>
                    <SelectTrigger aria-label={t("content.selectDomain")}>
                      <SelectValue placeholder={t("content.selectDomain")} />
                    </SelectTrigger>
                    <SelectContent>
                      {config.domains.map((d) => (
                        <SelectItem key={d.name} value={d.name}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {hasWritePermission && activeDomain && (
                  <Button size="sm" onClick={() => openIfaceModal(activeDomain, null)} disabled={writeBusy}>
                    <Plus className="h-4 w-4 mr-2" />
                    {tc("addInterface")}
                  </Button>
                )}
              </div>

              {!activeDomain ? (
                <p className="text-sm text-muted-foreground">{t("content.selectDomainHint")}</p>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tc("name")}</TableHead>
                        <TableHead>{t("shared.addressFamily")}</TableHead>
                        <TableHead>{t("shared.metric")}</TableHead>
                        <TableHead>{t("content.passive")}</TableHead>
                        <TableHead>{t("content.helloInterval")}</TableHead>
                        <TableHead>{t("shared.password")}</TableHead>
                        {hasWritePermission && <TableHead className="w-[100px]">{tc("actions")}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {!currentDomain || currentDomain.interfaces.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={hasWritePermission ? 7 : 6} className="text-center text-muted-foreground">
                            {t("content.noInterfaces")}
                          </TableCell>
                        </TableRow>
                      ) : (
                        currentDomain.interfaces.map((iface) => (
                          <TableRow key={iface.name}>
                            <TableCell className="font-mono font-medium">{iface.name}</TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                {iface.address_family_ipv4 && <Badge variant="secondary" className="text-xs">{t("shared.ipv4")}</Badge>}
                                {iface.address_family_ipv6 && <Badge variant="secondary" className="text-xs">{t("shared.ipv6")}</Badge>}
                                {!iface.address_family_ipv4 && !iface.address_family_ipv6 && (
                                  <span className="text-muted-foreground text-sm">{tc("none")}</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {iface.metric != null ? iface.metric : <span className="text-muted-foreground text-sm">{tc("default")}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.passive ? (
                                <Badge variant="secondary" className="text-xs">{t("content.yes")}</Badge>
                              ) : (
                                <span className="text-muted-foreground text-sm">{t("content.no")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.hello_interval != null ? (
                                t("content.seconds", { value: iface.hello_interval })
                              ) : (
                                <span className="text-muted-foreground text-sm">{tc("default")}</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.password_type ? (
                                <Badge variant="outline" className="text-xs">{passwordLabel(iface.password_type)}</Badge>
                              ) : (
                                <span className="text-muted-foreground text-sm">{tc("none")}</span>
                              )}
                            </TableCell>
                            {hasWritePermission && (
                              <TableCell>
                                <div className="flex gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8"
                                    aria-label={t("content.editInterface", { name: iface.name })}
                                    disabled={writeBusy}
                                    onClick={() => openIfaceModal(activeDomain, iface)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    aria-label={t("content.deleteInterfaceLabel", { name: iface.name })}
                                    disabled={writeBusy}
                                    onClick={() => openDelete({ kind: "interface", domain: activeDomain, iface: iface.name })}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {domainModalOpen && (
        <OpenfabricDomainModal
          key={`domain-${modalKey}`}
          open={domainModalOpen}
          onOpenChange={setDomainModalOpen}
          existing={editingDomain}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void refresh()}
        />
      )}

      {ifaceModalOpen && (
        <OpenfabricInterfaceModal
          key={`iface-${modalKey}`}
          open={ifaceModalOpen}
          onOpenChange={setIfaceModalOpen}
          domain={ifaceModalDomain}
          existing={editingIface}
          config={config}
          capabilities={capabilities}
          onSuccess={() => void refresh()}
        />
      )}

      {deleteOpen && deleteTarget && (
        <OpenfabricDeleteDialog
          key={`delete-${modalKey}`}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          target={deleteTarget}
          config={config}
          onSuccess={() => void refresh()}
        />
      )}

      <AlertDialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("shared.removeOpenfabric")}</AlertDialogTitle>
            <AlertDialogDescription>{t("content.removeDescription")}</AlertDialogDescription>
          </AlertDialogHeader>

          <FormErrorLine message={removeError} />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemove}
              disabled={removing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removing && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {tc("remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
