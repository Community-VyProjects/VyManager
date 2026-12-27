"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { RpkiContent } from "@/components/rpki/RpkiContent";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfRawConfig } from "./VrfRawConfig";

interface VrfRpkiTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while a save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols rpki` is the global RPKI tree, so this tab is
 * the RPKI screen with its saves sent below the VRF.
 */
export function VrfRpkiTab({ vrf, capabilities, canWrite, run, onRefresh }: VrfRpkiTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.rpki(vrf.name, run), [vrf.name, run]);
  const rpki = vrf.rpki;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <RpkiContent
        key={vrf.name}
        scope={{
          service,
          config: rpki.config,
          capabilities: capabilities.rpki,
          canWrite,
          text: {
            timersTitle: t("rpki.timersTitle", { vrf: vrf.name }),
            deleteDescription: t("rpki.deleteDescription", { vrf: vrf.name }),
          },
          reload: onRefresh,
        }}
      />

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("rpki.rawTitle", { vrf: vrf.name })} config={rpki.raw_config} />
      </div>
    </div>
  );
}
