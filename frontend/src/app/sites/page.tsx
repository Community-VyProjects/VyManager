"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { LoadFailedLine } from "@/components/ui/load-failed-line";
import { PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { Toaster } from "@/components/ui/toaster";
import { Input } from "@/components/ui/input";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Building2,
  Users,
  RefreshCw,
  Plus,
  Search,
  ChevronRight,
  Server,
  MoreVertical,
  Pencil,
  Trash2,
  LogOut,
  User,
  Download,
  LayoutGrid,
  Table,
  KeyRound,
  Key,
  type LucideIcon,
} from "lucide-react";
import { useSession } from "@/lib/auth-client";
import { signOutFully } from "@/lib/logout";
import { Site, Instance, sessionService } from "@/lib/api/session";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { type InstanceEditorTab } from "@/lib/query-tabs";
import { useSessionStore } from "@/store/session-store";
import { useOrgStore } from "@/store/org-store";
import { OrgSwitcher } from "@/components/organizations/OrgSwitcher";
import { InstanceCard } from "@/components/sites/InstanceCard";
import { InstanceTableView } from "@/components/sites/InstanceTableView";
import { SiteOverview } from "@/components/sites/SiteOverview";
import { SiteUpdatesPanel } from "@/components/sites/SiteUpdatesPanel";
import { useSiteUpdates } from "@/hooks/useSiteUpdates";
import { reachabilityOf } from "@/lib/api/system-updates";
import { SiteModal } from "@/components/sites/SiteModal";
import { InstanceModal } from "@/components/sites/InstanceModal";
import { MoveInstanceModal } from "@/components/sites/MoveInstanceModal";
import {
  isSystemAdministrator,
  siteDeleteQuestion,
  sitesConfirmSubjectPresent,
  type SitesConfirmSubject,
} from "@/components/sites/sites-form";
import {
  MANAGED_SSH_USER,
  deleteInstance,
  deleteSite,
  deleteStopText,
  keyRemovalOffered,
  keyRemovalTicked,
  siteDeleteStopText,
  stoppedUnsaved,
  siteKeyRemovals,
  type RouterAccessReasonKey,
} from "@/components/sites/router-access";
import { BackupRestoreModal } from "@/components/session/BackupRestoreModal";
import { UserManagement } from "@/components/user-management/UserManagement";
import { AuthenticationSettings } from "@/components/authentication/AuthenticationSettings";
import { OrgManagement } from "@/components/organizations/OrgManagement";
import { ApiTokensPanel } from "@/components/tokens/ApiTokensPanel";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { LanguageSelector } from "@/components/ui/language-selector";
import { PartLoading } from "@/components/ui/part-loading";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lastSitesView, rememberSitesView, type SitesView } from "@/lib/site-overview-choices";
import { cn } from "@/lib/utils";
import { hideSiteInventory } from "@/lib/appliance";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

type NavSection = "sites" | "user-management" | "authentication" | "api-tokens" | "organizations";

/** The answer of one sites read, with the request it answers. */
interface SitesLoad {
  key: string;
  orgId: string | null;
  sites: Site[];
  error: string | null;
}

/** The answer of one instances read, with the request it answers. */
interface InstancesLoad {
  key: string;
  siteId: string;
  instances: Instance[];
  error: string | null;
}

/** A connect that is running, or the reason the last one failed. */
interface ConnectState {
  instanceId: string;
  running: boolean;
  error: string | null;
  /** The lists the page showed when it started: its error is shown only while they are still the ones shown. */
  shownKey: string;
}

