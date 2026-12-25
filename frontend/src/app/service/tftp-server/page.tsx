"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { TFTPServerContent } from "@/components/service/tftp-server/TFTPServerContent";

export default function TFTPServerPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.TFTP_SERVER} page={navTitle("TFTP Server")}>
      <TFTPServerContent />
    </ReadGate>
  );
}
