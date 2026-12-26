"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { QoSContent } from "@/components/qos/QoSContent";

export default function QoSPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.QOS} page={navTitle("QoS")}>
      <QoSContent />
    </ReadGate>
  );
}
