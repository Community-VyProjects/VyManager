"use client";

import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { readAccess } from "@/hooks/permissions-state";
import { usePermissions } from "@/hooks/usePermissions";
import type { FeatureGroup } from "@/lib/api/user-management";

/** The permission checks a gated page may ask for the grants its controls depend on. */
export type GrantedPermissions = Pick<ReturnType<typeof usePermissions>, "canRead" | "canWrite">;

interface ReadGateProps {
  /** The feature whose read permission opens the page. */
  feature: FeatureGroup;
  /** What a user without that permission is told, under the shared title. */
  deniedText: string;
  /** The page itself. It mounts only with read access, so it holds nothing another router answered. */
  children: (granted: GrantedPermissions) => ReactNode;
}

/**
 * A page behind one read permission. Its screen mounts only while the user may read the feature
 * on the active router: until the permission read answers there is a spinner, a failed read shows
 * its own message, and only an answered read without the permission is a refusal.
 */
export function ReadGate({ feature, deniedText, children }: ReadGateProps) {
  const tc = useTranslations("common");
  const { canRead, canWrite, isLoading, error } = usePermissions();
  const access = readAccess(isLoading, canRead(feature), error);
  // The screen's own AppLayout nests into this one, so the layout stays mounted when the screen takes over.
  return (
    <AppLayout>
      {access === "granted" ? (
        children({ canRead, canWrite })
      ) : (
        <div className="flex items-center justify-center h-[calc(100vh-200px)]">
          {access === "loading" && <LoadingSpinner message={tc("loading")} size="lg" />}
          {access === "failed" && <FormErrorLine message={error} />}
          {access === "denied" && (
            <div className="text-center space-y-4">
              <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
              <p className="text-lg font-medium">{tc("accessDenied")}</p>
              <p className="text-sm text-muted-foreground">{deniedText}</p>
            </div>
          )}
        </div>
      )}
    </AppLayout>
  );
}
