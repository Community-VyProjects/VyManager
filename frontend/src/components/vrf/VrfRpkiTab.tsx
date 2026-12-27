"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { RpkiContent } from "@/components/rpki/RpkiContent";
import { VrfRawConfig } from "./VrfRawConfig";

interface VrfRpkiTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols rpki` is the global RPKI tree, so this tab is
 * the RPKI screen with its saves sent below the VRF.
 */
export function VrfRpkiTab({ vrf, capabilities, canWrite, onRefresh }: VrfRpkiTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.rpki(vrf.name), [vrf.name]);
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
          text: { deleteDescription: t("rpki.deleteDescription", { vrf: vrf.name }) },
          reload: onRefresh,
        }}
      />

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("rpki.rawTitle", { vrf: vrf.name })} config={rpki.raw_config} />
      </div>
    </div>
  );
}
