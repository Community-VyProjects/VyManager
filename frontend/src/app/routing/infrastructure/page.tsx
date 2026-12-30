"use client";

export const dynamic = 'force-dynamic';

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoading } from "@/components/layout/PageStates";
import { ReadGate, type Granted } from "@/components/layout/ReadGate";
import { InProgress } from "@/components/layout/InProgress";
import { BfdContent } from "@/components/bfd/BfdContent";
import { MplsContent } from "@/components/mpls/MplsContent";
import { NhrpContent } from "@/components/nhrp/NhrpContent";
import { RpkiContent } from "@/components/rpki/RpkiContent";
import { TrafficEngineeringContent } from "@/components/traffic-engineering/TrafficEngineeringContent";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Settings, ChevronRight, Activity, Box, Waypoints, Globe, Shield, GitBranch } from "lucide-react";
import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { useNavTitle } from "@/i18n/nav-title";
import { shownSection } from "@/lib/query-tabs";
import { useSectionPick } from "@/hooks/useSectionPick";
import { FeatureGroup } from "@/lib/api/user-management";
import { trafficEngineeringService } from "@/lib/api/traffic-engineering";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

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

function InfrastructureScreen({ canRead }: Pick<Granted, "canRead">) {
  const t = useTranslations("routingPages");
  const searchParams = useSearchParams();
  const asked = searchParams.get("section");
  // The whole link: a click holds until any of it changes, not only the section it names.
  const link = searchParams.toString();
  const readsTe = canRead(FeatureGroup.TRAFFIC_ENGINEERING);
  // Whether this router has traffic engineering: asked only for a user who may read it; null until answered.
  const [teSupported, setTeSupported] = useState<boolean | null>(null);

  useEffect(() => {
    if (!readsTe) return;
    let stale = false;
    trafficEngineeringService
      .getCapabilities()
      .then((caps) => {
        if (!stale) setTeSupported(caps.features.traffic_engineering.supported);
      })
      .catch(() => {
        if (!stale) setTeSupported(false);
      });
    return () => {
      stale = true;
    };
  }, [readsTe]);

  // A component the user may not read, or this router does not have, stays hidden. The gate opened the page for
  // one the user may read, so none is left only for a reader of traffic engineering alone on a router without it.
  const infrastructure = allInfrastructure.filter(
    (infra) => canRead(infra.permission) && (!infra.requiresCapability || teSupported === true),
  );
  // A click picks a component until the link changes.
  const [pick, setPick] = useSectionPick<InfraType>(link);
  // Until the router has answered, a page that would open on traffic engineering waits instead of opening elsewhere first.
  const teUnanswered = readsTe && teSupported === null;
  const waiting = teUnanswered && (infrastructure.length === 0 || (asked === "traffic-engineering" && pick?.link !== link));
  const selectedInfra = shownSection(infrastructure.map((infra) => infra.id), asked, link, pick);

  // Nothing to show until the router has said whether it has traffic engineering: the gate's spinner goes on.
  if (waiting) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Infrastructure Selector */}
        <SplitPageSide className="w-80 bg-card">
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
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {infrastructure.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <p className="text-sm text-muted-foreground">{t("infrastructure.unsupported")}</p>
                </div>
              ) : (
                infrastructure.map((infra) => {
                const Icon = infra.icon;
                return (
                  <button
                    key={infra.id}
                    onClick={() => setPick({ link, id: infra.id })}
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
        </SplitPageSide>

        {/* Main Content Area */}
        <SplitPageContent>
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
          ) : selectedInfra === "segment-routing" ? (
            <InProgress />
          ) : (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-muted-foreground">{t("infrastructure.unsupported")}</p>
            </div>
          )}
        </SplitPageContent>
      </SplitPage>
    </AppLayout>
  );
}

function InfrastructurePageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={allInfrastructure.map((infra) => infra.permission)} page={navTitle("Routing Infrastructure")}>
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
