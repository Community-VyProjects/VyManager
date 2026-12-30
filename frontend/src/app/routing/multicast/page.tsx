"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate, type Granted } from "@/components/layout/ReadGate";
import { IgmpProxyContent } from "@/components/igmp-proxy/IgmpProxyContent";
import { PimContent } from "@/components/pim/PimContent";
import { Pim6Content } from "@/components/pim6/Pim6Content";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Radio, ChevronRight, Wifi } from "lucide-react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";
import { shownSection } from "@/lib/query-tabs";
import { useSectionPick } from "@/hooks/useSectionPick";

type MulticastType = "igmp-proxy" | "pim" | "pim6";

const allMulticast = [
  { id: "igmp-proxy" as MulticastType, icon: Wifi, permission: FeatureGroup.IGMP_PROXY },
  { id: "pim" as MulticastType, icon: Radio, permission: FeatureGroup.PIM },
  { id: "pim6" as MulticastType, icon: Radio, permission: FeatureGroup.PIM6 },
];

function MulticastScreen({ canRead }: Pick<Granted, "canRead">) {
  const t = useTranslations("routingPages");
  // The gate opened the page for at least one of these; a protocol the user may not read stays hidden.
  const multicast = allMulticast.filter((protocol) => canRead(protocol.permission));
  const searchParams = useSearchParams();
  // The whole link: a click holds until any of it changes, not only the protocol it names.
  const link = searchParams.toString();
  const [pick, setPick] = useSectionPick<MulticastType>(link);
  const selectedMulticast = shownSection(multicast.map((protocol) => protocol.id), searchParams.get("section"), link, pick);

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Multicast Protocol Selector */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3 mb-2">
              <Radio className="h-6 w-6 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("multicast.title")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("multicast.subtitle")}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Multicast Protocol List */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {multicast.map((protocol) => {
                  const Icon = protocol.icon;
                  return (
                    <button
                      key={protocol.id}
                      onClick={() => setPick({ link, id: protocol.id })}
                      className={cn(
                        "w-full text-left rounded-lg px-3 py-3 transition-all",
                        selectedMulticast === protocol.id
                          ? "bg-accent text-accent-foreground shadow-sm"
                          : "hover:bg-accent/50"
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className={cn(
                          "mt-0.5 rounded-md p-1.5",
                          selectedMulticast === protocol.id ? "bg-primary/10" : "bg-muted"
                        )}>
                          <Icon className={cn(
                            "h-4 w-4",
                            selectedMulticast === protocol.id ? "text-primary" : "text-muted-foreground"
                          )} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className={cn(
                              "font-medium text-sm",
                              selectedMulticast === protocol.id ? "text-foreground" : "text-foreground"
                            )}>
                              {t(`multicast.items.${protocol.id}.name`)}
                            </span>
                            {selectedMulticast === protocol.id && (
                              <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {t(`multicast.items.${protocol.id}.description`)}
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
        <SplitPageContent className="overflow-hidden">
          {selectedMulticast === "igmp-proxy" ? (
            <IgmpProxyContent />
          ) : selectedMulticast === "pim" ? (
            <PimContent />
          ) : selectedMulticast === "pim6" ? (
            <Pim6Content />
          ) : null}
        </SplitPageContent>
      </SplitPage>
    </AppLayout>
  );
}

function MulticastPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={allMulticast.map((protocol) => protocol.permission)} page={navTitle("Multicast")}>
      {({ canRead }) => <MulticastScreen canRead={canRead} />}
    </ReadGate>
  );
}

export default function MulticastPage() {
  return (
    <Suspense>
      <MulticastPageInner />
    </Suspense>
  );
}
