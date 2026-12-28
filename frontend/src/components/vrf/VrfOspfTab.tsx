"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfRawConfig } from "./VrfRawConfig";
import { OspfContent } from "@/components/ospf/OspfContent";

interface VrfOspfTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while a save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols ospf` is the global OSPF tree, so this tab is
 * the OSPF screen with its saves sent below the VRF.
 */
export function VrfOspfTab({ vrf, capabilities, canWrite, run, onRefresh }: VrfOspfTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.ospf(vrf.name, run), [vrf.name, run]);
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

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("ospf.rawTitle", { vrf: vrf.name })} config={ospf.raw_config} />
      </div>
    </div>
  );
}
