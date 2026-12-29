"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, Save, Edit3, X } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadFailedLine } from "@/components/ui/load-failed-line";
import { ScreenLoading } from "@/components/layout/PageStates";
import { answeredMessage } from "@/lib/api-error";
import { Github, Globe, MessageCircle, Sparkles, ArrowUpCircle, Tag } from "lucide-react";
import { authClient, useSession } from "@/lib/auth-client";
import { askLogin } from "@/lib/session-ready";
import { useSessionStore } from "@/store/session-store";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { sessionService } from "@/lib/api/session";
import { shouldRedirectToSites } from "@/lib/appliance";
import { dashboardService, DashboardCard, DashboardLayout } from "@/lib/api/dashboard";
import {
  compactLayout,
  cardPixelHeight,
  DEFAULT_HEIGHT,
  GRID_COLUMNS,
  ROW_UNIT,
} from "@/lib/dashboard-layout";
import { versionService, VersionCheckResponse } from "@/lib/api/version";
import { InterfaceStatisticsCard } from "@/components/dashboard/InterfaceStatisticsCard";
import { SystemInfoCard } from "@/components/dashboard/SystemInfoCard";
import { WireGuardPeersCard } from "@/components/dashboard/WireGuardPeersCard";
import { NetworkSpeedCard } from "@/components/dashboard/NetworkSpeedCard";
import { PppoeStatsCard } from "@/components/dashboard/PppoeStatsCard";
import { QoSStatsCard } from "@/components/dashboard/QoSStatsCard";
import { OpenVpnCard } from "@/components/dashboard/OpenVpnCard";
import { VrrpStatusCard } from "@/components/dashboard/VrrpStatusCard";
import { BgpStatusCard } from "@/components/dashboard/BgpStatusCard";
import { IpsecCard } from "@/components/dashboard/IpsecCard";
import { HardwareSensorsCard } from "@/components/dashboard/HardwareSensorsCard";
import { TransceiverHealthCard } from "@/components/dashboard/TransceiverHealthCard";
import { FirewallHitsCard } from "@/components/dashboard/FirewallHitsCard";
import { AddCardModal } from "@/components/dashboard/AddCardModal";
import { ConnectFirstInstance } from "@/components/dashboard/ConnectFirstInstance";
import { RouterSetupPrompt } from "@/components/dashboard/RouterSetupPrompt";
import {
  DndContext,
  DragEndEvent,
  DragStartEvent,
  DragOverlay,
  closestCorners,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { DashboardDataProvider } from "@/contexts/DashboardDataContext";

// Sortable card wrapper component
function SortableCard({ card, children }: { card: DashboardCard; children: React.ReactNode }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id: card.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`h-full ${isDragging ? "cursor-grabbing" : "cursor-grab"} ${
        isOver ? "ring-2 ring-primary ring-offset-2" : ""
      }`}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  );
}

// Droppable column overlay (for drag targeting only)
function DroppableColumnOverlay({
  columnId,
  editMode,
  isDragging,
}: {
  columnId: string;
  editMode: boolean;
  hasCards: boolean;
  isDragging: boolean;
}) {
  const t = useTranslations("dashboard");
  const { setNodeRef, isOver } = useDroppable({ id: columnId });

  if (!editMode) return null;

  const columnNumber = parseInt(columnId.split("-")[1]) + 1;

  return (
    <div
      ref={setNodeRef}
      className={`relative h-full min-h-[800px] rounded-lg transition-all ${
        isOver
          ? "bg-primary/30 border-4 border-primary border-solid shadow-2xl"
          : isDragging
            ? "border-2 border-dashed border-primary/50 bg-primary/5"
            : "border-2 border-dashed border-border/20 bg-transparent"
      }`}
    >
      <div className={`flex flex-col items-center justify-center h-full text-lg font-bold pointer-events-none ${
        isDragging ? "opacity-100 text-primary" : "opacity-30 text-muted-foreground"
      }`}>
        <div>{t("page.column", { number: columnNumber })}</div>
        {isDragging && <div className="text-sm font-normal mt-2">{t("page.dropHere")}</div>}
      </div>
    </div>
  );
}

// The one empty list: a dashboard read as empty and one not read yet hold the same cards, so neither is a change.
const NO_CARDS: DashboardCard[] = [];

