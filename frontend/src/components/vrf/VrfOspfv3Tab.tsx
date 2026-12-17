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
import { Ospfv3Content } from "@/components/ospfv3/Ospfv3Content";

interface VrfOspfv3TabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols ospfv3` is the global OSPFv3 tree, so this tab is
 * the OSPFv3 screen with its saves sent below the VRF.
 */
export function VrfOspfv3Tab({ vrf, capabilities, canWrite, onRefresh }: VrfOspfv3TabProps) {
  const t = useTranslations("vrfProtocols");
  const [rawConfigOpen, setRawConfigOpen] = useState(false);
  const service = useMemo(() => vrfService.ospfv3(vrf.name), [vrf.name]);
  const ospfv3 = vrf.ospfv3;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <Ospfv3Content
        key={vrf.name}
        scope={{
          service,
          config: ospfv3.config,
          capabilities: capabilities.ospfv3,
          canWrite,
          interfaces: vrf.interfaces,
          text: {
            overviewDescription: t("ospfv3.overviewDescription", { vrf: vrf.name }),
            deleteDescription: t("ospfv3.deleteDescription", { vrf: vrf.name }),
          },
          reload: onRefresh,
        }}
      />

      {ospfv3.raw_config && (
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
            <DialogTitle>{t("ospfv3.rawTitle", { vrf: vrf.name })}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <pre className="text-xs font-mono bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(ospfv3.raw_config, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
