"use client";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { NdpProxyContent } from "@/components/service/ndp-proxy/NdpProxyContent";

export default function NdpProxyPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.NDP_PROXY} page={navTitle("NDP Proxy")}>
      <NdpProxyContent />
    </ReadGate>
  );
}
