"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Code } from "lucide-react";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { IsisContent } from "@/components/isis/IsisContent";

interface VrfIsisTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols isis` is the global IS-IS tree, so this tab is
 * the IS-IS screen with its saves sent below the VRF.
 */
export function VrfIsisTab({ vrf, capabilities, canWrite, onRefresh }: VrfIsisTabProps) {
  const t = useTranslations("vrfProtocols");
  const [rawConfigOpen, setRawConfigOpen] = useState(false);
  const service = useMemo(() => vrfService.isis(vrf.name), [vrf.name]);
  const isis = vrf.isis;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <IsisContent
        key={vrf.name}
        scope={{
          service,
          config: isis.config,
          capabilities: capabilities.isis,
          canWrite,
          interfaces: vrf.interfaces,
          text: {
            overviewDescription: t("isis.overviewDescription", { vrf: vrf.name }),
            settingsTitle: t("isis.settingsTitle"),
            deleteDescription: t("isis.deleteDescription", { vrf: vrf.name }),
          },
          reload: onRefresh,
        }}
      />

      {isis.raw_config && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setRawConfigOpen(true)}>
            <Code className="h-3.5 w-3.5 mr-1.5" />
            {t("tabs.viewRawConfig")}
          </Button>
        </div>
      )}

      <Dialog open={rawConfigOpen} onOpenChange={setRawConfigOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle>{t("isis.rawTitle", { vrf: vrf.name })}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <pre className="text-xs font-mono bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(isis.raw_config, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
