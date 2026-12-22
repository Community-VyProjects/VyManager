"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PolicyListContent } from "@/components/policies/PolicyListContent";

export default function AsPathListPage() {
  return (
    <AppLayout>
      <PolicyListContent kind="as-path-list" />
    </AppLayout>
  );
}
