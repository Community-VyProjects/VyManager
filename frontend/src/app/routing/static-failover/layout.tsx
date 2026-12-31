"use client";

import { useEffect } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoading } from "@/components/layout/PageStates";
import { ReadGate, type Granted } from "@/components/layout/ReadGate";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { MapPin, ChevronRight, Route, Activity } from "lucide-react";
import { useRouter, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PAGE_FEATURES, STATIC_FAILOVER_FEATURES, readableTabs } from "@/lib/page-features";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

type RouteType = keyof typeof STATIC_FAILOVER_FEATURES;

const TABS: Record<RouteType, { icon: React.ComponentType<{ className?: string }>; href: string }> = {
  static: { icon: Route, href: "/routing/static-failover/static-routes" },
  failover: { icon: Activity, href: "/routing/static-failover/failover" },
};

function StaticFailoverTabs({ canRead, children }: Pick<Granted, "canRead"> & { children: React.ReactNode }) {
  const t = useTranslations("staticRoutes");
  const router = useRouter();
  const pathname = usePathname();
  // The gate opened the layout for at least one of these; a tab the user may not read stays hidden.
  const routes = readableTabs(STATIC_FAILOVER_FEATURES, canRead).map((id) => ({ id, ...TABS[id] }));
  const onReadableTab = routes.some((route) => pathname === route.href);
  const firstTab = routes[0]?.href;

  // The base path, or a tab the user may not read, goes to the first readable tab.
  useEffect(() => {
    if (!onReadableTab && firstTab) router.replace(firstTab);
  }, [onReadableTab, firstTab, router]);

  const isActive = (href: string) => pathname === href;

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Route Type Selector */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3 mb-2">
              <MapPin className="h-6 w-6 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("layout.title")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("layout.subtitle")}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Route Type List */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {routes.map((route) => {
                const Icon = route.icon;
                const active = isActive(route.href);
                return (
                  <button
                    key={route.id}
                    onClick={() => router.push(route.href)}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      active
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        active ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Icon className={cn(
                          "h-4 w-4",
                          active ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={cn(
                            "font-medium text-sm",
                            active ? "text-foreground" : "text-foreground"
                          )}>
                            {t(`layout.routes.${route.id}.name`)}
                          </span>
                          {active && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t(`layout.routes.${route.id}.description`)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </SplitPageSide>

        {/* Main Content Area */}
        <SplitPageContent>
          {/* A tab mounts only when the user may read it; until the redirect lands there is nothing to show. */}
          {onReadableTab ? children : <PageLoading />}
        </SplitPageContent>
      </SplitPage>
    </AppLayout>
  );
}

export default function StaticFailoverLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={PAGE_FEATURES[FeatureGroup.STATIC_ROUTES]} page={navTitle("Static & Failover")}>
      {({ canRead }) => <StaticFailoverTabs canRead={canRead}>{children}</StaticFailoverTabs>}
    </ReadGate>
  );
}
