"use client";

import { InProgress } from "@/components/layout/InProgress";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";

export default function SystemServicesPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SYSTEM} page={navTitle("System")}>
      <InProgress />
    </ReadGate>
  );
}
