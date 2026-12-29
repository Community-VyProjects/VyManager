"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { VrfInstance, VrfCapabilities, vrfService } from "@/lib/api/vrf";
import { FailoverContent } from "@/components/failover/FailoverContent";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfRawConfig } from "./VrfRawConfig";

interface VrfFailoverTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while a save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/**
 * `vrf name <vrf> protocols failover` is the global failover tree, so this tab is
 * the failover screen with its saves sent below the VRF.
 */
export function VrfFailoverTab({ vrf, capabilities, canWrite, run, onRefresh }: VrfFailoverTabProps) {
  const t = useTranslations("vrfProtocols");
  const service = useMemo(() => vrfService.failover(vrf.name, run), [vrf.name, run]);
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
