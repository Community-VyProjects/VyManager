"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Plus, RefreshCw, AlertCircle, Search, Shield, Pencil, Trash2, Link2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import {
  allFirewallGroups,
  groupTypeEntry,
  isDynamicGroup,
  supportedGroupTypes,
} from "@/lib/api/firewall-groups-save-ops";
import type { FirewallGroup, GroupsConfigResponse, FirewallGroupsCapabilities, GroupType } from "@/lib/api/types/firewall-groups";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { FeatureGroup } from "@/lib/api/user-management";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import { GroupModal } from "@/components/firewall/GroupModal";

// Full class strings so Tailwind can emit them. Dynamic `bg-${color}-500/10`
// never matches a source token and is dropped from the CSS.
const GROUP_TYPE_CLASSES: Record<
  GroupType,
  { iconWrap: string; icon: string; badge: string }
> = {
  "address-group": {
    iconWrap: "bg-blue-500/10",
    icon: "text-blue-500",
    badge: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  },
  "ipv6-address-group": {
    iconWrap: "bg-cyan-500/10",
    icon: "text-cyan-500",
    badge: "bg-cyan-500/10 text-cyan-500 border-cyan-500/20",
  },
  "network-group": {
    iconWrap: "bg-green-500/10",
    icon: "text-green-500",
    badge: "bg-green-500/10 text-green-500 border-green-500/20",
  },
  "ipv6-network-group": {
    iconWrap: "bg-teal-500/10",
    icon: "text-teal-500",
    badge: "bg-teal-500/10 text-teal-500 border-teal-500/20",
  },
  "port-group": {
    iconWrap: "bg-purple-500/10",
    icon: "text-purple-500",
    badge: "bg-purple-500/10 text-purple-500 border-purple-500/20",
  },
  "interface-group": {
    iconWrap: "bg-orange-500/10",
    icon: "text-orange-500",
    badge: "bg-orange-500/10 text-orange-500 border-orange-500/20",
  },
  "mac-group": {
    iconWrap: "bg-pink-500/10",
    icon: "text-pink-500",
    badge: "bg-pink-500/10 text-pink-500 border-pink-500/20",
  },
  "domain-group": {
    iconWrap: "bg-indigo-500/10",
    icon: "text-indigo-500",
    badge: "bg-indigo-500/10 text-indigo-500 border-indigo-500/20",
  },
  "remote-group": {
    iconWrap: "bg-amber-500/10",
    icon: "text-amber-500",
    badge: "bg-amber-500/10 text-amber-500 border-amber-500/20",
  },
  "dynamic-address-group": {
    iconWrap: "bg-violet-500/10",
    icon: "text-violet-500",
    badge: "bg-violet-500/10 text-violet-500 border-violet-500/20",
  },
  "dynamic-ipv6-address-group": {
    iconWrap: "bg-rose-500/10",
    icon: "text-rose-500",
    badge: "bg-rose-500/10 text-rose-500 border-rose-500/20",
  },
};

