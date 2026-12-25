"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function CommunityListPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.BGP_COMMUNITY} page={navTitle("Community List")}>
      <PolicyListContent kind="community-list" />
    </ReadGate>
  );
}
