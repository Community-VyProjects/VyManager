"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { HTTPSContent } from "@/components/service/https/HTTPSContent";

export default function HTTPSPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.HTTPS} page={navTitle("HTTPS")}>
      <HTTPSContent />
    </ReadGate>
  );
}
