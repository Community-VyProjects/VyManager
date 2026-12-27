"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SLAContent } from "@/components/service/sla/SLAContent";

export default function SLAPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SLA} page={navTitle("SLA")}>
      <SLAContent />
    </ReadGate>
  );
}
