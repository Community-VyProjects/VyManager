"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";

import { type LucideIcon, Loader2, RefreshCw, Shield, Eye, Edit3, User, ChevronDown, ChevronRight, Server, Building2, Search, X, Network, Wifi, Router, Lock, Activity, Box, Waypoints, Globe, FileText, List, MapPin, Workflow, Radio, RadioTower, UserCircle, Power, ShieldCheck, ShieldAlert, GitBranch, Package, Terminal, ArrowLeftRight, MonitorSpeaker, Zap, Clock, Bot, Gauge, FolderUp, KeyRound } from "lucide-react";
import { userManagementService, FeatureGroup, InstanceUserListItem } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { editorRole } from "@/components/authentication/authentication-form";
import { roleValueKey, searchMatches } from "./user-form";

interface ViewInstanceAccessModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tab mounts the sheet anew per open, for the instance it opened for. */
  instance: {
    id: string;
    name: string;
    siteName: string;
  };
}

const NO_USERS: InstanceUserListItem[] = [];

// Role badge styles
const ROLE_STYLES: Record<string, { bg: string; text: string; icon: LucideIcon }> = {
  ADMIN: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-400", icon: Shield },
  OPERATOR: { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-400", icon: Edit3 },
  VIEWER: { bg: "bg-gray-100 dark:bg-gray-800", text: "text-gray-700 dark:text-gray-400", icon: Eye },
};

// Feature icons mapping
const FEATURE_ICONS: Record<FeatureGroup, LucideIcon> = {
  [FeatureGroup.FIREWALL]: Shield,
  [FeatureGroup.NAT]: Network,
  [FeatureGroup.NAT64]: Globe,
  [FeatureGroup.NAT66]: Globe,
  [FeatureGroup.SERVICE]: Package,
  [FeatureGroup.BROADCAST_RELAY]: Radio,
  [FeatureGroup.CONFIG_SYNC]: RefreshCw,
  [FeatureGroup.CONNTRACK_SYNC]: ArrowLeftRight,
  [FeatureGroup.CONSOLE_SERVER]: MonitorSpeaker,
  [FeatureGroup.DHCP_RELAY]: Network,
  [FeatureGroup.DHCPV6_RELAY]: Network,
  [FeatureGroup.DHCPV6_SERVER]: Server,
  [FeatureGroup.DNS_FORWARDING]: Globe,
  [FeatureGroup.DNS_DYNAMIC]: RefreshCw,
  [FeatureGroup.WEBPROXY]: Globe,
  [FeatureGroup.EVENT_HANDLER]: Zap,
  [FeatureGroup.HTTPS]: Lock,
  [FeatureGroup.IPOE_SERVER]: Wifi,
  [FeatureGroup.LLDP]: Network,
  [FeatureGroup.MDNS]: RadioTower,
  [FeatureGroup.NDP_PROXY]: Network,
  [FeatureGroup.NTP]: Clock,
  [FeatureGroup.ROUTER_ADVERT]: Radio,
  [FeatureGroup.SALT_MINION]: Bot,
  [FeatureGroup.SERVICE_MONITORING]: Activity,
  [FeatureGroup.SLA]: Gauge,
  [FeatureGroup.SNMP]: Network,
  [FeatureGroup.SSH]: Terminal,
  [FeatureGroup.SURICATA]: ShieldAlert,
  [FeatureGroup.TFTP_SERVER]: FolderUp,
  [FeatureGroup.QOS]: Gauge,
  [FeatureGroup.CONTAINER]: Box,
  [FeatureGroup.DHCP]: Wifi,
  [FeatureGroup.INTERFACES]: Router,
  [FeatureGroup.FIREWALL_GROUPS]: Shield,
  [FeatureGroup.FIREWALL_POLICIES]: Shield,
  [FeatureGroup.FIREWALL_ZONES]: Shield,
  [FeatureGroup.FIREWALL_GLOBAL_OPTIONS]: Shield,
  [FeatureGroup.FIREWALL_BRIDGE]: Shield,
  [FeatureGroup.FIREWALL_FLOWTABLES]: Shield,
  [FeatureGroup.NETWORK]: Network,
  [FeatureGroup.VRF]: Network,
  [FeatureGroup.LOAD_BALANCING]: Network,
  [FeatureGroup.VPN]: Lock,
  [FeatureGroup.IPSEC]: Lock,
  [FeatureGroup.WIREGUARD]: Lock,
  [FeatureGroup.L2TP]: Lock,
  [FeatureGroup.OPENVPN]: Lock,
  [FeatureGroup.PPPOE]: Lock,
  [FeatureGroup.SSTPC]: Lock,
  [FeatureGroup.PKI]: ShieldCheck,
  [FeatureGroup.ROUTING]: Router,
  [FeatureGroup.UNICAST_PROTOCOLS]: Router,
  [FeatureGroup.BGP]: Router,
  [FeatureGroup.OSPF]: Router,
  [FeatureGroup.OSPFV3]: Router,
  [FeatureGroup.ISIS]: Router,
  [FeatureGroup.OPENFABRIC]: Router,
  [FeatureGroup.RIP]: Router,
  [FeatureGroup.RIPNG]: Router,
  [FeatureGroup.BABEL]: Router,
  [FeatureGroup.STATIC_ROUTES]: Router,
  [FeatureGroup.FAILOVER]: Router,
  [FeatureGroup.ROUTING_INFRASTRUCTURE]: Router,
  [FeatureGroup.BFD]: Activity,
  [FeatureGroup.MPLS]: Box,
  [FeatureGroup.SEGMENT_ROUTING]: Waypoints,
  [FeatureGroup.NHRP]: Globe,
  [FeatureGroup.RPKI]: Shield,
  [FeatureGroup.TRAFFIC_ENGINEERING]: GitBranch,
  [FeatureGroup.ROUTING_POLICIES]: FileText,
  [FeatureGroup.ACCESS_LIST]: List,
  [FeatureGroup.PREFIX_LIST]: List,
  [FeatureGroup.ROUTE_POLICY]: FileText,
  [FeatureGroup.ROUTE_MAP]: MapPin,
  [FeatureGroup.LOCAL_ROUTE]: Router,
  [FeatureGroup.BGP_AS_PATH]: Workflow,
  [FeatureGroup.BGP_COMMUNITY]: Network,
  [FeatureGroup.BGP_EXTENDED_COMMUNITY]: Network,
  [FeatureGroup.BGP_LARGE_COMMUNITY]: Network,
  [FeatureGroup.MULTICAST]: Radio,
  [FeatureGroup.IGMP_PROXY]: Wifi,
  [FeatureGroup.PIM]: Radio,
  [FeatureGroup.PIM6]: Radio,
  [FeatureGroup.SYSTEM]: Server,
  [FeatureGroup.CONFIGURATION]: Server,
  [FeatureGroup.MONITORING]: Activity,
  [FeatureGroup.SSH_CONSOLE]: Terminal,
  [FeatureGroup.DASHBOARD]: Server,
  [FeatureGroup.SITES_INSTANCES]: Building2,
  [FeatureGroup.USER_MANAGEMENT]: UserCircle,
  [FeatureGroup.POWER]: Power,
  [FeatureGroup.HIGH_AVAILABILITY]: Shield,
  [FeatureGroup.VXLAN]: Network,
  [FeatureGroup.TUNNEL]: Waypoints,
  [FeatureGroup.BONDING]: Network,
  [FeatureGroup.BRIDGE]: Network,
  [FeatureGroup.DUMMY]: Network,
  [FeatureGroup.ETHERNET]: Network,
  [FeatureGroup.VLAN]: Network,
  [FeatureGroup.GENEVE]: Network,
  [FeatureGroup.INPUT_IFACE]: Network,
  [FeatureGroup.LOOPBACK]: Router,
  [FeatureGroup.MACSEC]: Lock,
  [FeatureGroup.PSEUDO_ETHERNET]: Network,
  [FeatureGroup.VIRTUAL_ETHERNET]: Network,
  [FeatureGroup.VPP]: Network,
  [FeatureGroup.VTI]: Lock,
  [FeatureGroup.WIRELESS]: Wifi,
  [FeatureGroup.WWAN]: Wifi,
};

export function ViewInstanceAccessModal({
  open,
  onOpenChange,
  instance,
}: ViewInstanceAccessModalProps) {
  const t = useTranslations("userManagement");
  // Feature and permission names are the grant editor's.
  const ta = useTranslations("authentication");
  const tc = useTranslations("common");
  const roleLabel = (role: string) => {
    const key = roleValueKey(role);
    return key ? ta(key) : role;
  };
  // The users are read while the sheet is open, and again whenever `reload` is bumped. A failed
  // read keeps the users of the last good one.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<InstanceUserListItem> | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    userManagementService
      .getInstanceUsers(instance.id)
      .then((users) => {
        if (!stale) setLoad(listRead(reload, users));
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("viewAccess.loadFailed"))));
      });
    return () => {
      stale = true;
    };
  }, [open, instance.id, reload, t]);

  const users = load?.rows ?? NO_USERS;
  const error = load?.error ?? null;
  const refreshing = load?.reload !== reload;
  const reloadUsers = () => setReload((count) => count + 1);

  const query = searchQuery.trim();
  // A role is found by the label the list shows, in the language it is shown in.
  const filteredUsers = users.filter((user) =>
    searchMatches(query, [user.user_name, user.user_email, user.role, roleLabel(user.role)]),
  );

  const toggleUserExpand = (userId: string) => {
    setExpandedUserId(expandedUserId === userId ? null : userId);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[500px] p-0 flex flex-col">
        {/* Sticky Header */}
        <div className="px-6 py-4 border-b bg-background sticky top-0 z-10">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-3">
              <span className="h-10 w-10 rounded-md bg-primary/10 flex items-center justify-center">
                <Server className="h-5 w-5 text-primary" />
              </span>
              <span className="text-lg font-semibold">{instance.name}</span>
            </SheetTitle>
            <SheetDescription className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" />
              {instance.siteName}
            </SheetDescription>
          </SheetHeader>

          {/* Search */}
          <div className="relative mt-4">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("viewAccess.searchPlaceholder")}
              placeholder={t("viewAccess.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>

          {/* Stats */}
          {load !== null && !error && (
            <div className="mt-3 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {query
                  ? t("viewAccess.usersFound", { count: filteredUsers.length })
                  : t("viewAccess.userCount", { count: filteredUsers.length })}
              </span>
              <Button onClick={reloadUsers} variant="ghost" size="sm" disabled={refreshing}>
                <RefreshCw className={refreshing ? "h-3.5 w-3.5 mr-1.5 animate-spin" : "h-3.5 w-3.5 mr-1.5"} />
                {tc("refresh")}
              </Button>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="px-6 py-4">
            {error ? (
              // Kept while the retry runs, so the sheet does not flash back to the spinner.
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <FormErrorLine message={error} />
                </div>
                <Button variant="ghost" size="sm" onClick={reloadUsers} disabled={refreshing}>
                  <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {tc("retry")}
                </Button>
              </div>
            ) : load === null ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-border rounded-lg">
                <User className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">
                  {query ? t("users.noMatches") : t("viewAccess.empty")}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredUsers.map((user) => {
                  const roleStyle = ROLE_STYLES[editorRole(user.role)] || ROLE_STYLES.VIEWER;
                  const RoleIcon = roleStyle.icon;
                  const isExpanded = expandedUserId === user.user_id;

                  return (
                    <div
                      key={user.user_id}
                      className="border border-border rounded-lg overflow-hidden hover:border-primary/50 transition-colors"
                    >
                      {/* User header - clickable */}
                      <button
                        type="button"
                        onClick={() => toggleUserExpand(user.user_id)}
                        aria-expanded={isExpanded}
                        className="w-full p-4 flex items-center gap-3 hover:bg-accent/50 transition-colors text-left"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}

                        {/* Avatar */}
                        <span className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <span className="text-sm font-medium text-primary">
                            {user.user_name?.charAt(0).toUpperCase() || user.user_email.charAt(0).toUpperCase()}
                          </span>
                        </span>

                        {/* User info */}
                        <span className="block flex-1 min-w-0">
                          <span className="block font-medium text-sm text-foreground truncate">
                            {user.user_name || t("unnamedUser")}
                          </span>
                          <span className="block text-xs text-muted-foreground truncate">
                            {user.user_email}
                          </span>
                        </span>

                        {/* Role badge */}
                        <Badge
                          variant="secondary"
                          className={`${roleStyle.bg} ${roleStyle.text} border-0 flex-shrink-0`}
                        >
                          <RoleIcon className="h-3 w-3 mr-1" />
                          {roleLabel(user.role)}
                        </Badge>
                      </button>

                      {/* Expanded details */}
                      {isExpanded && (
                        <div className="border-t border-border bg-muted/30 p-4">
                          {user.role === "ADMIN" ? (
                            <div className="flex items-start gap-3">
                              <div className="h-8 w-8 rounded-md bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                                <Shield className="h-4 w-4 text-red-700 dark:text-red-400" />
                              </div>
                              <div>
                                <div className="font-medium text-sm text-foreground mb-1">
                                  {t("viewAccess.fullAdminTitle")}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {t("viewAccess.fullAdminDescription")}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                                {ta("grant.featurePermissions")}
                              </div>
                              {user.feature_permissions && user.feature_permissions.length > 0 ? (
                                <div className="space-y-2">
                                  {user.feature_permissions.map((perm) => {
                                    // Ids from the API that this frontend does not know yet show as-is.
                                    const FeatureIcon = FEATURE_ICONS[perm.feature] ?? KeyRound;
                                    const featureKey = `features.${perm.feature}` as const;
                                    const featureName = ta.has(featureKey) ? ta(featureKey) : perm.feature;

                                    return (
                                      <div
                                        key={perm.feature}
                                        className="flex items-center justify-between p-2 rounded-md bg-background border border-border"
                                      >
                                        <div className="flex items-center gap-2">
                                          <FeatureIcon className="h-4 w-4 text-muted-foreground" />
                                          <span className="text-sm font-medium">{featureName}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                          {perm.can_edit ? (
                                            <Badge variant="outline" className="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800">
                                              <Edit3 className="h-3 w-3 mr-1" />
                                              {tc("edit")}
                                            </Badge>
                                          ) : perm.can_view ? (
                                            <Badge variant="outline" className="bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-400 border-gray-200 dark:border-gray-700">
                                              <Eye className="h-3 w-3 mr-1" />
                                              {ta("tree.view")}
                                            </Badge>
                                          ) : (
                                            <Badge variant="outline" className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800">
                                              <X className="h-3 w-3 mr-1" />
                                              {t("viewAccess.noAccess")}
                                            </Badge>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-sm text-muted-foreground italic">
                                  {t("viewAccess.noFeaturePermissions")}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
