"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function LargeCommunityListPage() {
  return (
    <AppLayout>
      <PolicyListContent kind="large-community-list" />
    </AppLayout>
  );
}
