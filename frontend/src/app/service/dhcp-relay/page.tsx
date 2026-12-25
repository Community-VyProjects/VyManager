"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DHCPRelayContent } from "@/components/service/dhcp-relay/DHCPRelayContent";

export default function DHCPRelayPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DHCP_RELAY} page={navTitle("DHCP Relay")}>
      <DHCPRelayContent />
    </ReadGate>
  );
}
