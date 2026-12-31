"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { MdnsContent } from "@/components/service/mdns/MdnsContent";

export default function MdnsPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.MDNS} page={navTitle("mDNS")}>
      <MdnsContent />
    </ReadGate>
  );
}
