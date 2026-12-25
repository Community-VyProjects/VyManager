"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SaltMinionContent } from "@/components/service/salt-minion/SaltMinionContent";

export default function SaltMinionPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SALT_MINION} page={navTitle("Salt Minion")}>
      <SaltMinionContent />
    </ReadGate>
  );
}
