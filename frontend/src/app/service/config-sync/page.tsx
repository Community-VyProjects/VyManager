"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { ConfigSyncContent } from "@/components/service/config-sync/ConfigSyncContent";

export default function ConfigSyncPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.CONFIG_SYNC} page={navTitle("Config Sync")}>
      <ConfigSyncContent />
    </ReadGate>
  );
}
