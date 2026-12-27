"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfRawConfig } from "./VrfRawConfig";
import { IsisContent } from "@/components/isis/IsisContent";

interface VrfIsisTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while a save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols isis` is the global IS-IS tree, so this tab is
 * the IS-IS screen with its saves sent below the VRF.
 */
export function VrfIsisTab({ vrf, capabilities, canWrite, run, onRefresh }: VrfIsisTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.isis(vrf.name, run), [vrf.name, run]);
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

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("isis.rawTitle", { vrf: vrf.name })} config={isis.raw_config} />
      </div>
    </div>
  );
}
