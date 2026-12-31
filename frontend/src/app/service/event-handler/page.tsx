"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { EventHandlerContent } from "@/components/service/event-handler/EventHandlerContent";

export default function EventHandlerPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.EVENT_HANDLER} page={navTitle("Event Handler")}>
      <EventHandlerContent />
    </ReadGate>
  );
}
