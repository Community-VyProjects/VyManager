"use client";

export const dynamic = 'force-dynamic';

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate, type GrantedPermissions } from "@/components/layout/ReadGate";
import { InProgress } from "@/components/layout/InProgress";
import { BfdContent } from "@/components/bfd/BfdContent";
import { MplsContent } from "@/components/mpls/MplsContent";
import { NhrpContent } from "@/components/nhrp/NhrpContent";
import { RpkiContent } from "@/components/rpki/RpkiContent";
import { TrafficEngineeringContent } from "@/components/traffic-engineering/TrafficEngineeringContent";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Settings, ChevronRight, Activity, Box, Waypoints, Globe, Shield, GitBranch } from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import { cn } from "@/lib/utils";
import { FeatureGroup } from "@/lib/api/user-management";
import { trafficEngineeringService } from "@/lib/api/traffic-engineering";

type InfraType = "bfd" | "mpls" | "segment-routing" | "nhrp" | "rpki" | "traffic-engineering";

const allInfrastructure: {
  id: InfraType;
  icon: React.ComponentType<{ className?: string }>;
  permission: FeatureGroup;
  requiresCapability?: boolean;
}[] = [
  { id: "bfd", icon: Activity, permission: FeatureGroup.BFD },
  { id: "mpls", icon: Box, permission: FeatureGroup.MPLS },
  { id: "segment-routing", icon: Waypoints, permission: FeatureGroup.SEGMENT_ROUTING },
  { id: "nhrp", icon: Globe, permission: FeatureGroup.NHRP },
  { id: "rpki", icon: Shield, permission: FeatureGroup.RPKI },
  { id: "traffic-engineering", icon: GitBranch, permission: FeatureGroup.TRAFFIC_ENGINEERING, requiresCapability: true },
];
const INFRASTRUCTURE_PERMISSIONS = allInfrastructure.map((infra) => infra.permission);

function InfrastructureScreen({ canRead }: Pick<GrantedPermissions, "canRead">) {
  const t = useTranslations("routingPages");
  const searchParams = useSearchParams();
  const teReadable = canRead(FeatureGroup.TRAFFIC_ENGINEERING);
  const [teSupported, setTeSupported] = useState<boolean | null>(null);

  // The capability is asked only of a user who may read traffic engineering.
  useEffect(() => {
    if (!teReadable) return;
    trafficEngineeringService
      .getCapabilities()
      .then((caps) => setTeSupported(caps.features.traffic_engineering.supported))
      .catch(() => setTeSupported(false));
  }, [teReadable]);

  // Filter infrastructure based on user permissions and capabilities
  const infrastructure = useMemo(() => {
    return allInfrastructure.filter((infra) => {
      if (!canRead(infra.permission)) return false;
      if (infra.requiresCapability && teSupported !== true) return false;
      return true;
    });
  }, [canRead, teSupported]);

  const [selectedInfra, setSelectedInfra] = useState<InfraType | null>(null);

  // Auto-select first available infrastructure component or use the requested section
  useEffect(() => {
    if (infrastructure.length === 0) return;

    const section = searchParams.get("section") as InfraType | null;

    if (section && infrastructure.some((infra) => infra.id === section)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- initialize selection from URL/data on load
      setSelectedInfra(section);
      return;
    }

    if (!selectedInfra) {
      setSelectedInfra(infrastructure[0].id);
    }
  }, [infrastructure, selectedInfra, searchParams]);

  return (
    <AppLayout>
      <div className="flex h-full">
        {/* Left Sidebar - Infrastructure Selector */}
        <div className="w-80 border-r border-border bg-card flex flex-col h-full">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3 mb-2">
              <Settings className="h-6 w-6 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("infrastructure.title")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("infrastructure.subtitle")}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Infrastructure List */}
          <ScrollArea className="flex-1 px-3">
            <div className="space-y-1 py-3">
              {infrastructure.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <p className="text-sm text-muted-foreground">{t("infrastructure.empty")}</p>
                </div>
              ) : (
                infrastructure.map((infra) => {
                const Icon = infra.icon;
                return (
                  <button
                    key={infra.id}
                    onClick={() => setSelectedInfra(infra.id)}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedInfra === infra.id
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedInfra === infra.id ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Icon className={cn(
                          "h-4 w-4",
                          selectedInfra === infra.id ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={cn(
                            "font-medium text-sm",
                            selectedInfra === infra.id ? "text-foreground" : "text-foreground"
                          )}>
                            {t(`infrastructure.items.${infra.id}.name`)}
                          </span>
                          {selectedInfra === infra.id && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t(`infrastructure.items.${infra.id}.description`)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Main Content Area */}
        <div className="flex-1">
          {selectedInfra === "bfd" ? (
            <BfdContent />
          ) : selectedInfra === "mpls" ? (
            <MplsContent />
          ) : selectedInfra === "nhrp" ? (
            <NhrpContent />
          ) : selectedInfra === "rpki" ? (
            <RpkiContent />
          ) : selectedInfra === "traffic-engineering" ? (
            <TrafficEngineeringContent />
          ) : selectedInfra === null ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-muted-foreground">{t("infrastructure.loading")}</p>
            </div>
          ) : (
            <InProgress />
          )}
        </div>
      </div>
    </AppLayout>
  );
}

function InfrastructurePageInner() {
  const t = useTranslations("routingPages");
  return (
    <ReadGate feature={INFRASTRUCTURE_PERMISSIONS} deniedText={t("infrastructure.empty")}>
      {({ canRead }) => <InfrastructureScreen canRead={canRead} />}
    </ReadGate>
  );
}

export default function InfrastructurePage() {
  return (
    <Suspense>
      <InfrastructurePageInner />
    </Suspense>
  );
}
