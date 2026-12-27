"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DNSForwardingContent } from "@/components/service/dns-forwarding/DNSForwardingContent";

export default function DNSForwardingPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DNS_FORWARDING} page={navTitle("DNS Forwarding")}>
      <DNSForwardingContent />
    </ReadGate>
  );
}
