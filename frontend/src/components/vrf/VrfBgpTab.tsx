"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { VrfRawConfig } from "./VrfRawConfig";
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

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("bgp.rawTitle", { vrf: vrf.name })} config={bgp.raw_config} />
      </div>
    </div>
  );
}
