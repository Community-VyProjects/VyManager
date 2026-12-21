"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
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
import { cn } from "@/lib/utils";
import {
  Lock,
  Plus,
  RefreshCw,
  Loader2,
  AlertCircle,
  Server,
  Users,
  ArrowLeftRight,
  Pencil,
  Trash2,
  Eye,
  Wand2,
  Search,
  Download,
} from "lucide-react";
import {
  openvpnService,
  type OpenvpnInterface,
  type OpenvpnCapabilities,
  type OpenvpnConfigResponse,
} from "@/lib/api/openvpn";
import { MODE_CLIENT, MODE_SERVER, MODE_SITE_TO_SITE, openvpnValues } from "@/lib/api/openvpn-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { OpenvpnDetailsDrawer } from "@/components/openvpn/OpenvpnDetailsDrawer";
import { OpenvpnWizard } from "@/components/openvpn/OpenvpnWizard";
import { OpenvpnModal } from "@/components/openvpn/OpenvpnModal";
import { ClientExportModal } from "@/components/openvpn/ClientExportModal";
import { useOpenvpnModeLabel } from "@/components/openvpn/OpenvpnFieldControls";

/** What a page confirm was opened for. */
type ConfirmSubject = { kind: "interface"; name: string };

const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

/** The filter item that shows every mode. */
const ALL_MODES = "__all__";
const MISSING = "—";

function modeBadgeVariant(mode: string | null): "default" | "secondary" | "outline" {
  if (mode === MODE_SERVER) return "default";
  if (mode === MODE_CLIENT) return "secondary";
  return "outline";
}

/** The first configured cipher of an interface, with the count of the others. */
function encryptionText(iface: OpenvpnInterface): string {
  const enc = iface.encryption;
  const ciphers = enc
    ? [enc.cipher, enc.data_ciphers_fallback, ...enc.ncp_ciphers, ...enc.data_ciphers].filter((c): c is string => !!c)
    : [];
  if (ciphers.length === 0) return MISSING;
  return ciphers.length > 1 ? `${ciphers[0]} +${ciphers.length - 1}` : ciphers[0];
}

function localText(iface: OpenvpnInterface): string {
  if (iface.local_host) return iface.local_port ? `${iface.local_host}:${iface.local_port}` : iface.local_host;
  return iface.local_port ? `:${iface.local_port}` : MISSING;
}

function remoteText(iface: OpenvpnInterface): string {
  const [host, ...others] = iface.remote_host;
  if (!host) return iface.remote_address[0] ?? MISSING;
  const endpoint = iface.remote_port ? `${host}:${iface.remote_port}` : host;
  return others.length > 0 ? `${endpoint} +${others.length}` : endpoint;
}

