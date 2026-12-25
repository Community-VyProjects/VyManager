"use client";

import { useEffect, useMemo, type ReactNode } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate, type GrantedPermissions } from "@/components/layout/ReadGate";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { MapPin, ChevronRight, Route, Activity } from "lucide-react";
import { useRouter, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { FeatureGroup } from "@/lib/api/user-management";

type RouteType = "static" | "failover";

const allRoutes = [
  { id: "static" as RouteType, icon: Route, href: "/routing/static-failover/static-routes", permission: FeatureGroup.STATIC_ROUTES },
  { id: "failover" as RouteType, icon: Activity, href: "/routing/static-failover/failover", permission: FeatureGroup.FAILOVER },
];
const ROUTE_PERMISSIONS = allRoutes.map((route) => route.permission);

function StaticFailoverScreen({ canRead, children }: Pick<GrantedPermissions, "canRead"> & { children: ReactNode }) {
  const t = useTranslations("staticRoutes");
  const router = useRouter();
  const pathname = usePathname();

  const routes = useMemo(() => {
    return allRoutes.filter((route) => canRead(route.permission));
  }, [canRead]);
  const onVisibleTab = routes.some((route) => pathname === route.href);
  const firstHref = routes[0].href;

  // Redirect to first visible tab if on the base path or on a tab the user can't access
  useEffect(() => {
    if (!onVisibleTab) router.replace(firstHref);
  }, [onVisibleTab, firstHref, router]);

  const isActive = (href: string) => pathname === href;

  return (
    <AppLayout>
      <div className="flex h-full">
        {/* Left Sidebar - Route Type Selector */}
        <div className="w-80 border-r border-border bg-card flex flex-col h-full">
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
          <ScrollArea className="flex-1 px-3">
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
        </div>

        {/* Main Content Area */}
        <div className="flex-1">
          {/* A tab the user may not read is not mounted while the redirect runs. */}
          {onVisibleTab ? children : null}
        </div>
      </div>
    </AppLayout>
  );
}

export default function StaticFailoverLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("staticRoutes");
  return (
    <ReadGate feature={ROUTE_PERMISSIONS} deniedText={t("layout.noPermission")}>
      {({ canRead }) => <StaticFailoverScreen canRead={canRead}>{children}</StaticFailoverScreen>}
    </ReadGate>
  );
}
