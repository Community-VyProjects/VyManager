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
import { OspfContent } from "@/components/ospf/OspfContent";

interface VrfOspfTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols ospf` is the global OSPF tree, so this tab is
 * the OSPF screen with its saves sent below the VRF.
 */
export function VrfOspfTab({ vrf, capabilities, canWrite, onRefresh }: VrfOspfTabProps) {
  const t = useTranslations("vrfProtocols");
  const [rawConfigOpen, setRawConfigOpen] = useState(false);
  const service = useMemo(() => vrfService.ospf(vrf.name), [vrf.name]);
  const ospf = vrf.ospf;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <OspfContent
        key={vrf.name}
        scope={{
          service,
          config: ospf.config,
          capabilities: capabilities.ospf,
          canWrite,
          interfaces: vrf.interfaces,
          text: {
            overviewDescription: t("ospf.overviewDescription", { vrf: vrf.name }),
            deleteDescription: t("ospf.deleteDescription", { vrf: vrf.name }),
          },
          reload: onRefresh,
        }}
      />

      {ospf.raw_config && (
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
            <DialogTitle>{t("ospf.rawTitle", { vrf: vrf.name })}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <pre className="text-xs font-mono bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(ospf.raw_config, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
