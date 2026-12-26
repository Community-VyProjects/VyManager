"use client";

import { FailoverContent } from "@/components/failover/FailoverContent";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";

export default function FailoverPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.FAILOVER} page={navTitle("Static & Failover")}>
      <FailoverContent />
    </ReadGate>
  );
}
