"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { routerSetupService, type RouterSetupOffer } from "@/lib/api/router-setup";
import { ROUTER_SETUP_FEATURES, rememberSkipped, setupSkipped } from "./router-setup";
import { RouterSetupWizard } from "./RouterSetupWizard";

/**
 * The dashboard's way into the first-run setup: opened by itself once, and from its button for as
 * long as the router is offered it. Renders nothing otherwise, also for a user who may not write
 * all it sets. The dashboard around it is mounted anew for each user and router, so what it
 * holds is that pair's.
 */
export function RouterSetupPrompt({ instanceId }: { instanceId: string }) {
  const t = useTranslations("routerSetup");
  const { canWrite } = usePermissions();
  const allowed = ROUTER_SETUP_FEATURES.every(canWrite);
  const [offer, setOffer] = useState<RouterSetupOffer | null>(null);
  const [open, setOpen] = useState(false);
  // Counts the opens: each one starts the wizard afresh.
  const [opened, setOpened] = useState(0);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    if (!allowed) return;
    let stale = false;
    routerSetupService
      .getOffer()
      .then((answer) => {
        if (stale) return;
        setOffer(answer);
        if (reads === 0 && answer.offered && !setupSkipped(instanceId)) setOpen(true);
      })
      // The setup is an extra of this page: a router that does not answer is reported by the page itself.
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [allowed, instanceId, reads]);

  if (!allowed || !offer?.offered) return null;

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setOpened((count) => count + 1);
    } else {
      rememberSkipped(instanceId);
      setReads((count) => count + 1);
    }
    setOpen(next);
  };

  return (
    <>
      <Button variant="outline" onClick={() => handleOpenChange(true)}>
        <Wand2 className="h-4 w-4 mr-2" />
        {t("title")}
      </Button>
      <RouterSetupWizard key={opened} instanceId={instanceId} open={open} onOpenChange={handleOpenChange} offer={offer} />
    </>
  );
}
