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
import { BgpContent } from "@/components/bgp/BgpContent";

interface VrfBgpTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols bgp` is the global BGP tree, so this tab is
 * the BGP screen with its saves sent below the VRF.
 */
export function VrfBgpTab({ vrf, capabilities, canWrite, onRefresh }: VrfBgpTabProps) {
  const t = useTranslations("vrfProtocols");
  const [rawConfigOpen, setRawConfigOpen] = useState(false);
  const service = useMemo(() => vrfService.bgp(vrf.name), [vrf.name]);
  const bgp = vrf.bgp;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <BgpContent
        key={vrf.name}
        scope={{
          vrfName: vrf.name,
          service,
          config: bgp.config,
          capabilities: capabilities.bgp,
          canWrite,
          text: {
            overviewDescription: t("bgp.overviewDescription", { vrf: vrf.name }),
            afDescription: t("bgp.afDescription", { vrf: vrf.name }),
            deleteDescription: t("bgp.deleteDescription", { vrf: vrf.name }),
          },
          reload: onRefresh,
        }}
      />

      {bgp.raw_config && (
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
            <DialogTitle>{t("bgp.rawTitle", { vrf: vrf.name })}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <pre className="text-xs font-mono bg-muted p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(bgp.raw_config, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
