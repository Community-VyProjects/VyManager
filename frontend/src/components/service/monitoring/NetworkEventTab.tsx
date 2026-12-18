"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Network, Pencil, Plus, Trash2 } from "lucide-react";
import {
  NetworkEventConfig,
  ServiceMonitoringCapabilities,
  serviceMonitoringService,
} from "@/lib/api/service-monitoring";
import { NetworkEventModal } from "./NetworkEventModal";

interface NetworkEventTabProps {
  config: NetworkEventConfig | null;
  caps: ServiceMonitoringCapabilities;
  hasWrite: boolean;
  /** Opens the page's Cancel / Apply confirm. */
  onConfirm: (action: PageConfirmAction) => void;
  onSuccess: () => void;
}

const EVENT_LABELS: Record<string, "networkEvent.events.addr" | "networkEvent.events.link" | "networkEvent.events.neigh" | "networkEvent.events.route" | "networkEvent.events.rule"> = {
  addr: "networkEvent.events.addr",
  link: "networkEvent.events.link",
  neigh: "networkEvent.events.neigh",
  route: "networkEvent.events.route",
  rule: "networkEvent.events.rule",
};

export function NetworkEventTab({ config, caps, hasWrite, onConfirm, onSuccess }: NetworkEventTabProps) {
  const t = useTranslations("serviceMonitoring");
  const tc = useTranslations("common");
  const [modalOpen, setModalOpen] = useState(false);

  const openDelete = () => {
    onConfirm({
      title: t("networkEvent.removeTitle"),
      description: t("networkEvent.removeDescription"),
      confirmLabel: t("common.remove"),
      failedMessage: tc("operationFailed"),
      destructive: true,
      run: () => serviceMonitoringService.deleteNetworkEvent(),
      onSuccess,
    });
  };

  if (!config) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="rounded-full p-4 bg-muted mb-4">
          <Network className="h-8 w-8 text-muted-foreground/50" />
        </div>
        <p className="text-sm font-medium mb-1">{t("networkEvent.notConfigured")}</p>
        <p className="text-xs text-muted-foreground mb-4">
          {t("networkEvent.emptyDescription")}
        </p>
        {hasWrite && (
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            {t("networkEvent.configureButton")}
          </Button>
        )}
        {modalOpen && (
          <NetworkEventModal
            open={modalOpen}
            onOpenChange={setModalOpen}
            original={null}
            caps={caps}
            onSuccess={() => { setModalOpen(false); onSuccess(); }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
              <Network className="h-4 w-4" />
              {t("networkEvent.cardTitle")}
            </CardTitle>
            {hasWrite && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
                  <Pencil className="h-4 w-4 mr-1" />
                  {tc("edit")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={openDelete}
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  {t("common.remove")}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-4">
          <div className="flex gap-6 text-sm">
            {config.log_level && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">{t("networkEvent.logLevel")}</p>
                <Badge variant="secondary">{config.log_level}</Badge>
              </div>
            )}
            {config.queue_size && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">{t("networkEvent.queueSize")}</p>
                <p className="font-mono">{config.queue_size}</p>
              </div>
            )}
          </div>

          {config.events.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">{t("networkEvent.eventTypes")}</p>
              <div className="flex flex-wrap gap-2">
                {config.events.map((e) => (
                  <Badge key={e} variant="secondary" className="bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    {EVENT_LABELS[e] ? t(EVENT_LABELS[e]) : e}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {modalOpen && (
        <NetworkEventModal
          open={modalOpen}
          onOpenChange={setModalOpen}
          original={config}
          caps={caps}
          onSuccess={() => { setModalOpen(false); onSuccess(); }}
        />
      )}

    </div>
  );
}
