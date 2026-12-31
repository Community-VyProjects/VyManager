"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SNMPContent } from "@/components/service/snmp/SNMPContent";

export default function SNMPPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SNMP} page={navTitle("SNMP")}>
      <SNMPContent />
    </ReadGate>
  );
}
