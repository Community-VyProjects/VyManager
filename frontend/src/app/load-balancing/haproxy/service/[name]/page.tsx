"use client";

import { Suspense, use } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { HAProxyServiceDetail } from "@/components/load-balancing/HAProxyServiceDetail";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";

interface Props {
  params: Promise<{ name: string }>;
}

export default function HAProxyServicePage({ params }: Props) {
  const { name } = use(params);
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LOAD_BALANCING} page={navTitle("HAProxy")}>
      <Suspense>
        <HAProxyServiceDetail serviceName={decodeURIComponent(name)} />
      </Suspense>
    </ReadGate>
  );
}
