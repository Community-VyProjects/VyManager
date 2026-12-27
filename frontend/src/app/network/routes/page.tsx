"use client";

import { InProgress } from "@/components/layout/InProgress";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";

export default function RoutesPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.STATIC_ROUTES} page={navTitle("Static & Failover")}>
      <InProgress />
    </ReadGate>
  );
}
