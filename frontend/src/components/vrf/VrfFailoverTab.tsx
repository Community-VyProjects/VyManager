"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { FailoverContent } from "@/components/failover/FailoverContent";
import { VrfRawConfig } from "./VrfRawConfig";

interface VrfFailoverTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols failover` is the global failover tree, so this tab is
 * the failover screen with its saves sent below the VRF.
 */
export function VrfFailoverTab({ vrf, capabilities, canWrite, onRefresh }: VrfFailoverTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.failover(vrf.name), [vrf.name]);
  const failover = vrf.failover;

  return (
    <div className="space-y-6">
      {/* Keyed by VRF so an open form never carries over to another VRF. */}
      <FailoverContent
        key={vrf.name}
        scope={{
          service,
          config: failover.config,
          capabilities: capabilities.failover,
          canWrite,
          reload: onRefresh,
        }}
      />

      <div className="flex justify-end empty:hidden">
        <VrfRawConfig title={t("failover.rawTitle", { vrf: vrf.name })} config={failover.raw_config} />
      </div>
    </div>
  );
}
