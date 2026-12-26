"use client";

export const dynamic = 'force-dynamic';

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { HighAvailabilityContent } from "@/components/high-availability/HighAvailabilityContent";
import { Suspense } from "react";

export default function HighAvailabilityPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.HIGH_AVAILABILITY} page={navTitle("High Availability")}>
      <Suspense>
        <HighAvailabilityContent />
      </Suspense>
    </ReadGate>
  );
}
