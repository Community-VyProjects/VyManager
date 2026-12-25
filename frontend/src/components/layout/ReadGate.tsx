"use client";

import type { ReactNode } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageDenied, PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import type { FeatureGroup } from "@/lib/api/user-management";

/** The permission checks a gated page may ask for the grants its controls depend on. */
export type GrantedPermissions = Pick<ReturnType<typeof usePermissions>, "canRead" | "canWrite">;

interface ReadGateProps {
  /** The feature whose read permission opens the page. A page of several features opens when any one is readable. */
  feature: FeatureGroup | readonly FeatureGroup[];
  /** What a user without that permission is told, under the shared title. */
  deniedText: string;
  /** The page itself. It mounts only with read access, so it holds nothing another router answered. */
  children: (granted: GrantedPermissions) => ReactNode;
}

/**
 * A page behind a read permission. Its screen mounts only while the user may read the feature on
 * the active router: until the permission read answers there is a spinner, a failed read shows its
 * own message with a retry, and only an answered read without the permission is a refusal.
 */
export function ReadGate({ feature, deniedText, children }: ReadGateProps) {
  const { canRead, canWrite, isLoading, error, retry } = usePermissions();
  const hasRead = ([] as FeatureGroup[]).concat(feature).some((one) => canRead(one));
  const access = readAccess(isLoading, hasRead, error);
  // The screen's own AppLayout nests into this one, so the layout stays mounted when the screen takes over.
  return (
    <AppLayout>
      {access === "granted" ? (
        children({ canRead, canWrite })
      ) : access === "loading" ? (
        <PageLoading />
      ) : access === "failed" ? (
        <PageLoadFailed message={error} onRetry={retry} />
      ) : (
        <PageDenied text={deniedText} />
      )}
    </AppLayout>
  );
}
