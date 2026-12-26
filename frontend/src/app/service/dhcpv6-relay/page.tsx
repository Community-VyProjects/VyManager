"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DHCPv6RelayContent } from "@/components/service/dhcpv6-relay/DHCPv6RelayContent";

export default function DHCPv6RelayPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DHCPV6_RELAY} page={navTitle("DHCPv6 Relay")}>
      <DHCPv6RelayContent />
    </ReadGate>
  );
}
