"use client";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { RouterAdvertContent } from "@/components/service/router-advert/RouterAdvertContent";

export default function RouterAdvertPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.ROUTER_ADVERT} page={navTitle("Router Advert")}>
      <RouterAdvertContent />
    </ReadGate>
  );
}
