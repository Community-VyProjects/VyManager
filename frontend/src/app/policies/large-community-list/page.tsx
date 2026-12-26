"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function LargeCommunityListPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.BGP_LARGE_COMMUNITY} page={navTitle("Large Community List")}>
      <PolicyListContent kind="large-community-list" />
    </ReadGate>
  );
}
