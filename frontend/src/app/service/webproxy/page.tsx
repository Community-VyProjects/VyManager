"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { WebProxyContent } from "@/components/service/webproxy/WebProxyContent";

export default function WebProxyPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.WEBPROXY} page={navTitle("Web Proxy")}>
      <WebProxyContent />
    </ReadGate>
  );
}
