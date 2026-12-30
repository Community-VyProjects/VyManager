"use client";

export const dynamic = 'force-dynamic';

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate, type Granted } from "@/components/layout/ReadGate";
import { BabelContent } from "@/components/babel/BabelContent";
import { BgpContent } from "@/components/bgp/BgpContent";
import { IsisContent } from "@/components/isis/IsisContent";
import { OpenfabricContent } from "@/components/openfabric/OpenfabricContent";
import { OspfContent } from "@/components/ospf/OspfContent";
import { Ospfv3Content } from "@/components/ospfv3/Ospfv3Content";
import { RipContent } from "@/components/rip/RipContent";
import { RipngContent } from "@/components/ripng/RipngContent";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Network, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useNavTitle } from "@/i18n/nav-title";
import { PAGE_FEATURES, UNICAST_PROTOCOL_FEATURES, readableTabs } from "@/lib/page-features";
import { shownSection } from "@/lib/query-tabs";
import { useSectionPick } from "@/hooks/useSectionPick";
import { FeatureGroup } from "@/lib/api/user-management";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

type ProtocolType = keyof typeof UNICAST_PROTOCOL_FEATURES;

function UnicastProtocolsScreen({ canRead }: Pick<Granted, "canRead">) {
  const t = useTranslations("routingPages");
  const searchParams = useSearchParams();
  const asked = searchParams.get("protocol");
  // The whole link: a click holds until any of it changes, not only the protocol it names.
  const link = searchParams.toString();
  // The gate opened the page for at least one of these; a protocol the user may not read stays hidden.
  const protocols = readableTabs(UNICAST_PROTOCOL_FEATURES, canRead);
  // A click picks a protocol until the link changes.
  const [pick, setPick] = useSectionPick<ProtocolType>(link);
  const selectedProtocol = shownSection(protocols, asked, link, pick);

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Protocol Selector */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3 mb-2">
              <Network className="h-6 w-6 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("unicast.title")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("unicast.subtitle")}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Protocol List */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {protocols.map((protocol) => (
                <button
                  key={protocol}
                  onClick={() => setPick({ link, id: protocol })}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedProtocol === protocol
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedProtocol === protocol ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Network className={cn(
                        "h-4 w-4",
                        selectedProtocol === protocol ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={cn(
                          "font-medium text-sm",
                          selectedProtocol === protocol ? "text-foreground" : "text-foreground"
                        )}>
                          {t(`unicast.items.${protocol}.name`)}
                        </span>
                        {selectedProtocol === protocol && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t(`unicast.items.${protocol}.description`)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </ScrollArea>
        </SplitPageSide>

        {/* Main Content Area */}
        <SplitPageContent>
          {selectedProtocol === "bgp" ? (
            <BgpContent />
          ) : selectedProtocol === "ospf" ? (
            <OspfContent />
          ) : selectedProtocol === "ospfv3" ? (
            <Ospfv3Content />
          ) : selectedProtocol === "babel" ? (
            <BabelContent />
          ) : selectedProtocol === "isis" ? (
            <IsisContent />
          ) : selectedProtocol === "openfabric" ? (
            <OpenfabricContent />
          ) : selectedProtocol === "rip" ? (
            <RipContent />
          ) : selectedProtocol === "ripng" ? (
            <RipngContent />
          ) : null}
        </SplitPageContent>
      </SplitPage>
    </AppLayout>
  );
}

function UnicastProtocolsPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={PAGE_FEATURES[FeatureGroup.UNICAST_PROTOCOLS]} page={navTitle("Unicast Protocols")}>
      {({ canRead }) => <UnicastProtocolsScreen canRead={canRead} />}
    </ReadGate>
  );
}

export default function UnicastProtocolsPage() {
  return (
    <Suspense>
      <UnicastProtocolsPageInner />
    </Suspense>
  );
}
