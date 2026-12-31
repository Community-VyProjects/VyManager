"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { ServiceMonitoringContent } from "@/components/service/monitoring/ServiceMonitoringContent";

export default function ServiceMonitoringPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SERVICE_MONITORING} page={navTitle("Monitoring")}>
      <ServiceMonitoringContent />
    </ReadGate>
  );
}
