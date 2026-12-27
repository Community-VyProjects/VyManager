"use client";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { ConsoleServerContent } from "@/components/service/console-server/ConsoleServerContent";

export default function ConsoleServerPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.CONSOLE_SERVER} page={navTitle("Console Server")}>
      <ConsoleServerContent />
    </ReadGate>
  );
}
