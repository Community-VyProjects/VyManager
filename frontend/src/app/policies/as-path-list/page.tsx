"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function AsPathListPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.BGP_AS_PATH} page={navTitle("AS Path List")}>
      <PolicyListContent kind="as-path-list" />
    </ReadGate>
  );
}
