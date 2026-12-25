"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { WANContent } from "@/components/load-balancing/WANContent";

export default function WANPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LOAD_BALANCING} page={navTitle("WAN")}>
      <WANContent />
    </ReadGate>
  );
}
