"use client";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DHCPv6ServerContent } from "@/components/service/dhcpv6-server/DHCPv6ServerContent";

export default function DHCPv6ServerPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DHCPV6_SERVER} page={navTitle("DHCPv6 Server")}>
      <DHCPv6ServerContent />
    </ReadGate>
  );
}
