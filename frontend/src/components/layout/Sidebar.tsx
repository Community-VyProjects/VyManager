"use client";

import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, LogOut, User, Building2, Power, PowerOff, Bug } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { answeredRun } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { signOutFully } from "@/lib/logout";
import { useSessionStore } from "@/store/session-store";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { LanguageSelector } from "@/components/ui/language-selector";
import { SearchCommand } from "@/components/search/SearchCommand";
import { BugReportModal } from "@/components/bug-report/BugReportModal";

import { getSidebarNavigation, type NavItem, type NavChild } from "@/lib/navigation";
import { useNavTitle } from "@/i18n/nav-title";

/** The parent menus that hold the page shown. */
function activeParents(pathname: string, appliance: boolean): string[] {
  return getSidebarNavigation({ appliance })
    .filter((item) => item.children?.some((child) => pathname === child.href))
    .map((item) => item.title);
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function Sidebar() {
  const t = useTranslations("sidebar");
  // The disconnect confirm asks the sites page's question, from its catalog.
  const ts = useTranslations("sites");
  const navTitle = useNavTitle();
  const pathname = usePathname();
  const router = useRouter();
  const { activeSession, loadSession, disconnectFromInstance, appliance } = useSessionStore();
  // The open parent menus, with the route they were opened for: a navigation opens the parents of the new page.
  const route = `${appliance}:${pathname}`;
  const [menus, setMenus] = useState(() => ({ route, open: activeParents(pathname, appliance) }));
  if (menus.route !== route) setMenus({ route, open: activeParents(pathname, appliance) });
  const openItems = menus.open;
  const [bugReportOpen, setBugReportOpen] = useState(false);
  const { data: session } = useSession();
  const { canRead } = usePermissions();
  // The instance the disconnect confirm was opened for; it stays set after close so the text does not change.
  const [disconnectSubject, setDisconnectSubject] = useState<{ id: string; name: string } | null>(null);
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  // Load active session on mount
  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const handleLogout = async () => {
    await signOutFully(activeSession ? () => disconnectFromInstance() : undefined);
    router.push("/login");
  };

  const toggleItem = (title: string) => {
    setMenus((previous) => ({
      ...previous,
      open: previous.open.includes(title)
        ? previous.open.filter((item) => item !== title)
        : [...previous.open, title],
    }));
  };

  const openDisconnect = () => {
    if (!activeSession) return;
    setDisconnectSubject({ id: activeSession.instance_id, name: activeSession.instance_name });
    setDisconnectOpen(true);
  };

  const disconnectConfirm = (subject: { id: string; name: string }): PageConfirmAction => ({
    title: ts("disconnect"),
    description: ts.rich("confirm.disconnect", { name: subject.name, strong }),
    confirmLabel: ts("disconnect"),
    failedMessage: ts("confirm.disconnectFailed"),
    run: answeredRun(disconnectFromInstance, ts("confirm.disconnectFailed")),
    onSuccess: () => router.push("/sites"),
  });

  // The sidebar stays mounted: a session that ended or moved to another instance closes the confirm.
  if (disconnectOpen && disconnectSubject?.id !== activeSession?.instance_id) setDisconnectOpen(false);

  /**
   * Filter navigation items based on user permissions.
   * Only shows items if:
   * 1. No permission required, OR
   * 2. User has READ access to the required feature
   * 3. Special case: Unicast Protocols shows if user has any routing protocol permission
   */
  const filterNavigation = (items: NavItem[]): NavItem[] => {
    return items.map((item) => {
      // Filter children first
      if (item.children) {
        const visibleChildren = item.children.filter((child) => {
          // If no permission required, always show
          if (!child.requiredPermission) return true;

          // Special case for Unicast Protocols: show if user has UNICAST_PROTOCOLS
          // OR any individual routing protocol permission
          if (child.requiredPermission === FeatureGroup.UNICAST_PROTOCOLS) {
            return canRead(FeatureGroup.UNICAST_PROTOCOLS) ||
                   canRead(FeatureGroup.BGP) ||
                   canRead(FeatureGroup.OSPF) ||
                   canRead(FeatureGroup.OSPFV3) ||
                   canRead(FeatureGroup.ISIS) ||
                   canRead(FeatureGroup.OPENFABRIC) ||
                   canRead(FeatureGroup.RIP) ||
                   canRead(FeatureGroup.RIPNG) ||
                   canRead(FeatureGroup.BABEL);
          }

          // Special case for Static & Failover: show if user has STATIC_ROUTES OR FAILOVER
          if (child.requiredPermission === FeatureGroup.STATIC_ROUTES) {
            return canRead(FeatureGroup.STATIC_ROUTES) || canRead(FeatureGroup.FAILOVER);
          }

          // Special case for Routing Infrastructure: show if user has ROUTING_INFRASTRUCTURE
          // OR any individual infrastructure component permission
          if (child.requiredPermission === FeatureGroup.ROUTING_INFRASTRUCTURE) {
            return canRead(FeatureGroup.ROUTING_INFRASTRUCTURE) ||
                   canRead(FeatureGroup.BFD) ||
                   canRead(FeatureGroup.MPLS) ||
                   canRead(FeatureGroup.SEGMENT_ROUTING) ||
                   canRead(FeatureGroup.NHRP) ||
                   canRead(FeatureGroup.RPKI) ||
                   canRead(FeatureGroup.TRAFFIC_ENGINEERING);
          }

          // Special case for Multicast: show if user has MULTICAST
          // OR any individual multicast protocol permission
          if (child.requiredPermission === FeatureGroup.MULTICAST) {
            return canRead(FeatureGroup.MULTICAST) ||
                   canRead(FeatureGroup.IGMP_PROXY) ||
                   canRead(FeatureGroup.PIM) ||
                   canRead(FeatureGroup.PIM6);
          }

          // Special cases for Firewall sub-features: show if user has FIREWALL OR the specific permission
          if (child.requiredPermission === FeatureGroup.FIREWALL_POLICIES) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_POLICIES);
          }
          if (child.requiredPermission === FeatureGroup.FIREWALL_BRIDGE) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_BRIDGE);
          }
          if (child.requiredPermission === FeatureGroup.FIREWALL_GROUPS) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_GROUPS);
          }
          if (child.requiredPermission === FeatureGroup.FIREWALL_ZONES) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_ZONES);
          }
          if (child.requiredPermission === FeatureGroup.FIREWALL_GLOBAL_OPTIONS) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_GLOBAL_OPTIONS);
          }
          if (child.requiredPermission === FeatureGroup.FIREWALL_FLOWTABLES) {
            return canRead(FeatureGroup.FIREWALL) || canRead(FeatureGroup.FIREWALL_FLOWTABLES);
          }

          // Special cases for Routing Policies: show if user has ROUTING_POLICIES OR the specific permission
          if (child.requiredPermission === FeatureGroup.ACCESS_LIST) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.ACCESS_LIST);
          }
          if (child.requiredPermission === FeatureGroup.PREFIX_LIST) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.PREFIX_LIST);
          }
          if (child.requiredPermission === FeatureGroup.ROUTE_POLICY) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.ROUTE_POLICY);
          }
          if (child.requiredPermission === FeatureGroup.ROUTE_MAP) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.ROUTE_MAP);
          }
          if (child.requiredPermission === FeatureGroup.LOCAL_ROUTE) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.LOCAL_ROUTE);
          }
          if (child.requiredPermission === FeatureGroup.BGP_AS_PATH) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.BGP_AS_PATH);
          }
          if (child.requiredPermission === FeatureGroup.BGP_COMMUNITY) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.BGP_COMMUNITY);
          }
          if (child.requiredPermission === FeatureGroup.BGP_EXTENDED_COMMUNITY) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.BGP_EXTENDED_COMMUNITY);
          }
          if (child.requiredPermission === FeatureGroup.BGP_LARGE_COMMUNITY) {
            return canRead(FeatureGroup.ROUTING_POLICIES) || canRead(FeatureGroup.BGP_LARGE_COMMUNITY);
          }

          // If permission required, check if user has READ access
          return canRead(child.requiredPermission);
        });

        // If all children are filtered out, hide the parent
        if (visibleChildren.length === 0) {
          return null;
        }

        return { ...item, children: visibleChildren };
      }

      // For items without children, check permission requirement
      if (item.requiredPermission && !canRead(item.requiredPermission)) {
        return null;
      }

      return item;
    }).filter((item): item is NavItem => item !== null);
  };

  const visibleNavigation = filterNavigation(getSidebarNavigation({ appliance }));

  return (
    <div className="flex h-screen w-64 flex-col border-r border-border/50 bg-card">
      {/* Header */}
      <div className="flex h-16 items-center border-b border-border/50 px-6 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <Image
              src="/vy-icon.png"
              alt={t("logoAlt")}
              width={40}
              height={40}
              className="object-contain"
              loader={({ src }) => src}
            />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-foreground glow-text">VyManager</h1>
            <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="px-3 pt-3 pb-1 shrink-0">
        <SearchCommand />
      </div>

      {/* Navigation */}
      <ScrollArea className="flex-1 px-3 py-4 min-h-0">
        <nav className="space-y-1">
          {visibleNavigation.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href ||
              item.children?.some(child => pathname === child.href);

            if (item.children) {
              const isOpen = openItems.includes(item.title);
              return (
                <Collapsible
                  key={item.title}
                  open={isOpen}
                  onOpenChange={() => toggleItem(item.title)}
                >
                  <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-all hover:bg-accent/50 hover:text-accent-foreground dark:hover:shadow-sm dark:hover:shadow-primary/5">
                    <span className="flex items-center gap-3">
                      <Icon className={cn(
                        "h-4 w-4 transition-colors",
                        isActive ? "text-primary glow-text" : "text-muted-foreground group-hover:text-primary/80"
                      )} />
                      <span className={cn(
                        "transition-colors",
                        isActive ? "text-foreground" : "text-muted-foreground group-hover:text-foreground/80"
                      )}>{navTitle(item.title)}</span>
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-muted-foreground transition-transform group-hover:text-foreground/60",
                        isOpen && "rotate-180"
                      )}
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-1 space-y-1 pl-4">
                    {item.children.map((child: NavChild) => {
                      const isChildActive = pathname === child.href;
                      const ChildIcon = child.icon;
                      return (
                        <Link
                          key={`${child.href}-${child.title}`}
                          href={child.href}
                          className={cn(
                            "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-all",
                            isChildActive
                              ? "bg-accent/50 text-accent-foreground font-medium shadow-sm shadow-primary/10"
                              : "text-muted-foreground hover:bg-accent/30 hover:text-accent-foreground dark:hover:shadow-sm dark:hover:shadow-primary/5"
                          )}
                        >
                          {ChildIcon ? (
                            <ChildIcon
                              className={cn(
                                "h-3.5 w-3.5 shrink-0 transition-colors",
                                isChildActive ? "text-primary glow-text" : "text-muted-foreground group-hover:text-primary/70"
                              )}
                            />
                          ) : (
                            <span
                              className={cn(
                                "h-1.5 w-1.5 shrink-0 rounded-full transition-all",
                                isChildActive ? "bg-primary glow-primary-subtle" : "bg-muted-foreground/40 group-hover:bg-primary/60"
                              )}
                            />
                          )}
                          {navTitle(child.title)}
                        </Link>
                      );
                    })}
                  </CollapsibleContent>
                </Collapsible>
              );
            }

            return (
              <Link
                key={item.title}
                href={item.href!}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-all",
                  isActive
                    ? "bg-accent/50 text-accent-foreground shadow-sm shadow-primary/10"
                    : "text-muted-foreground hover:bg-accent/30 hover:text-accent-foreground dark:hover:shadow-sm dark:hover:shadow-primary/5"
                )}
              >
                <Icon className={cn(
                  "h-4 w-4 transition-colors",
                  isActive ? "text-primary glow-text" : "text-muted-foreground group-hover:text-primary/70"
                )} />
                {navTitle(item.title)}
              </Link>
            );
          })}
        </nav>
      </ScrollArea>

      {/* Footer */}
      <div className="border-t border-border/50 p-3 space-y-2 shrink-0">
        {/* Report a Bug */}
        <Button
          onClick={() => setBugReportOpen(true)}
          variant="ghost"
          size="sm"
          className="w-full justify-center gap-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <Bug className="h-3.5 w-3.5" />
          {t("reportBug")}
        </Button>
        <BugReportModal open={bugReportOpen} onOpenChange={setBugReportOpen} />

        {/* Theme & Language */}
        <ThemeSelector />
        <LanguageSelector />

        {/* Active Instance Indicator */}
        {activeSession ? (
          <div className="flex items-center gap-2 rounded-lg bg-primary/10 border border-primary/30 px-2.5 py-2 glow-border">
            <Building2 className="h-4 w-4 text-primary glow-text shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-primary truncate">
                {activeSession.instance_name}
              </p>
              <p className="text-[11px] text-muted-foreground truncate leading-tight">
                {activeSession.site_name}
              </p>
            </div>
            <span
              className="h-2 w-2 rounded-full bg-primary animate-pulse glow-primary-subtle shrink-0"
              role="img"
              aria-label={t("connected")}
              title={t("connected")}
            />
            {!appliance && (
            <Button
              onClick={openDisconnect}
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
              title={t("disconnectFrom", { name: activeSession.instance_name })}
              aria-label={t("disconnectFrom", { name: activeSession.instance_name })}
            >
              <PowerOff className="h-3.5 w-3.5" />
            </Button>
            )}
          </div>
        ) : appliance ? null : (
          <Button
            onClick={() => router.push("/sites")}
            variant="default"
            size="sm"
            className="w-full justify-center gap-2 text-xs"
          >
            <Power className="h-3 w-3" />
            {t("connectToInstance")}
          </Button>
        )}

        {/* User Info & Logout (single compact row) */}
        <div className="flex items-center gap-2 rounded-lg bg-muted/30 border border-border/50 px-2.5 py-1.5">
          <User className="h-4 w-4 text-primary glow-text shrink-0" />
          <span className="flex-1 min-w-0 truncate text-xs font-semibold text-foreground">
            {session?.user?.name || session?.user?.email || t("userFallback")}
          </span>
          <Button
            onClick={handleLogout}
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
            title={t("logout")}
            aria-label={t("logout")}
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <PageConfirmDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        action={disconnectSubject && disconnectConfirm(disconnectSubject)}
      />
    </div>
  );
}
