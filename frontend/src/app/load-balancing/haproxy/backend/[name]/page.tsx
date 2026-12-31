"use client";

import { Suspense, use } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { HAProxyBackendDetail } from "@/components/load-balancing/HAProxyBackendDetail";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";

interface Props {
  params: Promise<{ name: string }>;
}

export default function HAProxyBackendPage({ params }: Props) {
  const { name } = use(params);
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LOAD_BALANCING} page={navTitle("HAProxy")}>
      <Suspense>
        <HAProxyBackendDetail backendName={decodeURIComponent(name)} />
      </Suspense>
    </ReadGate>
  );
}