export default function OpenvpnPage() {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const modeLabel = useOpenvpnModeLabel();
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.OPENVPN);
  const hasWrite = canWrite(FeatureGroup.OPENVPN);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<OpenvpnConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<OpenvpnCapabilities | null>(null);
  // Only the load begun last may set the config, the error, loading and refreshing.
  const loadToken = useRef(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState(ALL_MODES);

  const [viewingInterface, setViewingInterface] = useState<OpenvpnInterface | null>(null);
  // Each dialog is remounted per open (`key`); its subject stays set while it closes.
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [editingInterface, setEditingInterface] = useState<OpenvpnInterface | null>(null);
  // The subject stays set after close, so the dialog text does not change while it animates out.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKey, setExportKey] = useState(0);
  const [exportingInterface, setExportingInterface] = useState<OpenvpnInterface | null>(null);

  const loadData = async (refresh: boolean) => {
    const token = ++loadToken.current;
    try {
      const [configData, capsData] = await Promise.all([
        openvpnService.getConfig(refresh),
        openvpnService.getCapabilities(),
      ]);
      if (token !== loadToken.current) return;
      setConfig(configData);
      setCapabilities(capsData);
      setError(null);
    } catch (err) {
      if (token === loadToken.current) setError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      if (token === loadToken.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  /** Refresh, and the reload after every save or delete: the device is read again. */
  const reload = () => {
    setRefreshing(true);
    void loadData(true);
  };

  useEffect(() => {
    if (hasRead) void loadData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount; a language switch re-renders via router.refresh()
  }, [hasRead]);

  const openWizard = () => {
    setWizardKey((key) => key + 1);
    setWizardOpen(true);
  };
  const openModal = (iface: OpenvpnInterface | null) => {
    setEditingInterface(iface);
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };
  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };
  const openExport = (iface: OpenvpnInterface) => {
    setExportingInterface(iface);
    setExportKey((key) => key + 1);
    setExportOpen(true);
  };

  const interfaces = config?.interfaces ?? [];
  const query = searchQuery.trim().toLowerCase();
  const filteredInterfaces = interfaces.filter((iface) => {
    if (modeFilter !== ALL_MODES && iface.mode !== modeFilter) return false;
    if (!query) return true;
    // The search reads what the row shows: the name, the description, the mode and its label.
    return [iface.name, iface.description, iface.mode, modeLabel(iface.mode)].some((value) =>
      value?.toLowerCase().includes(query),
    );
  });
  const countOf = (mode: string) => interfaces.filter((i) => i.mode === mode).length;
  const existingNames = interfaces.map((i) => i.name);

  /** The change the confirm runs, built each render from the config on screen. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    const iface = interfaces.find((i) => i.name === subject.name);
    const details = [
      iface?.mode ? t("delete.mode", { mode: modeLabel(iface.mode) }) : null,
      iface?.protocol ? t("delete.protocol", { protocol: iface.protocol }) : null,
      iface?.local_port ? t("delete.port", { port: iface.local_port }) : null,
      iface?.remote_host.length ? t("delete.remote", { host: iface.remote_host[0] }) : null,
    ].filter((d): d is string => !!d);
    return {
      title: tc("delete"),
      description: (
        <>
          <span className="block">{t.rich("delete.confirm", { name: subject.name, mono })}</span>
          {details.length > 0 && (
            <span className="mt-2 block text-sm text-muted-foreground">{details.join(t("shared.listSeparator"))}</span>
          )}
        </>
      ),
      confirmLabel: tc("delete"),
      failedMessage: t("delete.failed"),
      destructive: true,
      run: () => openvpnService.deleteInterface(subject.name),
      onSuccess: reload,
    };
  };
  // A reload that drops the interface closes its confirm.
  const subjectPresent = confirmSubject !== null && existingNames.includes(confirmSubject.name);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // While permissions load, `loading && !config` below shows the loading view.
  if (!hasRead && !permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
            <p className="text-lg font-medium">{t("page.accessDenied")}</p>
            <p className="text-sm text-muted-foreground">{t("page.noPermission")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (loading && !config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
            <p className="text-muted-foreground">{t("page.loading")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (error && !config) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <p className="text-destructive font-medium">{t("page.loadConfigFailed")}</p>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{error}</p>
            <Button
              onClick={() => {
                setLoading(true);
                void loadData(true);
              }}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  const stats: [string, number, typeof Lock, string, string][] = [
    [t("page.total"), interfaces.length, Lock, "bg-primary/10", "text-primary"],
    [tc("server"), countOf(MODE_SERVER), Server, "bg-blue-500/10", "text-blue-500"],
    [t("modes.client"), countOf(MODE_CLIENT), Users, "bg-purple-500/10", "text-purple-500"],
    [t("modes.siteToSite"), countOf(MODE_SITE_TO_SITE), ArrowLeftRight, "bg-green-500/10", "text-green-500"],
  ];

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Lock className="h-6 w-6 text-primary" />
              OpenVPN
            </h1>
            <p className="text-sm text-muted-foreground mt-1">{t("page.subtitle")}</p>
          </div>
          <div className="flex gap-2">
            {hasWrite && (
              <>
                <Button onClick={openWizard} disabled={refreshing}>
                  <Wand2 className="h-4 w-4 mr-2" />
                  {t("page.quickSetup")}
                </Button>
                <Button variant="outline" onClick={() => openModal(null)} disabled={refreshing}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("page.advancedCreate")}
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="icon"
              onClick={reload}
              disabled={loading || refreshing}
              aria-label={tc("refresh")}
            >
              <RefreshCw className={cn("h-4 w-4", (loading || refreshing) && "animate-spin")} />
            </Button>
          </div>
        </div>

        {/* A failed reload keeps the last config on screen and says so. */}
        <FormErrorLine message={error} />

        {/* Summary cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {stats.map(([label, count, Icon, background, color], index) => (
            <Card key={index} className="p-4">
              <div className="flex items-center gap-3">
                <div className={cn("p-2 rounded-md", background)}>
                  <Icon className={cn("h-4 w-4", color)} />
                </div>
                <div>
                  <div className="text-2xl font-semibold">{count}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Filter bar */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("page.searchPlaceholder")}
              placeholder={t("page.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select value={modeFilter} onValueChange={setModeFilter}>
            <SelectTrigger className="w-[180px]" aria-label={t("mode")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_MODES}>{t("modes.all")}</SelectItem>
              {openvpnValues(capabilities, "mode").map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {modeLabel(mode)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Table / Empty state */}
        {filteredInterfaces.length === 0 ? (
          <Card className="p-12">
            <div className="text-center space-y-3">
              <Lock className="h-12 w-12 text-muted-foreground/50 mx-auto" />
              <div className="text-lg font-medium">
                {interfaces.length === 0 ? t("page.emptyTitle") : t("page.noMatchTitle")}
              </div>
              <div className="text-sm text-muted-foreground">
                {interfaces.length === 0 ? t("page.emptyHint") : t("page.noMatchHint")}
              </div>
              {hasWrite && interfaces.length === 0 && (
                <Button onClick={openWizard} disabled={refreshing} className="mt-2">
                  <Wand2 className="h-4 w-4 mr-2" />
                  {t("page.quickSetup")}
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc("name")}</TableHead>
                  <TableHead>{t("mode")}</TableHead>
                  <TableHead>{tc("status")}</TableHead>
                  <TableHead>{t("local")}</TableHead>
                  <TableHead>{t("remote")}</TableHead>
                  <TableHead>{t("tabs.encryption")}</TableHead>
                  <TableHead>{tc("vrf")}</TableHead>
                  <TableHead className="text-right">{tc("actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInterfaces.map((iface) => (
                  <TableRow key={iface.name} className="cursor-pointer" onClick={() => setViewingInterface(iface)}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <Lock className="h-4 w-4 text-primary" />
                        <span>{iface.name}</span>
                      </div>
                      {iface.description && (
                        <div className="text-xs text-muted-foreground mt-0.5">{iface.description}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={modeBadgeVariant(iface.mode)}>{modeLabel(iface.mode)}</Badge>
                    </TableCell>
                    <TableCell>
                      {iface.disabled ? (
                        <Badge variant="secondary" className="bg-gray-500/10 text-gray-500">
                          {tc("disabled")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-green-600 border-green-600/30">
                          {t("active")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-mono">{localText(iface)}</TableCell>
                    <TableCell className="text-xs font-mono">{remoteText(iface)}</TableCell>
                    <TableCell className="text-xs">{encryptionText(iface)}</TableCell>
                    <TableCell className="text-xs">{iface.vrf || MISSING}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t("page.viewDetails")}
                          aria-label={t("page.viewDetails")}
                          onClick={() => setViewingInterface(iface)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        {hasWrite && iface.mode === MODE_SERVER && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title={t("export.title")}
                            aria-label={t("export.title")}
                            onClick={() => openExport(iface)}
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                        )}
                        {hasWrite && (
                          <>
                            {/* While the reload runs the row is stale: a dialog opened now would diff against it. */}
                            <Button
                              variant="ghost"
                              size="icon"
                              title={tc("edit")}
                              aria-label={tc("edit")}
                              onClick={() => openModal(iface)}
                              disabled={refreshing}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={tc("delete")}
                              aria-label={tc("delete")}
                              onClick={() => openConfirm({ kind: "interface", name: iface.name })}
                              disabled={refreshing}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </div>

      {/* Details drawer (read-only) */}
      <OpenvpnDetailsDrawer
        open={viewingInterface !== null}
        onOpenChange={(open) => !open && setViewingInterface(null)}
        interfaceData={viewingInterface}
      />

      {hasWrite && (
        <>
          <OpenvpnWizard key={wizardKey}
            open={wizardOpen}
            onOpenChange={setWizardOpen}
            onSuccess={reload}
            capabilities={capabilities}
            existingNames={existingNames}
          />
          <OpenvpnModal key={modalKey}
            open={modalOpen}
            onOpenChange={setModalOpen}
            onSuccess={reload}
            capabilities={capabilities}
            existingNames={existingNames}
            existing={editingInterface}
          />
          <ClientExportModal key={exportKey}
            open={exportOpen}
            onOpenChange={setExportOpen}
            interfaceData={exportingInterface}
          />
        </>
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}
