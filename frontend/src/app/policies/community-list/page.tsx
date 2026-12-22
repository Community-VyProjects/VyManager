"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function CommunityListPage() {
  return (
    <AppLayout>
      <PolicyListContent kind="community-list" />
    </AppLayout>
  );
}
