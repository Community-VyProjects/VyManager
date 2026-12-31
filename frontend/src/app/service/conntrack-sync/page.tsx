"use client";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { ConntrackSyncContent } from "@/components/service/conntrack-sync/ConntrackSyncContent";

export default function ConntrackSyncPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.CONNTRACK_SYNC} page={navTitle("Conntrack Sync")}>
      <ConntrackSyncContent />
    </ReadGate>
  );
}