const NO_SITES: Site[] = [];
const NO_INSTANCES: Instance[] = [];

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export default function SitesPage() {
  const router = useRouter();
  const t = useTranslations("sites");
  const ts = useTranslations("sidebar");
  const tc = useTranslations("common");
  const to = useTranslations("siteOverview");

  // Auth session
  const { data: session } = useSession();

  // Zustand store
  const { activeSession, loadSession, connectToInstance, disconnectFromInstance, appliance } =
    useSessionStore();

  // Organization context (org UI is suppressed for single-team deployments)
  const { orgUiVisible, activeOrgId, loaded: orgsLoaded, loadOrganizations } =
    useOrgStore();

  // Navigation state
  const [selectedSection, setSelectedSection] = useState<NavSection>("sites");
  // The site the user picked; the site shown is derived from it and the loaded list.
  const [pickedSiteId, setPickedSiteId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [instanceSearchQuery, setInstanceSearchQuery] = useState("");
  // The page is drawn in the browser only once the sites are read, so storage is there to ask.
  const [sitesView, setSitesView] = useState<SitesView>(lastSitesView);
  const [instanceViewMode, setInstanceViewMode] = useState<"cards" | "table">("cards");

  // Sites are read per organization, and again whenever `sitesReload` is bumped.
  const [sitesReload, setSitesReload] = useState(0);
  const [sitesLoad, setSitesLoad] = useState<SitesLoad | null>(null);
  const sitesKey = `${activeOrgId ?? ""}:${sitesReload}`;

  // Load the caller's organizations first; sites load (and reload) keyed on
  // the active org so a multi-org user's site list is org-scoped.
  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    if (!orgsLoaded) return;
    let stale = false;
    Promise.all([sessionService.listSites(), loadSession()])
      .then(([list]) => {
        if (!stale) setSitesLoad({ key: sitesKey, orgId: activeOrgId, sites: list, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        setSitesLoad({
          key: sitesKey,
          orgId: activeOrgId,
          sites: NO_SITES,
          error: answeredMessage(err, t("page.loadSitesFailed")),
        });
      });
    return () => {
      stale = true;
    };
  }, [orgsLoaded, activeOrgId, sitesKey, loadSession, t]);

  // The first answer also tells whether this deployment shows the site inventory at all.
  const modeReady = sitesLoad !== null;
  const sitesCurrent = sitesLoad !== null && sitesLoad.orgId === activeOrgId;
  const sites = sitesCurrent ? sitesLoad.sites : NO_SITES;
  const sitesError = sitesCurrent ? sitesLoad.error : null;
  const sitesLoading = sitesLoad?.key !== sitesKey;

  // After a reload the picked site is kept only while it is still listed, else the first is shown.
  const selectedSite = sites.find((site) => site.id === pickedSiteId) ?? sites[0] ?? null;
  const selectedSiteId = selectedSite?.id ?? null;

  // Instances are read per shown site, and again whenever `instancesReload` is bumped.
  const [instancesReload, setInstancesReload] = useState(0);
  const [instancesLoad, setInstancesLoad] = useState<InstancesLoad | null>(null);
  const instancesKey = `${selectedSiteId ?? ""}:${instancesReload}`;

  useEffect(() => {
    if (!selectedSiteId) return;
    let stale = false;
    sessionService
      .listInstances(selectedSiteId)
      .then((list) => {
        if (!stale) setInstancesLoad({ key: instancesKey, siteId: selectedSiteId, instances: list, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        setInstancesLoad({
          key: instancesKey,
          siteId: selectedSiteId,
          instances: NO_INSTANCES,
          error: answeredMessage(err, t("page.loadInstancesFailed")),
        });
      });
    return () => {
      stale = true;
    };
  }, [selectedSiteId, instancesKey, t]);

  const instancesCurrent = instancesLoad !== null && instancesLoad.siteId === selectedSiteId;
  const instances = instancesCurrent ? instancesLoad.instances : NO_INSTANCES;
  const instancesError = instancesCurrent ? instancesLoad.error : null;
  const instancesLoading = selectedSiteId !== null && instancesLoad?.key !== instancesKey;

  const reloadSites = () => setSitesReload((count) => count + 1);

  // Site-wide update/reachability fan-out (shared by the rollup panel and the
  // per-instance cards/table so the routers are only polled once).
  const {
    summary: updatesSummary,
    loading: updatesLoading,
    error: updatesError,
    refresh: refreshUpdates,
    statusById: updatesStatusById,
  } = useSiteUpdates(selectedSiteId);

  // The update and reachability rollup is read per site, not per list, so every re-read of the
  // instances reads it again too.
  const reloadInstances = () => {
    setInstancesReload((count) => count + 1);
    void refreshUpdates();
  };
  // The Refresh button, and a restore: a failed read of either list can be tried again.
  const reloadAll = () => {
    reloadSites();
    reloadInstances();
  };

  // Every site and instance write, and backup and restore, need a System Administrator, whatever
  // the role `GET /sites` reports on a site.
  const canManage = isSystemAdministrator(session?.user);

  const reachabilityFor = useCallback(
    (instanceId: string) => reachabilityOf(updatesStatusById.get(instanceId)),
    [updatesStatusById]
  );

  // Site and instance dialogs. Each subject stays set after its dialog closes, so the text does not
  // change while it animates out; a new `key` per open mounts a dialog seeded from its subject.
  const [siteEditor, setSiteEditor] = useState<{ key: number; existing: Site | null }>({ key: 0, existing: null });
  const [siteEditorOpen, setSiteEditorOpen] = useState(false);
  const [instanceEditor, setInstanceEditor] = useState<{ key: number; existing: Instance | null; tab: InstanceEditorTab }>({
    key: 0,
    existing: null,
    tab: "basic",
  });
  const [instanceEditorOpen, setInstanceEditorOpen] = useState(false);
  const [instanceMove, setInstanceMove] = useState<{ key: number; instance: Instance | null }>({ key: 0, instance: null });
  const [instanceMoveOpen, setInstanceMoveOpen] = useState(false);

  // Delete site, delete instance and disconnect share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<SitesConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Whether a delete takes the keys of what it deletes off their routers first: set each time a confirm opens.
  const [removeKey, setRemoveKey] = useState(false);
  // The instance whose key removal is not saved: the next try of the delete saves its router's whole configuration.
  const [saveFor, setSaveFor] = useState<string | null>(null);
  // The instances of a site are being counted for its delete question.
  const [counting, setCounting] = useState(false);

  const [connect, setConnect] = useState<ConnectState | null>(null);
  // A failed connect is shown on its row until the site shown changes, a list is reloaded, or a
  // dialog for that instance opens.
  const shownKey = `${sitesKey}|${instancesKey}`;
  const connectError =
    connect && !connect.running && connect.error !== null && connect.shownKey === shownKey
      ? { instanceId: connect.instanceId, message: connect.error }
      : null;
  const forgetConnectError = (instanceId: string) =>
    setConnect((current) => (current && !current.running && current.instanceId === instanceId ? null : current));

  // Full backup / restore
  const [backupRestoreOpen, setBackupRestoreOpen] = useState(false);

  // While a reload, a count or a connect runs, nothing that starts a change or opens a dialog is offered:
  // a dialog opened then would be seeded from the rows the reload is about to replace.
  const refreshing = sitesLoading || instancesLoading;
  const busy = refreshing || counting || connect?.running === true;

  const handleConnect = async (instance: Instance) => {
    if (busy) return;
    setConnect({ instanceId: instance.id, running: true, error: null, shownKey });
    try {
      await connectToInstance(instance.id);
    } catch (err) {
      setConnect({
        instanceId: instance.id,
        running: false,
        error: answeredMessage(err, t("page.connectFailed")),
        shownKey,
      });
      return;
    }
    setConnect(null);
    router.push("/");
  };

  const showSitesView = (view: SitesView) => {
    setSitesView(view);
    rememberSitesView(view);
  };

  const openFromOverview = (instanceId: string) => {
    if (busy) return;
    if (activeSession?.instance_id === instanceId) {
      router.push("/");
      return;
    }
    const instance = instances.find((one) => one.id === instanceId);
    if (instance) void handleConnect(instance);
  };

  const openSiteEditor = (existing: Site | null) => {
    if (!canManage) return;
    setSiteEditor((previous) => ({ key: previous.key + 1, existing }));
    setSiteEditorOpen(true);
  };

  const openInstanceEditor = (existing: Instance | null, tab: InstanceEditorTab = "basic") => {
    if (!canManage || !selectedSite) return;
    if (existing) forgetConnectError(existing.id);
    setInstanceEditor((previous) => ({ key: previous.key + 1, existing, tab }));
    setInstanceEditorOpen(true);
  };

  const openInstanceMove = (instance: Instance) => {
    if (!canManage) return;
    forgetConnectError(instance.id);
    setInstanceMove((previous) => ({ key: previous.key + 1, instance }));
    setInstanceMoveOpen(true);
  };

  const openConfirm = (subject: SitesConfirmSubject, removeKeyTicked = false) => {
    setConfirmSubject(subject);
    setRemoveKey(removeKeyTicked);
    setSaveFor(null);
    setConfirmOpen(true);
  };

  const openDeleteSite = async (site: Site) => {
    if (!canManage || busy) return;
    // The instances are read now, so the reload after the delete cannot reword the question. A failed
    // read asks the plain question and offers no removal.
    let listed: Instance[] | null = null;
    setCounting(true);
    try {
      listed = await sessionService.listInstances(site.id);
    } catch {
      listed = null;
    } finally {
      setCounting(false);
    }
    openConfirm(
      {
        kind: "site",
        id: site.id,
        name: site.name,
        instanceCount: listed?.length ?? null,
        keyRemovals: siteKeyRemovals(listed ?? []),
      },
      keyRemovalTicked(listed ?? []),
    );
  };

  const openDeleteInstance = (instance: Instance) => {
    if (!canManage) return;
    forgetConnectError(instance.id);
    openConfirm(
      {
        kind: "instance",
        id: instance.id,
        name: instance.name,
        keyRemovalOffered: keyRemovalOffered(instance),
      },
      keyRemovalTicked([instance]),
    );
  };

  const openDisconnect = (instance: Instance) => {
    if (activeSession?.instance_id !== instance.id) return;
    openConfirm({ kind: "disconnect", id: instance.id, name: instance.name });
  };

  const handleInstanceSuccess = () => {
    reloadInstances();
    void loadSession();
  };

  // The lines a delete that stopped at a key removal, or after one, is told in.
  const removalTexts = {
    reason: (key: RouterAccessReasonKey) => t(`routerAccess.reasons.${key}`),
    unsaved: t("routerAccess.unsaved"),
    removeFailed: t("routerAccess.removeFailed"),
    untick: t("routerAccess.removeUntick"),
    untickUnsaved: t("routerAccess.removeUntickUnsaved"),
  };

  const deleteLabel = removeKey && saveFor !== null ? t("routerAccess.saveAndDelete") : tc("delete");

  const pageConfirm = (subject: SitesConfirmSubject): PageConfirmAction => {
    switch (subject.kind) {
      case "site": {
        const question = siteDeleteQuestion(subject.instanceCount);
        return {
          title: t("deleteSite"),
          description:
            question.key === "deleteConfirm"
              ? t.rich("deleteConfirm", { name: subject.name, strong })
              : t.rich("confirm.deleteSiteWithInstances", { name: subject.name, count: question.count, strong }),
          option:
            subject.keyRemovals.length > 0
              ? {
                  label: t("routerAccess.removeKeys", { user: MANAGED_SSH_USER }),
                  checked: removeKey,
                  onCheckedChange: setRemoveKey,
                }
              : undefined,
          confirmLabel: deleteLabel,
          failedMessage: t("confirm.deleteSiteFailed"),
          destructive: true,
          // A key a router does not give up deletes nothing: the box can be unticked to delete anyway.
          run: async () => {
            const stop = await deleteSite(subject.id, removeKey ? subject.keyRemovals : [], saveFor);
            if (!stop) return;
            setSaveFor(stop.at === "removal" && stoppedUnsaved(stop) ? stop.instanceId : null);
            // A removal that ran may have cleared its instance's key, also where the router held none.
            reloadInstances();
            throw new Error(
              siteDeleteStopText(stop, {
                ...removalTexts,
                forInstance: (name, failure) => t("routerAccess.removeFailedFor", { name, failure }),
                deleteFailed: t("confirm.deleteSiteFailed"),
                keyRemoved: t("routerAccess.keysRemovedSiteKept", { count: stop.removed }),
              }),
            );
          },
          onSuccess: reloadSites,
        };
      }
      case "instance":
        return {
          title: t("deleteInstance"),
          description: t.rich("deleteConfirm", { name: subject.name, strong }),
          option: subject.keyRemovalOffered
            ? {
                label: t("routerAccess.removeKey", { user: MANAGED_SSH_USER }),
                checked: removeKey,
                onCheckedChange: setRemoveKey,
              }
            : undefined,
          confirmLabel: deleteLabel,
          failedMessage: t("confirm.deleteInstanceFailed"),
          destructive: true,
          run: async () => {
            const stop = await deleteInstance(subject.id, subject.keyRemovalOffered && removeKey, saveFor);
            if (!stop) return;
            setSaveFor(stoppedUnsaved(stop) ? subject.id : null);
            // The instance is still listed; a removal that ran may have cleared its key.
            if (stop.at === "delete" || "unsaved" in stop.stop) handleInstanceSuccess();
            throw new Error(
              deleteStopText(stop, {
                ...removalTexts,
                deleteFailed: t("confirm.deleteInstanceFailed"),
                keyRemoved: t("routerAccess.keyRemovedInstanceKept"),
              }),
            );
          },
          onSuccess: handleInstanceSuccess,
        };
      case "disconnect":
        return {
          title: t("disconnect"),
          description: t.rich("confirm.disconnect", { name: subject.name, strong }),
          confirmLabel: t("disconnect"),
          failedMessage: t("confirm.disconnectFailed"),
          run: answeredRun(disconnectFromInstance, t("confirm.disconnectFailed")),
        };
    }
  };

  // The page stays mounted across a reload: a subject the reload dropped closes the confirm.
  const subjectPresent =
    !!confirmSubject &&
    sitesConfirmSubjectPresent(confirmSubject, {
      siteIds: sites.map((site) => site.id),
      instanceIds: instances.map((instance) => instance.id),
      activeInstanceId: activeSession?.instance_id ?? null,
    });
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const handleLogout = async () => {
    await signOutFully(activeSession ? () => disconnectFromInstance() : undefined);
  };

  useEffect(() => {
    if (!modeReady) return;
    if (hideSiteInventory(appliance)) {
      router.replace("/administration");
    }
  }, [modeReady, appliance, router]);

  const filteredSites = sites.filter((site) => {
    const query = searchQuery.toLowerCase();
    return (
      site.name.toLowerCase().includes(query) ||
      site.description?.toLowerCase().includes(query)
    );
  });

  const filteredInstances = instances.filter((instance) => {
    const query = instanceSearchQuery.toLowerCase();
    return (
      instance.name.toLowerCase().includes(query) ||
      instance.host.toLowerCase().includes(query) ||
      instance.description?.toLowerCase().includes(query)
    );
  });

  if (!modeReady || hideSiteInventory(appliance)) {
    return null;
  }

  // Authentication and organizations are System Administrator screens: every one of their backend
  // routes refuses anyone else. User management holds each user's own two-factor settings (the
  // panel gates its users and instances tabs itself), and API tokens are each user's own.
  const navItems: { section: NavSection; icon: LucideIcon; label: string }[] = [
    { section: "sites", icon: Building2, label: t("page.navSites") },
    { section: "user-management", icon: Users, label: t("page.navUserManagement") },
    ...(canManage
      ? [{ section: "authentication" as const, icon: KeyRound, label: t("page.navAuthentication") }]
      : []),
    { section: "api-tokens", icon: Key, label: t("page.navApiTokens") },
    ...(canManage
      ? [{ section: "organizations" as const, icon: Building2, label: t("page.navOrganizations") }]
      : []),
  ];
  // A section that is not offered (any more) resolves to the sites.
  const shownSection: NavSection = navItems.some((item) => item.section === selectedSection) ? selectedSection : "sites";

  return (
    <SplitPage className="h-screen overflow-y-hidden bg-background">
      {/* Left Navigation */}
      <SplitPageSide className="w-64 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center">
                <Image
                  src="/vy-icon.png"
                  alt={tc("logoAlt")}
                  width={40}
                  height={40}
                  className="object-contain"
                  loader={({ src }) => src}
                />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("page.title")}</h2>
                <p className="text-xs text-muted-foreground">{t("page.subtitle")}</p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Navigation Items */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {/* Organization switcher (multi-org users only) */}
              {orgUiVisible && (
                <div className="pb-2">
                  <OrgSwitcher />
                </div>
              )}
              {navItems.map(({ section, icon: Icon, label }) => {
                const current = shownSection === section;
                return (
                  <button
                    key={section}
                    type="button"
                    onClick={() => setSelectedSection(section)}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 text-left rounded-lg px-3 py-3 transition-all",
                      current
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <span className={cn("rounded-md p-1.5", current ? "bg-primary/10" : "bg-muted")}>
                      <Icon className={cn("h-4 w-4", current ? "text-primary" : "text-muted-foreground")} />
                    </span>
                    <span className="font-medium text-sm">{label}</span>
                    {current && <ChevronRight className="h-4 w-4 text-primary ml-auto" />}
                  </button>
                );
              })}
            </div>
          </ScrollArea>

          {/* Theme Selector */}
          <div className="border-t border-border p-4 pt-4 space-y-2">
            <ThemeSelector />
            <LanguageSelector />
          </div>

          {/* User Info & Logout */}
          <div className="p-4 pt-0">
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="flex items-center gap-2 mb-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
                  <User className="h-4 w-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-foreground truncate">
                    {session?.user?.name || session?.user?.email || ts("userFallback")}
                  </p>
                  {canManage && (
                    <p className="text-[10px] text-muted-foreground truncate">
                      {t("page.systemAdministrator")}
                    </p>
                  )}
                </div>
              </div>
              <Button
                onClick={handleLogout}
                variant="outline"
                className="w-full justify-center gap-2 text-xs"
                size="sm"
              >
                <LogOut className="h-3 w-3" />
                {ts("logout")}
              </Button>
            </div>
          </div>
      </SplitPageSide>

        {/* Middle Submenu - Site List */}
        {shownSection === "sites" && (
          <SplitPageSide className="w-80 bg-card">
            <div className="p-6 pb-4">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">{t("page.navSites")}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {t("page.siteCount", { count: sites.length })}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={reloadAll}
                  disabled={busy}
                  className="h-8 w-8"
                  aria-label={tc("refresh")}
                >
                  <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                </Button>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={t("page.searchSites")}
                  placeholder={t("page.searchSites")}
                  className="pl-9"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Add Site Button */}
              {canManage && (
                <Button
                  className="w-full mt-3 gap-2"
                  onClick={() => openSiteEditor(null)}
                  disabled={busy}
                >
                  <Plus className="h-4 w-4" />
                  {t("page.addSite")}
                </Button>
              )}

              {/* Backup & Restore */}
              {canManage && (
                <div className="mt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-2"
                    onClick={() => setBackupRestoreOpen(true)}
                    disabled={busy}
                  >
                    <Download className="h-3 w-3" />
                    {t("page.backupRestore")}
                  </Button>
                </div>
              )}
            </div>

            <Separator />

            {/* Site List */}
            <ScrollArea className="flex-1 px-3 min-h-0">
              {!sitesCurrent ? (
                <PartLoading />
              ) : sitesError ? (
                <div className="py-3">
                  <LoadFailedLine message={sitesError} onRetry={reloadSites} busy={sitesLoading} />
                </div>
              ) : filteredSites.length === 0 ? (
                <div className="p-4 text-center">
                  <p className="text-sm text-muted-foreground">
                    {searchQuery ? t("page.noSitesFound") : t("page.noSitesYet")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1 py-3">
                  {filteredSites.map((site, idx) => (
                    <div key={site.id}>
                    {orgUiVisible && site.org_name &&
                      (idx === 0 ||
                        filteredSites[idx - 1].org_name !== site.org_name) && (
                        <div className="flex items-center gap-1.5 px-2 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <Building2 className="h-3 w-3" />
                          {site.org_name}
                        </div>
                      )}
                    <div
                      className={cn(
                        "w-full rounded-lg transition-all relative",
                        selectedSite?.id === site.id
                          ? "bg-accent text-accent-foreground shadow-sm"
                          : "hover:bg-accent/50"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setPickedSiteId(site.id)}
                        aria-current={selectedSite?.id === site.id ? "true" : undefined}
                        className="flex w-full items-start gap-3 text-left px-3 py-3 pr-10"
                      >
                        <span className={cn(
                          "mt-0.5 rounded-md p-1.5",
                          selectedSite?.id === site.id ? "bg-primary/10" : "bg-muted"
                        )}>
                          <Building2 className={cn(
                            "h-4 w-4",
                            selectedSite?.id === site.id ? "text-primary" : "text-muted-foreground"
                          )} />
                        </span>
                        <span className="block flex-1 min-w-0">
                          <span className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-medium text-sm truncate">
                              {site.name}
                            </span>
                            {selectedSite?.id === site.id && (
                              <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                            )}
                          </span>
                          {site.description && (
                            <span className="block text-xs text-muted-foreground truncate">
                              {site.description}
                            </span>
                          )}
                        </span>
                      </button>

                      {/* Site Management Dropdown */}
                      {canManage && (
                        <div className="absolute top-2 right-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 p-0"
                                disabled={busy}
                                aria-label={t("actionsFor", { name: site.name })}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => openSiteEditor(site)}>
                                <Pencil className="h-4 w-4 mr-2" />
                                {t("editSite")}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => void openDeleteSite(site)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                {t("deleteSite")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
                    </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </SplitPageSide>
        )}

        {/* Right Main Content - Instances */}
        <SplitPageContent className="flex flex-col">
          {shownSection === "sites" && selectedSite ? (
            <Tabs
              value={sitesView}
              onValueChange={(view) => showSitesView(view as SitesView)}
              className="min-h-0 flex-1 gap-0"
            >
              {/* Header */}
              <div className={cn("p-6 border-b border-border", sitesView === "overview" ? "pb-0" : "pb-4")}>
                <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                  <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                    <h1 className="text-2xl font-bold text-foreground">
                      {selectedSite.name}
                    </h1>
                    {selectedSite.description && (
                      <p className="text-sm text-muted-foreground mt-2">
                        {selectedSite.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <Button
                        className="gap-2"
                        onClick={() => openInstanceEditor(null)}
                        disabled={busy}
                      >
                        <Plus className="h-4 w-4" />
                        {t("addInstance")}
                      </Button>
                    )}
                  </div>
                </div>

                <TabsList
                  aria-label={to("tabs.label")}
                  className={cn("rounded-none bg-transparent p-0", sitesView === "instances" && "mb-4")}
                >
                  {(["overview", "instances"] as const).map((view) => (
                    <TabsTrigger
                      key={view}
                      value={view}
                      className="rounded-none border-0 border-b-2 border-transparent px-4 pb-2.5 focus-visible:bg-accent/50 focus-visible:outline-none focus-visible:ring-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:border-primary dark:data-[state=active]:bg-transparent"
                    >
                      {to(`tabs.${view}`)}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {/* Updates rollup */}
                {sitesView === "instances" && instances.length > 0 && (
                  <div className="mb-3">
                    <SiteUpdatesPanel
                      summary={updatesSummary}
                      loading={updatesLoading}
                      error={updatesError}
                      onRefresh={refreshUpdates}
                    />
                  </div>
                )}

                {/* Search and View Toggle */}
                {sitesView === "instances" && instances.length > 0 && (
                  <div className="flex items-center gap-3">
                    {/* Search Input */}
                    <div className="relative flex-1 max-w-sm">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        aria-label={t("page.searchInstances")}
                        placeholder={t("page.searchInstances")}
                        className="pl-9"
                        value={instanceSearchQuery}
                        onChange={(e) => setInstanceSearchQuery(e.target.value)}
                      />
                    </div>

                    {/* View Toggle */}
                    <div className="flex items-center gap-1 rounded-lg border border-border p-1">
                      <Button
                        variant={instanceViewMode === "cards" ? "secondary" : "ghost"}
                        size="sm"
                        className="h-8 px-3"
                        onClick={() => setInstanceViewMode("cards")}
                        aria-label={t("page.cardsView")}
                        aria-pressed={instanceViewMode === "cards"}
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </Button>
                      <Button
                        variant={instanceViewMode === "table" ? "secondary" : "ghost"}
                        size="sm"
                        className="h-8 px-3"
                        onClick={() => setInstanceViewMode("table")}
                        aria-label={t("page.tableView")}
                        aria-pressed={instanceViewMode === "table"}
                      >
                        <Table className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* The shown view: the live overview, or the instances as a grid or table */}
              <TabsContent key={sitesView} value={sitesView} className="min-h-0 overflow-auto p-6">
                {!instancesCurrent ? (
                  <PaneLoading />
                ) : instancesError ? (
                  <PaneLoadFailed message={instancesError} onRetry={reloadInstances} busy={instancesLoading} />
                ) : instances.length === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <div className="text-center">
                      <Server className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("page.noInstances")}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {t("page.noInstancesDescription")}
                      </p>
                    </div>
                  </div>
                ) : sitesView === "overview" ? (
                  // A new key per read of the list: an edited router is then read with its new settings.
                  <SiteOverview
                    key={instancesLoad?.key}
                    siteId={selectedSite.id}
                    connectingId={connect?.running ? connect.instanceId : null}
                    connectError={connectError}
                    busy={busy}
                    onOpen={openFromOverview}
                  />
                ) : filteredInstances.length === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <div className="text-center">
                      <Search className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {t("page.noInstancesFound")}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {t("page.noInstancesMatch")}
                      </p>
                    </div>
                  </div>
                ) : instanceViewMode === "table" ? (
                  <InstanceTableView
                    instances={filteredInstances}
                    isActiveInstance={(id) => activeSession?.instance_id === id}
                    canManage={canManage}
                    reachability={reachabilityFor}
                    connectingId={connect?.running ? connect.instanceId : null}
                    connectError={connectError}
                    busy={busy}
                    onConnect={handleConnect}
                    onDisconnect={openDisconnect}
                    onEdit={openInstanceEditor}
                    onMove={openInstanceMove}
                    onDelete={openDeleteInstance}
                  />
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4">
                    {filteredInstances.map((instance) => (
                      <InstanceCard
                        key={instance.id}
                        instance={instance}
                        isActive={activeSession?.instance_id === instance.id}
                        canManage={canManage}
                        reachability={reachabilityFor(instance.id)}
                        connecting={connect?.running === true && connect.instanceId === instance.id}
                        connectError={connectError?.instanceId === instance.id ? connectError.message : null}
                        busy={busy}
                        onConnect={handleConnect}
                        onDisconnect={openDisconnect}
                        onEdit={openInstanceEditor}
                        onMove={openInstanceMove}
                        onDelete={openDeleteInstance}
                      />
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          ) : shownSection === "user-management" ? (
            <div className="flex-1 overflow-auto p-6">
              <UserManagement />
            </div>
          ) : shownSection === "authentication" ? (
            <div className="flex-1 overflow-auto p-6">
              <AuthenticationSettings />
            </div>
          ) : shownSection === "api-tokens" ? (
            <div className="flex-1 overflow-auto p-6">
              <ApiTokensPanel />
            </div>
          ) : shownSection === "organizations" ? (
            <div className="flex-1 overflow-auto p-6">
              <OrgManagement />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <Building2 className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold text-foreground mb-2">
                  {t("page.selectSite")}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {t("page.selectSiteDescription")}
                </p>
              </div>
            </div>
          )}
        </SplitPageContent>

      {/* Site Modals */}
      <SiteModal
        key={`site-${siteEditor.key}`}
        open={siteEditorOpen}
        onOpenChange={setSiteEditorOpen}
        onSuccess={reloadSites}
        existing={siteEditor.existing}
      />

      {/* Instance Modals */}
      {selectedSite && (
        <>
          <InstanceModal
            key={`instance-${instanceEditor.key}`}
            open={instanceEditorOpen}
            onOpenChange={setInstanceEditorOpen}
            onSuccess={handleInstanceSuccess}
            existing={instanceEditor.existing}
            site={selectedSite}
            initialTab={instanceEditor.tab}
          />
          <MoveInstanceModal
            key={`move-${instanceMove.key}`}
            open={instanceMoveOpen}
            onOpenChange={setInstanceMoveOpen}
            onSuccess={handleInstanceSuccess}
            instance={instanceMove.instance}
            currentSite={selectedSite}
            allSites={sites}
          />
        </>
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />

      {/* Full Backup & Restore Modal */}
      {/* Open, it stays although the session is gone: a restore that replaces everything ends this login, and its result is shown once. */}
      {(canManage || backupRestoreOpen) && (
        <BackupRestoreModal
          open={backupRestoreOpen}
          onOpenChange={setBackupRestoreOpen}
          onRestored={reloadAll}
        />
      )}

      <Toaster />
    </SplitPage>
  );
}
