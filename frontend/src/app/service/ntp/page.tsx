"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { NTPContent } from "@/components/service/ntp/NTPContent";

export default function NTPPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.NTP} page={navTitle("NTP")}>
      <NTPContent />
    </ReadGate>
  );
}
