"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { Trash2 } from "lucide-react";
import { answeredRun } from "@/lib/api-error";
import { vrfService, type VrfDhcpService } from "@/lib/api/vrf";

interface VrfDeleteServiceProps {
  vrfName: string;
  service: VrfDhcpService;
  onDeleted: () => void;
}

/** The delete button of a VRF's whole DHCP or DHCPv6 server and its confirm. */
export function VrfDeleteService({ vrfName, service, onDeleted }: VrfDeleteServiceProps) {
  const t = useTranslations("vrfProtocols");
  const tc = useTranslations("common");
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="text-destructive hover:text-destructive"
        onClick={() => setConfirmOpen(true)}
      >
        <Trash2 className="h-3.5 w-3.5 mr-1.5" />
        {t(`${service}.delete`)}
      </Button>
      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={{
          title: t(`${service}.delete`),
          description: t(`${service}.deleteDescription`, { vrf: vrfName }),
          confirmLabel: tc("delete"),
          failedMessage: t("entityList.deleteFailed"),
          destructive: true,
          run: answeredRun(() => vrfService.deleteDhcpService(vrfName, service), t("entityList.deleteFailed")),
          onSuccess: onDeleted,
        }}
      />
    </>
  );
}
