"use client";

import { Suspense } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { DHCPServerContent } from "@/components/service/dhcp-server/DHCPServerContent";

export const dynamic = "force-dynamic";

export default function DHCPServerPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.DHCP} page={navTitle("DHCP Server")}>
      <Suspense>
        <DHCPServerContent />
      </Suspense>
    </ReadGate>
  );
}
