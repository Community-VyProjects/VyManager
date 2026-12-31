"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfRawConfig } from "./VrfRawConfig";
import { Ospfv3Content } from "@/components/ospfv3/Ospfv3Content";

interface VrfOspfv3TabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while a save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols ospfv3` is the global OSPFv3 tree, so this tab is
 * the OSPFv3 screen with its saves sent below the VRF.
 */
export function VrfOspfv3Tab({ vrf, capabilities, canWrite, run, onRefresh }: VrfOspfv3TabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.ospfv3(vrf.name, run), [vrf.name, run]);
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

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("ospfv3.rawTitle", { vrf: vrf.name })} config={ospfv3.raw_config} />
      </div>
    </div>
  );
}
