"use client";

import { Suspense } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { HAProxyContent } from "@/components/load-balancing/HAProxyContent";

export default function HAProxyPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LOAD_BALANCING} page={navTitle("HAProxy")}>
      <Suspense>
        <HAProxyContent />
      </Suspense>
    </ReadGate>
  );
}
