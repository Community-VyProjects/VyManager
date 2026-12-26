"use client";

import type { ReactNode } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageDenied, PageLoadFailed, PageLoading, PageNoSession } from "@/components/layout/PageStates";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import type { FeatureGroup } from "@/lib/api/user-management";

/** What the gate answers a page it opens with. */
export interface Granted {
  /** The user may also write the gate's feature (one of them, for a page of several). */
  hasWrite: boolean;
  /** For a part of the page that depends on one feature's read permission. */
  canRead: (feature: FeatureGroup) => boolean;
  /** For a control of the page that depends on one feature's write permission. */
  canWrite: (feature: FeatureGroup) => boolean;
}

interface ReadGateProps {
  /** The feature whose read permission opens the page; of several, any one opens it. */
  feature: FeatureGroup | readonly FeatureGroup[];
  /** The page's name, translated: a user without the permission is told this is what they may not view. */
  page: string;
  /** The page itself. It mounts only with read access, so it holds nothing another router answered. */
  children: ReactNode | ((granted: Granted) => ReactNode);
}

// Every part of the layout reads the permissions on its own and failed alike, so asking again is a page reload.
const reloadPage = () => window.location.reload();

/**
 * A page behind a read permission. Its screen mounts only while the user may read the feature on
 * the active router: until the permission read answers there is a spinner, a failed read shows its
 * own message with a retry, an answer that found no router session says so with the same retry,
 * and only an answered read for a router without the permission is a refusal.
 */
export function ReadGate({ feature, page, children }: ReadGateProps) {
  const { canRead, canWrite, isLoading, error, hasActiveSession } = usePermissions();
  const features = typeof feature === "string" ? [feature] : feature;
  const access = readAccess(isLoading, features.some(canRead), error, hasActiveSession);
  // The screen's own AppLayout nests into this one, so the layout stays mounted when the screen takes over.
  return (
    <AppLayout>
      {access === "granted" ? (
        typeof children === "function" ? children({ hasWrite: features.some(canWrite), canRead, canWrite }) : children
      ) : access === "loading" ? (
        <PageLoading />
      ) : access === "failed" ? (
        <PageLoadFailed message={error} onRetry={reloadPage} />
      ) : access === "noSession" ? (
        <PageNoSession onRetry={reloadPage} />
      ) : (
        <PageDenied page={page} />
      )}
    </AppLayout>
  );
}
