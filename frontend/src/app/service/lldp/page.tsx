"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { LLDPContent } from "@/components/service/lldp/LLDPContent";

export default function LLDPPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LLDP} page={navTitle("LLDP")}>
      <LLDPContent />
    </ReadGate>
  );
}
