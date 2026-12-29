import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

export function ContainerWarning({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/20 p-2">
      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
      <p className="text-xs text-amber-700 dark:text-amber-400">{children}</p>
    </div>
  );
}
