"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DNSDynamicContent } from "@/components/service/dns-dynamic/DNSDynamicContent";

export default function DNSDynamicPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DNS_DYNAMIC} page={navTitle("DNS Dynamic")}>
      <DNSDynamicContent />
    </ReadGate>
  );
}
