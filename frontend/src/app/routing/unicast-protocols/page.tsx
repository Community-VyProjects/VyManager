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
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useNavTitle } from "@/i18n/nav-title";
import { shownSection, type SectionPick } from "@/lib/query-tabs";
import { FeatureGroup } from "@/lib/api/user-management";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

type ProtocolType = "bgp" | "ospf" | "ospfv3" | "isis" | "openfabric" | "rip" | "ripng" | "babel";

const allProtocols = [
  { id: "bgp" as ProtocolType, permission: FeatureGroup.BGP },
  { id: "ospf" as ProtocolType, permission: FeatureGroup.OSPF },
  { id: "ospfv3" as ProtocolType, permission: FeatureGroup.OSPFV3 },
  { id: "isis" as ProtocolType, permission: FeatureGroup.ISIS },
  { id: "openfabric" as ProtocolType, permission: FeatureGroup.OPENFABRIC },
  { id: "rip" as ProtocolType, permission: FeatureGroup.RIP },
  { id: "ripng" as ProtocolType, permission: FeatureGroup.RIPNG },
  { id: "babel" as ProtocolType, permission: FeatureGroup.BABEL },
];

function UnicastProtocolsScreen({ canRead }: Pick<Granted, "canRead">) {
  const t = useTranslations("routingPages");
  const searchParams = useSearchParams();
  const asked = searchParams.get("protocol");
  // The whole link: a click holds until any of it changes, not only the protocol it names.
  const link = searchParams.toString();
  // The gate opened the page for at least one of these; a protocol the user may not read stays hidden.
  const protocols = allProtocols.filter((protocol) => canRead(protocol.permission));
  // A click picks a protocol until the link changes.
  const [pick, setPick] = useState<SectionPick<ProtocolType> | null>(null);
  const selectedProtocol = shownSection(protocols.map((protocol) => protocol.id), asked, link, pick);

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - Protocol Selector */}
        <SplitPageSide className="w-80 bg-card h-full">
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
                  key={protocol.id}
                  onClick={() => setPick({ link, id: protocol.id })}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedProtocol === protocol.id
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedProtocol === protocol.id ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Network className={cn(
                        "h-4 w-4",
                        selectedProtocol === protocol.id ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={cn(
                          "font-medium text-sm",
                          selectedProtocol === protocol.id ? "text-foreground" : "text-foreground"
                        )}>
                          {t(`unicast.items.${protocol.id}.name`)}
                        </span>
                        {selectedProtocol === protocol.id && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t(`unicast.items.${protocol.id}.description`)}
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
    <ReadGate feature={allProtocols.map((protocol) => protocol.permission)} page={navTitle("Unicast Protocols")}>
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
