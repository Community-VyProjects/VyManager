"use client";

import type { ReactNode } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageDenied, PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import type { FeatureGroup } from "@/lib/api/user-management";

/** What the gate answers a page it opens with. */
export interface Granted {
  /** The user may also write the gate's feature. */
  hasWrite: boolean;
  /** For a control of the page that depends on another feature's read permission. */
  canRead: (feature: FeatureGroup) => boolean;
}

interface ReadGateProps {
  /** The feature whose read permission opens the page. */
  feature: FeatureGroup;
  /** What a user without that permission is told, under the shared title. */
  deniedText: string;
  /** The page itself. It mounts only with read access, so it holds nothing another router answered. */
  children: (granted: Granted) => ReactNode;
}

// Every part of the layout reads the permissions on its own and failed alike, so asking again is a page reload.
const reloadPage = () => window.location.reload();

/**
 * A page behind one read permission. Its screen mounts only while the user may read the feature on
 * the active router: until the permission read answers there is a spinner, a failed read shows its
 * own message with a retry, and only an answered read without the permission is a refusal.
 */
export function ReadGate({ feature, deniedText, children }: ReadGateProps) {
  const { canRead, canWrite, isLoading, error } = usePermissions();
  const access = readAccess(isLoading, canRead(feature), error);
  // The screen's own AppLayout nests into this one, so the layout stays mounted when the screen takes over.
  return (
    <AppLayout>
      {access === "granted" ? (
        children({ hasWrite: canWrite(feature), canRead })
      ) : access === "loading" ? (
        <PageLoading />
      ) : access === "failed" ? (
        <PageLoadFailed message={error} onRetry={reloadPage} />
      ) : (
        <PageDenied text={deniedText} />
      )}
    </AppLayout>
  );
}