export default function Home() {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const tm = useTranslations("miscLib");
  const router = useRouter();
  const [isChecking, setIsChecking] = useState(true);
  const { data: session, isPending } = useSession();
  // The login by its user, not by the hook's object: that is a new one on each of its reads (a
  // return to the browser tab is one), and none of them may load the page again over unsaved cards.
  const userId = session?.user?.id;
  const { activeSession, loadSession, appliance, error: sessionError, errorKey: sessionErrorKey } = useSessionStore();
  const instanceId = activeSession?.instance_id ?? null;
  const sessionSince = activeSession?.connected_at ?? "";
  // null = not determined yet; true = no instance exists anywhere the user can see
  const [noInstances, setNoInstances] = useState<boolean | null>(null);

  // Dashboard state
  const [heldCards, setCards] = useState<DashboardCard[]>(NO_CARDS);
  // The cards as last read or saved: any other list on screen is an unsaved change.
  const [savedCards, setSavedCards] = useState<DashboardCard[]>(NO_CARDS);
  // Whose layout, of which router: the backend keeps one for each pair. Known once this page's
  // check of the session is through, so the layout is not asked of a session about to be made again.
  const layoutOf = !isChecking && instanceId ? JSON.stringify([userId ?? "", instanceId]) : null;
  // The pair the held layout was read for. An unread layout is not an empty one, and another
  // router's or user's is not this one's: nothing of it is shown, edited, or saved over this one's.
  const [layoutFor, setLayoutFor] = useState<string | null>(null);
  const layoutLoaded = layoutOf !== null && layoutFor === layoutOf;
  const cards = layoutLoaded ? heldCards : NO_CARDS;
  const hasUnsavedChanges = layoutLoaded && heldCards !== savedCards;
  // Only the newest read of the layout answers, and only for the pair the page is on by then.
  const layoutRead = useRef(0);
  const layoutWanted = useRef<string | null>(null);
  // The layout the edit mode was turned on for: it does not carry over to another router's or user's.
  const [editFor, setEditFor] = useState<string | null>(null);
  const [addCardModalOpen, setAddCardModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // `text` is the backend's own, "" when it gave none. Translated where it is shown: a language
  // switch must not read the layout again over unsaved cards.
  const [layoutError, setLayoutError] = useState<{ failed: "load" | "save"; text: string } | null>(null);
  // Cancel's read of the saved layout is running. One at a time, and no save beside it: a second
  // answer landing after the first would replace cards the user has begun to edit.
  const [layoutReading, setLayoutReading] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  // The card being dragged, while it is one of the cards on screen: a layout read under a drag ends it.
  const draggedCard = activeId ? cards.find((card) => card.id === activeId) : undefined;
  const {
    canWrite,
    isLoading: permissionsLoading,
    error: permissionsError,
    retry: retryPermissions,
    isAsking: permissionsAsking,
  } = usePermissions();
  const canEditDashboard = canWrite(FeatureGroup.DASHBOARD);
  // Editing ends with the permission: an answer that takes it away leaves no card to drag and no save to lose.
  const editMode = layoutLoaded && editFor === layoutOf && canEditDashboard;
  const toggleEdit = () => {
    setAddCardModalOpen(false);
    setEditFor(editMode ? null : layoutOf);
  };
  const [versionInfo, setVersionInfo] = useState<VersionCheckResponse | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  );

  // Load the dashboard layout of the user and router `of`
  const loadDashboard = useCallback(async (of: string): Promise<void> => {
    layoutRead.current += 1;
    const mine = layoutRead.current;
    const stillWanted = () => mine === layoutRead.current && of === layoutWanted.current;
    try {
      const response = await dashboardService.getLayout();
      if (!stillWanted()) return;
      if (response.exists && response.layout) {
        // Backfill span/height for cards saved before those fields existed,
        // then compact so legacy row-index positions reflow into the row-unit grid.
        const normalized = (response.layout.cards || []).map((card) => {
          const span =
            card.span ??
            (card.type === "interface-statistics" || card.type === "network-speed" ? 2 : 1);
          const height = card.height ?? DEFAULT_HEIGHT;
          return { ...card, span, height };
        });
        const read = compactLayout(normalized);
        setCards(read);
        setSavedCards(read);
      } else {
        setCards(NO_CARDS);
        setSavedCards(NO_CARDS);
      }
      setLayoutFor(of);
      setLayoutError(null);
    } catch (err) {
      if (!stillWanted()) return;
      setLayoutError({ failed: "load", text: answeredMessage(err, "") });
    }
  }, []);

  useEffect(() => {
    const checkAndRedirect = async () => {
      if (isPending) {
        return;
      }

      // useSession can be empty for a tick after sign-in, so the server is asked. A login that
      // is gone leaves nothing to load, and SessionWatch sends the page to the login page; an
      // ask that failed loads on, and each read below reports its own failure.
      if (!userId && (await askLogin((signal) => authClient.getSession({ fetchOptions: { signal } }))) === "out") {
        return;
      }

      await loadSession();

      const currentSession = useSessionStore.getState().activeSession;
      const appliance = useSessionStore.getState().appliance;
      if (!currentSession) {
        if (appliance) {
          setNoInstances(false);
          setIsChecking(false);
          return;
        }
        // Disconnected. Distinguish "no instance exists anywhere" (render the
        // zero-instance panel) from "instances exist but none is connected"
        // (send the user to the site manager to pick one).
        try {
          const sites = await sessionService.listSites();
          let instanceCount = 0;
          if (sites.length > 0) {
            const instanceLists = await Promise.all(
              sites.map((site) => sessionService.listInstances(site.id).catch(() => []))
            );
            instanceCount = instanceLists.reduce((sum, list) => sum + list.length, 0);
          }
          if (instanceCount === 0) {
            setNoInstances(true);
          } else if (shouldRedirectToSites(appliance, false)) {
            setNoInstances(false);
            router.push("/sites");
          }
        } catch {
          // Cannot determine - fall back to the site manager as before
          setNoInstances(false);
          if (shouldRedirectToSites(appliance, false)) {
            router.push("/sites");
          }
        }
        setIsChecking(false);
        return;
      }

      // Check for version updates
      versionService.checkVersion().then(setVersionInfo).catch(() => {});

      setIsChecking(false);
    };

    checkAndRedirect();
  }, [router, userId, isPending, loadSession]);

  useEffect(() => {
    layoutWanted.current = layoutOf;
  }, [layoutOf]);

  // The layout is read once the session is known, and again when the router or the user changes
  // under the page (another tab connected elsewhere, or signed in as someone else). A layout already
  // held for the pair is kept, unsaved cards included; one that failed is asked for again when the
  // session is made anew. The API answers empty when none is saved.
  useEffect(() => {
    if (layoutOf !== null && layoutFor !== layoutOf) void loadDashboard(layoutOf);
  }, [layoutOf, layoutFor, sessionSince, loadDashboard]);

  if (isPending || isChecking) {
    return <ScreenLoading />;
  }

  if (!activeSession) {
    if (noInstances) {
      return (
        <AppLayout allowWithoutInstance>
          <ConnectFirstInstance />
        </AppLayout>
      );
    }
    if (appliance) {
      return (
        <AppLayout allowWithoutInstance>
          <div className="flex min-h-[60vh] items-center justify-center p-8">
            <p className="text-sm text-muted-foreground text-center max-w-md">
              {(sessionErrorKey ? tm(sessionErrorKey) : sessionError) || t("routerUnreachable")}
            </p>
          </div>
        </AppLayout>
      );
    }
    // Instances exist but none is connected - redirect to /sites is in flight
    return <ScreenLoading />;
  }

  // Handler functions
  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const handleDragCancel = () => {
    setActiveId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    setActiveId(null);

    if (!over) {
      return;
    }

    const activeCard = cards.find((c) => c.id === active.id);
    if (!activeCard) {
      return;
    }

    const cardSpan = activeCard.span || 1;
    let targetColumn = 0;
    // Tentative vertical position that steers compaction: a card dropped onto
    // another takes a slot just above it; a column-overlay drop goes to the top.
    let tentativePosition = 0;

    // Check if dropped on a column zone
    const columnMatch = over.id.toString().match(/^column-(\d+)$/);
    if (columnMatch) {
      targetColumn = parseInt(columnMatch[1]);
      tentativePosition = -1; // top of the column
    } else {
      // Check if dropped on another card
      const overCard = cards.find((c) => c.id === over.id);
      if (!overCard) {
        return;
      }

      // Don't do anything if dropping on itself
      if (activeCard.id === overCard.id) {
        return;
      }

      // Take the target card's column and insert just above its position.
      targetColumn = overCard.column;
      tentativePosition = overCard.position - 0.5;
    }

    // Clamp the start column so the card's span fits within the grid width.
    const maxStartColumn = GRID_COLUMNS - cardSpan;
    targetColumn = Math.min(Math.max(targetColumn, 0), maxStartColumn);

    const updatedCards = cards.map((c) =>
      c.id === activeCard.id ? { ...c, column: targetColumn, position: tentativePosition } : c
    );

    setCards(compactLayout(updatedCards));
  };

  const handleAddCard = (cardType: string) => {
    // Determine default span based on card type
    let defaultSpan = 1;
    if (cardType === "interface-statistics") {
      defaultSpan = 2;
    }
    if (cardType === "network-speed") {
      defaultSpan = 2;
    }
    if (cardType === "qos-statistics") {
      defaultSpan = 2;
    }
    if (cardType === "openvpn-status") {
      defaultSpan = 2;
    }
    if (cardType === "vrrp-status") {
      defaultSpan = 2;
    }
    if (cardType === "bgp-status") {
      defaultSpan = 2;
    }
    if (cardType === "ipsec-status") {
      defaultSpan = 2;
    }
    if (cardType === "firewall-hits") {
      defaultSpan = 2;
    }
    // system-info defaults to 1 column (already set above)

    // Append at the bottom of column 0 (large tentative position) and let
    // compaction settle it into the first free slot.
    const newCard: DashboardCard = {
      id: `card-${Date.now()}`,
      type: cardType,
      column: 0,
      position: Number.MAX_SAFE_INTEGER,
      span: defaultSpan,
      height: DEFAULT_HEIGHT,
    };

    setCards(compactLayout([...cards, newCard]));
  };

  const handleRemoveCard = (cardId: string) => {
    setCards(compactLayout(cards.filter((c) => c.id !== cardId)));
  };

  const handleCardSpanChange = (cardId: string, newSpan: number) => {
    setCards(
      compactLayout(
        cards.map((c) => (c.id === cardId ? { ...c, span: newSpan } : c))
      )
    );
  };

  const handleCardHeightChange = (cardId: string, newHeight: number) => {
    setCards(
      compactLayout(
        cards.map((c) => (c.id === cardId ? { ...c, height: newHeight } : c))
      )
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setLayoutError(null);
    // The answer counts only while the page is still on the layout that was sent: not after the
    // router or the user changed, or another read of the layout replaced the cards.
    const of = layoutOf;
    const read = layoutRead.current;
    const sent = () => of === layoutWanted.current && read === layoutRead.current;
    try {
      // What was sent is what is saved: a card changed while the save ran is still unsaved.
      const layout: DashboardLayout = { cards };
      await dashboardService.saveLayout(layout);
      if (sent()) setSavedCards(layout.cards);
    } catch (err) {
      if (sent()) setLayoutError({ failed: "save", text: answeredMessage(err, "") });
    } finally {
      setSaving(false);
    }
  };

  // Cancel, and asking again after a failed read of the layout: both read the saved layout,
  // discarding changes. Cancel, Save and the retry wait while it runs.
  const handleCancel = async () => {
    setLayoutReading(true);
    // An outage fails both reads: asking for the layout again asks for the permissions again too.
    if (permissionsError) void retryPermissions();
    if (layoutOf) await loadDashboard(layoutOf);
    setLayoutReading(false);
  };

  const handleCardConfigChange = (cardId: string, config: Record<string, unknown>) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, config } : c))
    );
  };

  const renderCard = (card: DashboardCard) => {
    const baseProps = {
      config: card.config,
      onRemove: editMode ? () => handleRemoveCard(card.id) : undefined,
      span: card.span || 1,
      onSpanChange: editMode ? (newSpan: number) => handleCardSpanChange(card.id, newSpan) : undefined,
      height: card.height ?? DEFAULT_HEIGHT,
      onHeightChange: editMode ? (newHeight: number) => handleCardHeightChange(card.id, newHeight) : undefined,
      onConfigChange: editMode
        ? (config: Record<string, unknown>) => handleCardConfigChange(card.id, config)
        : undefined,
    };

    switch (card.type) {
      case "interface-statistics":
        return <InterfaceStatisticsCard {...baseProps} />;
      case "system-info":
        return <SystemInfoCard {...baseProps} />;
      case "wireguard-peers":
        return <WireGuardPeersCard {...baseProps} />;
      case "network-speed":
        return <NetworkSpeedCard {...baseProps} />;
      case "pppoe-statistics":
        return <PppoeStatsCard {...baseProps} />;
      case "qos-statistics":
        return <QoSStatsCard {...baseProps} />;
      case "openvpn-status":
        return <OpenVpnCard {...baseProps} />;
      case "vrrp-status":
        return <VrrpStatusCard {...baseProps} />;
      case "bgp-status":
        return <BgpStatusCard {...baseProps} />;
      case "ipsec-status":
        return <IpsecCard {...baseProps} />;
      case "hardware-sensors":
        return <HardwareSensorsCard {...baseProps} />;
      case "transceiver-health":
        return <TransceiverHealthCard {...baseProps} />;
      case "firewall-hits":
        return <FirewallHitsCard {...baseProps} />;
      default:
        return null;
    }
  };

  // Explicit grid placement: a card occupies a rectangle of columns × row-units.
  const getGridStyle = (card: DashboardCard) => {
    const span = card.span || 1;
    const height = card.height ?? DEFAULT_HEIGHT;
    return {
      gridColumn: `${card.column + 1} / span ${span}`,
      gridRow: `${card.position + 1} / span ${height}`,
    };
  };

  // Extra SSE channels are fetched only while the card that needs them is on
  // the dashboard: each one costs the router an extra op per cycle. Computed
  // plainly, not memoized — this sits after Home's early returns, and
  // useDashboardSSE keys its connection on the joined names, not array identity.
  const streamInterests: string[] = [];
  if (cards.some((card) => card.type === "pppoe-statistics")) streamInterests.push("pppoe-sessions");
  if (cards.some((card) => card.type === "transceiver-health")) streamInterests.push("transceiver-health");
  if (cards.some((card) => card.type === "firewall-hits")) streamInterests.push("firewall-statistics");

  return (
    <AppLayout>
      <div className="p-8">
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-foreground">{t("page.title")}</h1>
              <p className="text-muted-foreground mt-2">
                {t("page.subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <RouterSetupPrompt key={activeSession.instance_id} instanceId={activeSession.instance_id} />
              {canEditDashboard && (
                <>
                  {hasUnsavedChanges && (
                    <>
                      <Button variant="outline" onClick={handleCancel} disabled={saving || layoutReading}>
                        <X className="h-4 w-4 mr-2" />
                        {tc("cancel")}
                      </Button>
                      <Button onClick={handleSave} disabled={saving || layoutReading}>
                        <Save className="h-4 w-4 mr-2" />
                        {saving ? tc("saving") : t("page.saveLayout")}
                      </Button>
                    </>
                  )}
                  {editMode && (
                    <Button onClick={() => setAddCardModalOpen(true)}>
                      <Plus className="h-4 w-4 mr-2" />
                      {t("page.addCard")}
                    </Button>
                  )}
                  <Button
                    variant={editMode ? "default" : "outline"}
                    onClick={toggleEdit}
                    disabled={!layoutLoaded}
                  >
                    {editMode ? (
                      <>
                        <X className="h-4 w-4 mr-2" />
                        {t("page.exitEdit")}
                      </>
                    ) : (
                      <>
                        <Edit3 className="h-4 w-4 mr-2" />
                        {t("page.editDashboard")}
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Beta Information Card */}
          <div className="mt-6 relative overflow-hidden rounded-lg border border-primary/20 bg-gradient-to-br from-primary/5 via-purple-500/5 to-cyan-500/5 backdrop-blur-sm">
            <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-transparent opacity-50" />
            <div className="relative p-4">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold text-primary">{t("page.openBeta")}</span>
              </div>

              <div className="flex flex-wrap gap-4 text-sm">
                {versionInfo && (
                  <div className="flex items-center gap-2">
                    <Tag className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      v{versionInfo.current_version}
                    </span>
                    {versionInfo.environment === "dev" && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-yellow-500/20 text-yellow-600 dark:text-yellow-400">
                        dev
                      </span>
                    )}
                  </div>
                )}

                {versionInfo?.update_available && (
                  <a
                    href={versionInfo.release_url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 font-medium transition-colors"
                  >
                    <ArrowUpCircle className="h-4 w-4" />
                    {t("page.updateAvailable", { version: versionInfo.latest_version ?? "" })}
                  </a>
                )}

                <div className="flex items-center gap-2">
                  <Github className="h-4 w-4 text-muted-foreground" />
                  <span className="text-muted-foreground">{t("page.developmentBy")}</span>
                  <a
                    href="https://github.com/Community-VyProjects/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:text-primary/80 font-medium transition-colors underline decoration-primary/30 hover:decoration-primary/60"
                  >
                    VyProjects Org
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                  <a
                    href="https://vyprojects.org"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:text-primary/80 font-medium transition-colors underline decoration-primary/30 hover:decoration-primary/60"
                  >
                    {t("page.website")}
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <MessageCircle className="h-4 w-4 text-muted-foreground" />
                  <span className="text-muted-foreground">{t("page.joinOur")}</span>
                  <a
                    href="https://discord.gg/4mE6QsZtKm"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-purple-500 hover:text-purple-400 font-medium transition-colors underline decoration-purple-500/30 hover:decoration-purple-500/60"
                  >
                    Discord
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {layoutError && (
          <div className="mb-6">
            {layoutError.failed === "load" ? (
              <LoadFailedLine message={layoutError.text || t("page.loadFailed")} onRetry={() => void handleCancel()} busy={layoutReading} disabled={saving} />
            ) : (
              <FormErrorLine message={layoutError.text || tc("saveFailed")} />
            )}
          </div>
        )}

        {/* A failed permission read is not a refusal: without it the edit controls are missing, so it says so. */}
        {permissionsError && !canEditDashboard && (
          <div className="mb-6">
            <LoadFailedLine message={permissionsError} onRetry={() => void retryPermissions()} busy={permissionsAsking} />
          </div>
        )}

        {/* Dashboard Grid */}
        <DashboardDataProvider interests={streamInterests}>
        {cards.length === 0 && !editMode ? (
          <div className="text-center py-12">
            <p className="text-muted-foreground mb-4">
              {layoutLoaded && !permissionsLoading && (canEditDashboard ? t("page.emptyEditable") : t("page.empty"))}
            </p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            {/* Wrapper for grid and overlays */}
            <div className="relative">
              {/* Main grid with explicit card placement */}
              <div
                className="grid grid-cols-3 gap-6 relative z-10 pointer-events-none"
                style={{ gridAutoRows: `${ROW_UNIT}px` }}
              >
                <SortableContext
                  items={cards.map((c) => c.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {/* Render cards with explicit grid placement */}
                  {cards.map((card) => {
                    const cardElement = editMode ? (
                      <SortableCard key={card.id} card={card}>
                        {renderCard(card)}
                      </SortableCard>
                    ) : (
                      <div key={card.id} className="h-full">{renderCard(card)}</div>
                    );

                    return (
                      <div
                        key={card.id}
                        className="pointer-events-auto"
                        style={getGridStyle(card)}
                      >
                        {cardElement}
                      </div>
                    );
                  })}
                </SortableContext>
              </div>

              {/* Droppable column overlays (always visible in edit mode) */}
              {editMode && (
                <div className={`absolute inset-0 grid grid-cols-3 gap-6 z-0 ${draggedCard ? 'pointer-events-auto' : 'pointer-events-none'}`}>
                  <DroppableColumnOverlay
                    columnId="column-0"
                    editMode={editMode}
                    hasCards={cards.some(c => c.column === 0)}
                    isDragging={!!draggedCard}
                  />
                  <DroppableColumnOverlay
                    columnId="column-1"
                    editMode={editMode}
                    hasCards={cards.some(c => c.column === 1)}
                    isDragging={!!draggedCard}
                  />
                  <DroppableColumnOverlay
                    columnId="column-2"
                    editMode={editMode}
                    hasCards={cards.some(c => c.column === 2)}
                    isDragging={!!draggedCard}
                  />
                </div>
              )}
            </div>

            {/* Drag Overlay - Shows the card being dragged */}
            <DragOverlay>
              {draggedCard ? (
                <div
                  className="opacity-80 cursor-grabbing"
                  style={{ height: cardPixelHeight(draggedCard.height ?? DEFAULT_HEIGHT) }}
                >
                  {renderCard(draggedCard)}
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}

        {/* Add Card Modal */}
        <AddCardModal
          open={addCardModalOpen && editMode}
          onOpenChange={setAddCardModalOpen}
          onAddCard={handleAddCard}
        />
        </DashboardDataProvider>
      </div>
    </AppLayout>
  );
}
