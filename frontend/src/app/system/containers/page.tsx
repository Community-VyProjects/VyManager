"use client";

export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { ContainerContent } from "@/components/container/ContainerContent";

function ContainersPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.CONTAINER} page={navTitle("Containers")}>
      <ContainerContent />
    </ReadGate>
  );
}

export default function ContainersPage() {
  return (
    <Suspense>
      <ContainersPageInner />
    </Suspense>
  );
}
