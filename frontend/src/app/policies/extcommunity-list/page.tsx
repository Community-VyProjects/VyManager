"use client";

import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function ExtCommunityListPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.BGP_EXTENDED_COMMUNITY} page={navTitle("ExtCommunity List")}>
      <PolicyListContent kind="extcommunity-list" />
    </ReadGate>
  );
}
