"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Code } from "lucide-react";

interface VrfRawConfigProps {
  title: string;
  /** The device's own tree; null when the node is not configured. */
  config: Record<string, unknown> | null;
}

/** The "View Raw Config" button of a VRF tab and its read-only dialog. */
export function VrfRawConfig({ title, config }: VrfRawConfigProps) {
  const t = useTranslations("vrfProtocols");
  const [rawConfigOpen, setRawConfigOpen] = useState(false);
  if (!config) return null;

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setRawConfigOpen(true)}>
        <Code className="h-3.5 w-3.5 mr-1.5" />
        {t("tabs.viewRawConfig")}
      </Button>
      <Dialog open={rawConfigOpen} onOpenChange={setRawConfigOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <pre className="text-xs font-mono bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(config, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
