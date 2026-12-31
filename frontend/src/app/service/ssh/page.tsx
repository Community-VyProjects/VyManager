"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SSHContent } from "@/components/service/ssh/SSHContent";

export default function SSHPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SSH} page={navTitle("SSH")}>
      <SSHContent />
    </ReadGate>
  );
}
