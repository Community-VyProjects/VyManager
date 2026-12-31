"use client";

export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { SuricataContent } from "@/components/service/suricata/SuricataContent";

function SuricataPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SURICATA} page={navTitle("Suricata")}>
      <SuricataContent />
    </ReadGate>
  );
}

export default function SuricataPage() {
  return (
    <Suspense>
      <SuricataPageInner />
    </Suspense>
  );
}
