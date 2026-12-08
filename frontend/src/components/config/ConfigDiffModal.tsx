"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { FileJson } from "lucide-react";
import type { ConfigDiff } from "@/lib/api/config";
import { useTranslations } from "next-intl";
import { ConfigDiffView } from "./ConfigDiffView";

interface ConfigDiffModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: ConfigDiff | null;
}

export function ConfigDiffModal({ open, onOpenChange, diff }: ConfigDiffModalProps) {
  const t = useTranslations("configChanges");
  if (!diff) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileJson className="h-5 w-5" />
            {t("diff.title")}
          </DialogTitle>
          <DialogDescription>
            {t("diff.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 pt-2">
          <ConfigDiffView diff={diff} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
