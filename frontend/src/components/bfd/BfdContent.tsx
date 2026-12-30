"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Activity,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  Radio,
  FileSliders,
  Waypoints,
} from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { usePermissions } from "@/hooks/usePermissions";
import { caughtMessage } from "@/lib/api-error";
import { FeatureGroup } from "@/lib/api/user-management";
import {
  bfdService,
  type BfdConfig,
  type BfdCapabilities,
  type BfdPeer,
  type BfdProfile,
  type BfdPeerStatus,
} from "@/lib/api/bfd";
import {
  bfdDeleteSubjectPresent,
  bfdProfileUsers,
  type BfdDeleteKind,
  type BfdDeleteSubject,
  type BfdPeerFields,
  type BfdProfileFields,
} from "@/lib/api/bfd-save-ops";
import { Loads } from "@/lib/overlapping-reads";
import { bfdDiagnosticKey, bfdDurationParts } from "./bfd-live";
import { BfdPeerModal } from "./BfdPeerModal";
import { BfdProfileModal } from "./BfdProfileModal";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { useLinkedSection } from "@/hooks/useLinkedSection";
import { BFD_TABS } from "@/lib/query-tabs";

export function BfdContent() {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { canWrite } = usePermissions();
  const hasWritePermission = canWrite(FeatureGroup.BFD);

  const [config, setConfig] = useState<BfdConfig | null>(null);
  const [capabilities, setCapabilities] = useState<BfdCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  // A re-read after a save; the page stays mounted and every write control waits.
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useLinkedSection(BFD_TABS, { of: { section: "bfd" } });

  // Live (operational) BFD sessions — includes dynamic peers from routing protocols
  const [liveSessions, setLiveSessions] = useState<BfdPeerStatus[]>([]);
  // True from mount: the first read starts in the mount effect.
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Modal state. The subject stays set after close so the dialog keeps its
  // text while it animates out; modalKey remounts the modal on every open.
  const [modalKey, setModalKey] = useState(0);
  const [peerModalOpen, setPeerModalOpen] = useState(false);
  const [editingPeer, setEditingPeer] = useState<BfdPeer | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<BfdProfile | null>(null);
  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<BfdDeleteSubject | null>(null);

  // ==========================================================================
  // Data loading
  // ==========================================================================

  const [configLoads] = useState(() => new Loads());
  const fetchData = useCallback(async (refresh: boolean) => {
    const overtaken = configLoads.begin();
    try {
      const [configData, capData] = await Promise.all([
        bfdService.getConfig(refresh),
        bfdService.getCapabilities(),
      ]);
      if (overtaken()) return;
      setConfig(configData);
      setCapabilities(capData);
      setError(null);
    } catch (err) {
      if (!overtaken()) setError(caughtMessage(err, t("content.loadConfigFailed")));
    } finally {
      if (!overtaken()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t, configLoads]);

  const [liveLoads] = useState(() => new Loads());
  /** Reads the live sessions; the caller sets `liveLoading` first (the mount state already has it set). */
  const fetchLiveSessions = useCallback(async () => {
    const overtaken = liveLoads.begin();
    try {
      const status = await bfdService.getStatus();
      if (overtaken()) return;
      setLiveSessions(status.peers);
      setLiveError(null);
    } catch (err) {
      if (!overtaken()) setLiveError(caughtMessage(err, t("content.loadLiveFailed")));
    } finally {
      if (!overtaken()) setLiveLoading(false);
    }
  }, [t, liveLoads]);

  const loadLiveSessions = () => {
    setLiveLoading(true);
    void fetchLiveSessions();
  };

  useEffect(() => {
    void fetchData(false);
    void fetchLiveSessions();
  }, [fetchData, fetchLiveSessions]);

  const retry = () => {
    setLoading(true);
    void fetchData(true);
    loadLiveSessions();
  };

  const reload = () => {
    setRefreshing(true);
    return fetchData(true);
  };

  // ==========================================================================
  // Derived data
  // ==========================================================================

  const peers = config?.peers ?? [];
  const profiles = config?.profiles ?? [];
  const peerCount = peers.length;
  const profileCount = profiles.length;
  const liveCount = liveSessions.length;
  const activePeers = peers.filter((p) => !p.shutdown).length;
  const multihopPeers = peers.filter((p) => p.multihop).length;
  const profileNames = profiles.map((p) => p.name);
  const peersSupported = capabilities?.features.peers.supported ?? false;
  const profilesSupported = capabilities?.features.profiles.supported ?? false;
  const writeBusy = refreshing;

  /** A value the router did not report or configure shows as "-", not as a guessed default. */
  const unset = <span className="text-muted-foreground">-</span>;
  const ms = (value: number | null) =>
    value == null ? unset : t("content.milliseconds", { value: String(value) });

  const peerTypeLabel = (type: string | null) => {
    if (type === "configured") return t("content.peerTypeConfigured");
    if (type === "dynamic") return t("content.peerTypeDynamic");
    return type ?? t("content.unknown");
  };

  const sessionLabel = (status: string | null) => {
    if (status === "down") return t("content.sessionDown");
    if (status === "init") return t("content.sessionInit");
    if (status === "shutdown") return t("content.shutdown");
    return status ?? t("content.unknown");
  };

  const diagnosticLabel = (text: string) => {
    const key = bfdDiagnosticKey(text);
    if (key === "unknown") return t("content.unknown");
    return key ? t(`content.diagnostics.${key}`) : text;
  };

  const durationLabel = (text: string) => {
    const parts = bfdDurationParts(text);
    if (!parts) return text;
    const words = parts.map((part) => t(`content.duration.${part.unit}`, { count: part.count }));
    return new Intl.ListFormat(locale, { style: "narrow", type: "unit" }).format(words);
  };

  // ==========================================================================
  // Handlers
  // ==========================================================================

  const openPeer = (peer: BfdPeer | null) => {
    setEditingPeer(peer);
    setModalKey((k) => k + 1);
    setPeerModalOpen(true);
  };

  const submitPeer = async (fields: BfdPeerFields) => {
    if (editingPeer) await bfdService.updatePeer(editingPeer, fields);
    else await bfdService.createPeer(fields);
    await reload();
  };

  const openProfile = (profile: BfdProfile | null) => {
    setEditingProfile(profile);
    setModalKey((k) => k + 1);
    setProfileModalOpen(true);
  };

  const submitProfile = async (fields: BfdProfileFields) => {
    if (editingProfile) await bfdService.updateProfile(editingProfile, fields);
    else await bfdService.createProfile(fields);
    await reload();
  };

  const openDelete = (kind: BfdDeleteKind, name: string) => {
    if (!hasWritePermission) return;
    setConfirmSubject({ kind, name });
    setConfirmOpen(true);
  };

  const mono = (chunks: ReactNode) => <span className="font-mono font-semibold">{chunks}</span>;

  /** The confirm for a page delete; a refused commit keeps it open with the device error. */
  const pageConfirm = (subject: BfdDeleteSubject): PageConfirmAction => {
    const section = subject.kind === "peer" ? "deletePeer" : "deleteProfile";
    return {
      title: t(`${section}.title`),
      description: t.rich(`${section}.description`, { name: subject.name, mono }),
      confirmLabel: t(`${section}.confirm`),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: async () => {
        if (subject.kind === "peer") {
          await bfdService.deletePeer(subject.name);
          return;
        }
        // Both labs refuse deleting a profile a peer still names.
        const users = bfdProfileUsers(subject.name, config?.peers ?? []);
        if (users.length > 0) {
          const peers = new Intl.ListFormat(locale, { type: "conjunction" }).format(users);
          throw new Error(t("deleteProfile.inUse", { name: subject.name, peers }));
        }
        await bfdService.deleteProfile(subject.name);
      },
      onSuccess: () => void reload(),
    };
  };

  // A refresh that drops the subject closes its confirm instead of offering a delete the device would refuse.
  const subjectPresent = !!config && !!confirmSubject && bfdDeleteSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  // ==========================================================================
  // Render
  // ==========================================================================

  if (loading && !config) {
    return <PaneLoading />;
  }

  if (error && !config) {
    return <PaneLoadFailed message={error} onRetry={retry} />;
  }

  const addPeerButton = (
    <Button size="sm" onClick={() => openPeer(null)} disabled={writeBusy}>
      <Plus className="h-4 w-4 mr-2" />
      {t("content.addPeer")}
    </Button>
  );

  const addProfileButton = (
    <Button size="sm" onClick={() => openProfile(null)} disabled={writeBusy}>
      <Plus className="h-4 w-4 mr-2" />
      {t("content.addProfile")}
    </Button>
  );

  const rowActions = (onEdit: () => void, onDelete: () => void) => (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        onClick={onEdit}
        disabled={writeBusy}
        aria-label={tc("edit")}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-destructive hover:text-destructive"
        onClick={onDelete}
        disabled={writeBusy}
        aria-label={tc("delete")}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-foreground">{t("content.title")}</h1>
                {!hasWritePermission && (
                  <Badge variant="secondary" className="text-xs">{tc("readOnly")}</Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                {t("content.subtitle")}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => { void reload(); loadLiveSessions(); }}
              disabled={refreshing}
            >
              <RefreshCw className={`h-4 w-4 mr-2${refreshing ? " animate-spin" : ""}`} />
              {tc("refresh")}
            </Button>
          </div>

          {error && (
            <div className="mb-4">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-primary/10">
                    <Radio className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{peerCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.peers")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-green-500/10">
                    <Activity className="h-4 w-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{activePeers}</p>
                    <p className="text-xs text-muted-foreground">{t("content.active")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-blue-500/10">
                    <FileSliders className="h-4 w-4 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{profileCount}</p>
                    <p className="text-xs text-muted-foreground">{t("content.profiles")}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-md p-2 bg-orange-500/10">
                    <Radio className="h-4 w-4 text-orange-500" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{multihopPeers}</p>
                    <p className="text-xs text-muted-foreground">{t("content.multihop")}</p>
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
              <TabsTrigger value="peers">
                {t("content.peers")}
                {peerCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{peerCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="live">
                {t("content.liveSessions")}
                {liveCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{liveCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="profiles">
                {t("content.profiles")}
                {profileCount > 0 && (
                  <Badge variant="secondary" className="ml-2">{profileCount}</Badge>
                )}
              </TabsTrigger>
            </TabsList>

            {/* ============================================================ */}
            {/* Peers Tab */}
            {/* ============================================================ */}
            <TabsContent value="peers">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("content.peersDescription")}
                </p>
                {hasWritePermission && peersSupported && addPeerButton}
              </div>

              {peerCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Radio className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("content.noPeers")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("content.noPeersHint")}
                    </p>
                    {hasWritePermission && peersSupported && addPeerButton}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.peerAddress")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("content.mode")}</TableHead>
                          <TableHead>{t("content.txRx")}</TableHead>
                          <TableHead>{t("content.multiplier")}</TableHead>
                          <TableHead>{t("content.profile")}</TableHead>
                          <TableHead>{t("content.source")}</TableHead>
                          {hasWritePermission && (
                            <TableHead className="text-right">{tc("actions")}</TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {peers.map((peer) => (
                          <TableRow key={peer.address}>
                            <TableCell className="font-medium font-mono">
                              {peer.address}
                              {peer.vrf && (
                                <Badge variant="outline" className="ml-2 text-xs">
                                  {t("content.vrfBadge", { vrf: peer.vrf })}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              {peer.shutdown ? (
                                <Badge variant="secondary" className="bg-red-500/10 text-red-600">
                                  {t("content.shutdown")}
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="bg-green-500/10 text-green-600">
                                  {t("content.active")}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {peer.multihop && (
                                  <Badge variant="outline" className="text-xs">{t("content.multihop")}</Badge>
                                )}
                                {peer.echo_mode && (
                                  <Badge variant="outline" className="text-xs">{t("content.echo")}</Badge>
                                )}
                                {peer.passive && (
                                  <Badge variant="outline" className="text-xs">{t("content.passive")}</Badge>
                                )}
                                {!peer.multihop && !peer.echo_mode && !peer.passive && (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {ms(peer.interval.transmit)} / {ms(peer.interval.receive)}
                            </TableCell>
                            <TableCell>
                              {peer.interval.multiplier ?? unset}
                            </TableCell>
                            <TableCell>
                              {peer.profile ? (
                                <Badge variant="secondary">{peer.profile}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {peer.source.address || peer.source.interface || (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            {hasWritePermission && (
                              <TableCell className="text-right">
                                {rowActions(() => openPeer(peer), () => openDelete("peer", peer.address))}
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
            {/* Live Sessions Tab (operational, includes dynamic peers) */}
            {/* ============================================================ */}
            <TabsContent value="live">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("content.liveDescription")}
                </p>
                <Button variant="outline" size="sm" onClick={loadLiveSessions} disabled={liveLoading}>
                  <RefreshCw className={`h-4 w-4 mr-2 ${liveLoading ? "animate-spin" : ""}`} />
                  {tc("refresh")}
                </Button>
              </div>

              {liveError && (
                <div className="mb-4">
                  <FormErrorLine message={liveError} />
                </div>
              )}

              {liveCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Waypoints className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("content.noLiveSessions")}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("content.noLiveSessionsHint")}
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.peer")}</TableHead>
                          <TableHead>{t("content.type")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("content.interface")}</TableHead>
                          <TableHead>{tc("vrf")}</TableHead>
                          <TableHead>{t("content.uptime")}</TableHead>
                          <TableHead>{t("content.txRx")}</TableHead>
                          <TableHead>{t("content.multiplier")}</TableHead>
                          <TableHead>{t("content.diagnostic")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {liveSessions.map((s, idx) => (
                          <TableRow key={`${s.peer}-${s.vrf ?? ""}-${s.interface ?? ""}-${idx}`}>
                            <TableCell className="font-medium font-mono">
                              {s.peer}
                              {s.multihop && (
                                <Badge variant="outline" className="ml-2 text-xs">{t("content.multihop")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge variant={s.peer_type === "dynamic" ? "secondary" : "outline"}>
                                {peerTypeLabel(s.peer_type)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {s.status === "up" ? (
                                <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("content.sessionUp")}</Badge>
                              ) : (
                                <Badge variant="secondary" className="bg-red-500/10 text-red-600">
                                  {sessionLabel(s.status)}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {s.interface || <span className="text-muted-foreground">-</span>}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {s.vrf || <span className="text-muted-foreground">-</span>}
                            </TableCell>
                            <TableCell className="text-sm">
                              {s.status === "up"
                                ? (s.uptime ? durationLabel(s.uptime) : unset)
                                : <span className="text-muted-foreground">{s.downtime ? durationLabel(s.downtime) : "-"}</span>}
                            </TableCell>
                            <TableCell className="font-mono text-sm">
                              {ms(s.transmit_interval)} / {ms(s.receive_interval)}
                            </TableCell>
                            <TableCell>
                              {s.detect_multiplier ?? unset}
                            </TableCell>
                            <TableCell className="text-sm">
                              {s.diagnostic ? diagnosticLabel(s.diagnostic) : unset}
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
            {/* Profiles Tab */}
            {/* ============================================================ */}
            <TabsContent value="profiles">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">
                  {t("content.profilesDescription")}
                </p>
                {hasWritePermission && profilesSupported && addProfileButton}
              </div>

              {profileCount === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <FileSliders className="h-12 w-12 text-muted-foreground/30 mb-4" />
                    <p className="text-sm text-muted-foreground mb-2">{t("content.noProfiles")}</p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {t("content.noProfilesHint")}
                    </p>
                    {hasWritePermission && profilesSupported && addProfileButton}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <ScrollArea>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("content.profileName")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("content.mode")}</TableHead>
                          <TableHead>{t("content.txRx")}</TableHead>
                          <TableHead>{t("content.multiplier")}</TableHead>
                          <TableHead>{t("content.minTtl")}</TableHead>
                          <TableHead>{t("content.usedBy")}</TableHead>
                          {hasWritePermission && (
                            <TableHead className="text-right">{tc("actions")}</TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {profiles.map((profile) => {
                          const usedByCount = bfdProfileUsers(profile.name, peers).length;

                          return (
                            <TableRow key={profile.name}>
                              <TableCell className="font-medium font-mono">
                                {profile.name}
                              </TableCell>
                              <TableCell>
                                {profile.shutdown ? (
                                  <Badge variant="secondary" className="bg-red-500/10 text-red-600">
                                    {t("content.shutdown")}
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary" className="bg-green-500/10 text-green-600">
                                    {t("content.active")}
                                  </Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1">
                                  {profile.echo_mode && (
                                    <Badge variant="outline" className="text-xs">{t("content.echo")}</Badge>
                                  )}
                                  {profile.passive && (
                                    <Badge variant="outline" className="text-xs">{t("content.passive")}</Badge>
                                  )}
                                  {!profile.echo_mode && !profile.passive && (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {ms(profile.interval.transmit)} / {ms(profile.interval.receive)}
                              </TableCell>
                              <TableCell>
                                {profile.interval.multiplier ?? unset}
                              </TableCell>
                              <TableCell>
                                {profile.minimum_ttl ?? unset}
                              </TableCell>
                              <TableCell>
                                {usedByCount > 0 ? (
                                  <Badge variant="secondary">
                                    {t("content.peerCount", { count: usedByCount })}
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground">{tc("none")}</span>
                                )}
                              </TableCell>
                              {hasWritePermission && (
                                <TableCell className="text-right">
                                  {rowActions(() => openProfile(profile), () => openDelete("profile", profile.name))}
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Modals */}
      {capabilities && (
        <BfdPeerModal
          key={`peer-${modalKey}`}
          open={peerModalOpen}
          onOpenChange={setPeerModalOpen}
          onSubmit={submitPeer}
          existingPeer={editingPeer}
          peerAddresses={peers.map((p) => p.address)}
          profiles={profileNames}
          capabilities={capabilities}
        />
      )}

      {capabilities && (
        <BfdProfileModal
          key={`profile-${modalKey}`}
          open={profileModalOpen}
          onOpenChange={setProfileModalOpen}
          onSubmit={submitProfile}
          existingProfile={editingProfile}
          profileNames={profileNames}
          capabilities={capabilities}
        />
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </>
  );
}
