"use client";

import type { ReactNode } from "react";
import { Loader2, Lock } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { ReadAccess } from "@/hooks/permissions-state";

interface ReadGateProps {
  access: ReadAccess;
  /** The failed permission read's message, shown when `access` is "failed". */
  error: string | null;
  loadingLabel: string;
  deniedTitle: string;
  deniedText: string;
  /** The page itself. It mounts only with read access, so it holds nothing from another router. */
  children: ReactNode;
}

/** A page behind one read permission: its screen mounts only while the user may read it. */
export function ReadGate({ access, error, loadingLabel, deniedTitle, deniedText, children }: ReadGateProps) {
  if (access === "granted") return children;
  return (
    <AppLayout>
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        {access === "loading" && (
          <div className="text-center space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
            <p className="text-muted-foreground">{loadingLabel}</p>
          </div>
        )}
        {access === "failed" && <FormErrorLine message={error} />}
        {access === "denied" && (
          <div className="text-center space-y-4">
            <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
            <p className="text-lg font-medium">{deniedTitle}</p>
            <p className="text-sm text-muted-foreground">{deniedText}</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
