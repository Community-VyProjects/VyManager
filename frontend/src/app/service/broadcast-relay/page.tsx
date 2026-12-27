"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { BroadcastRelayContent } from "@/components/service/broadcast-relay/BroadcastRelayContent";

export default function BroadcastRelayPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.BROADCAST_RELAY} page={navTitle("Broadcast Relay")}>
      <BroadcastRelayContent />
    </ReadGate>
  );
}