export default function FirewallGroupsPage() {
  const t = useTranslations("firewallGroups");
  const tc = useTranslations("common");
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.FIREWALL_GROUPS);
  const hasWrite = canWrite(FeatureGroup.FIREWALL_GROUPS);

  const [groups, setGroups] = useState<GroupsConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<FirewallGroupsCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** A failed first load replaces the screen; a failed re-read is a line above it. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<GroupType | "all">("all");

  // The dialog's subject (no group is a create) stays set after close so the text does not flip.
  const [modal, setModal] = useState<{ group: FirewallGroup | null } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // The delete confirm; its action is built from the subject each render.
  const [confirmSubject, setConfirmSubject] = useState<FirewallGroup | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const applyConfig = useCallback(async (refresh: boolean) => {
    const [config, caps] = await Promise.all([
      firewallGroupsService.getConfig(refresh),
      firewallGroupsService.getCapabilities(),
    ]);
    setGroups(config);
    setCapabilities(caps);
  }, []);

  const loadData = useCallback(async () => {
    try {
      await applyConfig(false);
      setLoadError(null);
    } catch (err) {
      setLoadError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [applyConfig, t]);

  /** Re-read from the device without swapping the page for the spinner. */
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await applyConfig(true);
      setReloadError(null);
    } catch (err) {
      setReloadError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setRefreshing(false);
    }
  }, [applyConfig, t]);

  useEffect(() => {
    if (permissionsLoading || !hasRead) return;
    void loadData();
  }, [loadData, permissionsLoading, hasRead]);

  const retry = () => {
    setLoading(true);
    void loadData();
  };

  const openModal = (group: FirewallGroup | null) => {
    if (!hasWrite) return;
    setModal({ group });
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openConfirm = (group: FirewallGroup) => {
    if (!hasWrite) return;
    setConfirmSubject(group);
    setConfirmOpen(true);
  };

  const pageConfirm = (group: FirewallGroup): PageConfirmAction => ({
    title: t("delete.title"),
    description: t("delete.question", { type: t(`types.${groupTypeEntry(group.type).message}`), name: group.name }),
    confirmLabel: tc("delete"),
    failedMessage: t("delete.failed"),
    destructive: true,
    run: answeredRun(() => firewallGroupsService.deleteGroup(group), t("delete.failed")),
    onSuccess: () => void reload(),
  });

  const allGroups = groups ? allFirewallGroups(groups) : [];

  // The page stays mounted across a reload: a group the reload dropped closes the confirm.
  const subjectPresent = allGroups.some(
    (group) => group.type === confirmSubject?.type && group.name === confirmSubject.name,
  );
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const query = searchQuery.trim().toLowerCase();
  const filteredGroups = allGroups.filter((group) => {
    const matchesType = typeFilter === "all" || group.type === typeFilter;
    const texts = [group.name, group.description ?? "", ...group.members, ...group.included_groups];
    return matchesType && texts.some((text) => text.toLowerCase().includes(query));
  });

  if (!hasRead && !permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center max-w-md">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">{t("page.accessDenied")}</h2>
            <p className="text-muted-foreground">{t("page.noPermission")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (loading || permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <LoadingSpinner />
        </div>
      </AppLayout>
    );
  }

  if (loadError !== null) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <h2 className="text-xl font-semibold text-foreground">{t("page.title")}</h2>
            <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{loadError}</p>
            <Button onClick={retry} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <TooltipProvider>
      <div className="space-y-6 p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground">{t("page.title")}</h1>
            <p className="text-muted-foreground mt-1">
              {t("page.subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={() => void reload()} disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
              {tc("refresh")}
            </Button>
            {hasWrite && (
              <Button onClick={() => openModal(null)} disabled={refreshing}>
                <Plus className="mr-2 h-4 w-4" />
                {t("page.createGroup")}
              </Button>
            )}
          </div>
        </div>

        <FormErrorLine message={reloadError} />

        {/* Stats Dashboard */}
        <div className="grid grid-cols-4 gap-4">
          <Card className="border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                  <Shield className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{groups?.total || 0}</p>
                  <p className="text-xs text-muted-foreground">{t("page.totalGroups")}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/10">
                  <Shield className="h-5 w-5 text-blue-500" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">
                    {(groups?.by_type["address-group"] || 0) + (groups?.by_type["ipv6-address-group"] || 0)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("page.addressGroups")}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-500/10">
                  <Shield className="h-5 w-5 text-green-500" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">
                    {(groups?.by_type["network-group"] || 0) + (groups?.by_type["ipv6-network-group"] || 0)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("page.networkGroups")}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-500/10">
                  <Shield className="h-5 w-5 text-purple-500" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{groups?.by_type["port-group"] || 0}</p>
                  <p className="text-xs text-muted-foreground">{t("page.portGroups")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t("page.searchPlaceholder")}
              aria-label={t("page.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant={typeFilter === "all" ? "default" : "outline"}
              size="sm"
              aria-pressed={typeFilter === "all"}
              onClick={() => setTypeFilter("all")}
            >
              {t("page.filterAll", { count: String(allGroups.length) })}
            </Button>
            {capabilities && supportedGroupTypes(capabilities).map(({ type, message }) => (
              <Button
                key={type}
                variant={typeFilter === type ? "default" : "outline"}
                size="sm"
                aria-pressed={typeFilter === type}
                onClick={() => setTypeFilter(type)}
              >
                {t("page.filterType", { label: t(`typesShort.${message}`), count: String(groups?.by_type[type] ?? 0) })}
              </Button>
            ))}
          </div>
        </div>

        {/* Group Cards */}
        <div className="space-y-4">
          {filteredGroups.length === 0 ? (
            <Card className="border-border">
              <CardContent className="py-12">
                <div className="flex flex-col items-center gap-2">
                  <Shield className="h-12 w-12 text-muted-foreground/30" />
                  <p className="text-muted-foreground">
                    {query || typeFilter !== "all"
                      ? t("page.noMatches")
                      : t("page.noGroups")}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredGroups.map((group) => {
                  const typeClasses = GROUP_TYPE_CLASSES[group.type];
                  return (
                    <Card key={`${group.type}-${group.name}`} className="border-border hover:border-primary/50 transition-colors group">
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${typeClasses.iconWrap} flex-shrink-0`}>
                              <Shield className={`h-4 w-4 ${typeClasses.icon}`} />
                            </div>
                            <div className="min-w-0">
                              <code className="font-semibold font-mono text-foreground text-base block truncate">
                                {group.name}
                              </code>
                              <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                                {!isDynamicGroup(group.type) && (
                                  <span>{t("memberCount", { count: group.members.length })}</span>
                                )}
                                {group.included_groups.length > 0 && (
                                  <>
                                    <span className="text-muted-foreground/50">•</span>
                                    <span className="flex items-center gap-1">
                                      <Link2 className="h-2.5 w-2.5 inline" />
                                      {t("page.includedCount", { count: String(group.included_groups.length) })}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          {hasWrite && (
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex-shrink-0">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openModal(group)}
                                disabled={refreshing}
                                aria-label={t("page.editGroup", { name: group.name })}
                                className="h-7 w-7 p-0"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openConfirm(group)}
                                disabled={refreshing}
                                aria-label={t("page.deleteGroup", { name: group.name })}
                                className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-2 text-sm">
                          {group.description && (
                            <div className="text-muted-foreground truncate">
                              {group.description}
                            </div>
                          )}

                          <div className="pt-1">
                            <Badge
                              variant="outline"
                              className={`${typeClasses.badge} text-xs`}
                            >
                              {t(`typesShort.${groupTypeEntry(group.type).message}`)}
                            </Badge>
                          </div>

                          {group.interval && (
                            <div className="flex gap-2 pt-1 text-xs">
                              <span className="text-muted-foreground font-medium">{t("form.interval")}</span>
                              <code className="font-mono text-foreground">{group.interval}</code>
                            </div>
                          )}

                          {/* Members Section */}
                          {group.members.length > 0 && (
                            <div className="pt-1">
                              <div className="text-xs text-muted-foreground mb-1.5 font-medium">
                                {t("page.members", { count: String(group.members.length) })}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {group.members.slice(0, 3).map((member, idx) => (
                                  <code
                                    key={idx}
                                    className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground"
                                  >
                                    {member}
                                  </code>
                                ))}
                                {group.members.length > 3 && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Badge tabIndex={0} variant="secondary" className="text-xs px-1.5 py-0 cursor-help">
                                        {t("page.more", { count: String(group.members.length - 3) })}
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom" className="max-w-md">
                                      <div className="space-y-1">
                                        <p className="font-semibold text-xs mb-2">{t("page.allMembers", { count: String(group.members.length) })}</p>
                                        <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                                          {group.members.map((member, idx) => (
                                            <code
                                              key={idx}
                                              className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground whitespace-nowrap"
                                            >
                                              {member}
                                            </code>
                                          ))}
                                        </div>
                                      </div>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Included Groups Section */}
                          {group.included_groups.length > 0 && (
                            <div className="pt-1">
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1.5 font-medium">
                                <Link2 className="h-3 w-3" />
                                <span>{t("page.includes", { count: String(group.included_groups.length) })}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {group.included_groups.slice(0, 3).map((includedGroup, idx) => (
                                  <Badge
                                    key={idx}
                                    variant="outline"
                                    className="text-xs px-1.5 py-0.5 font-mono border-dashed bg-muted/30 hover:bg-muted/50 transition-colors"
                                  >
                                    <Link2 className="h-2.5 w-2.5 mr-1 inline" />
                                    {includedGroup}
                                  </Badge>
                                ))}
                                {group.included_groups.length > 3 && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Badge
                                        tabIndex={0}
                                        variant="outline"
                                        className="text-xs px-1.5 py-0 border-dashed bg-muted/30 cursor-help"
                                      >
                                        {t("page.more", { count: String(group.included_groups.length - 3) })}
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom" className="max-w-md">
                                      <div className="space-y-1">
                                        <p className="font-semibold text-xs mb-2 flex items-center gap-1">
                                          <Link2 className="h-3 w-3" />
                                          {t("page.allIncluded", { count: String(group.included_groups.length) })}
                                        </p>
                                        <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                                          {group.included_groups.map((includedGroup, idx) => (
                                            <Badge
                                              key={idx}
                                              variant="outline"
                                              className="text-xs px-1.5 py-0.5 font-mono border-dashed whitespace-nowrap"
                                            >
                                              <Link2 className="h-2.5 w-2.5 mr-1 inline" />
                                              {includedGroup}
                                            </Badge>
                                          ))}
                                        </div>
                                      </div>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              <p className="text-sm text-muted-foreground text-center">
                {t("page.showing", {
                  shown: String(filteredGroups.length),
                  total: String(allGroups.length),
                  count: allGroups.length,
                })}
              </p>
            </>
          )}
        </div>
      </div>
      </TooltipProvider>

      {hasWrite && capabilities && groups && modal && (
        <GroupModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={() => void reload()}
          group={modal.group}
          config={groups}
          capabilities={capabilities}
        />
      )}

      {hasWrite && (
        <PageConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          action={confirmSubject && pageConfirm(confirmSubject)}
        />
      )}
    </AppLayout>
  );
}
