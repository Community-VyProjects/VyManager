"use client";

import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoading } from "@/components/layout/PageStates";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { VrfContent } from "@/components/vrf/VrfContent";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Network,
  ChevronRight,
  Plus,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { FeatureGroup } from "@/lib/api/user-management";
import { vrfService, VrfConfig, VrfCapabilities } from "@/lib/api/vrf";
import { CreateVrfModal } from "@/components/vrf/CreateVrfModal";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { useScreenBusy } from "@/components/ui/section-editor";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

function VRFScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");

  const [config, setConfig] = useState<VrfConfig | null>(null);
  const [capabilities, setCapabilities] = useState<VrfCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  // One busy state for the screen: nothing else starts while a tab commits or the page re-reads the device.
  const screen = useScreenBusy(loading);
  const [error, setError] = useState<string | null>(null);
  const [selectedVrf, setSelectedVrf] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  // Remounts the create dialog on every open, so its form starts empty.
  const [createModalKey, setCreateModalKey] = useState(0);
  // Page confirm: whether it was opened to bind stays set after close so the text does not flip.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmBind, setConfirmBind] = useState<boolean | null>(null);

  const loadData = useCallback(async (refresh = false) => {
    try {
      setLoading(true);
      setError(null);
      const [configData, capData] = await Promise.all([
        vrfService.getConfig(refresh),
        vrfService.getCapabilities(),
      ]);
      setConfig(configData);
      setCapabilities(capData);
      // Keep the selection as it is when the read lands; the first VRF when it names none.
      setSelectedVrf((current) =>
        configData.instances.some((v) => v.name === current) ? current : (configData.instances[0]?.name ?? null),
      );
    } catch (err) {
      setError(answeredMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openBindConfirm = () => {
    if (!hasWrite || !config) return;
    setConfirmBind(!config.bind_to_all);
    setConfirmOpen(true);
  };
  // A reload that already shows the asked state closes the confirm.
  if (confirmOpen && config?.bind_to_all === confirmBind) setConfirmOpen(false);
  /** The confirm for the bind-to-all toggle; a refused commit keeps it open with the device error. */
  const bindConfirm = (bind: boolean): PageConfirmAction => ({
    title: t(bind ? "bind.enableTitle" : "bind.disableTitle"),
    description: t(bind ? "bind.enableDescription" : "bind.disableDescription"),
    confirmLabel: tc("apply"),
    failedMessage: tc("operationFailed"),
    run: answeredRun(() => vrfService.setBindToAll(bind), tc("operationFailed")),
    onSuccess: () => void loadData(true),
  });

  const openCreate = () => {
    if (!hasWrite || !capabilities) return;
    setCreateModalKey((k) => k + 1);
    setCreateModalOpen(true);
  };

  const handleVrfDeleted = async () => {
    setSelectedVrf(null);
    await loadData(true);
  };

  if (loading && !config) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (error && !config) {
    return (
      <AppLayout>
        <div className="flex h-full items-center justify-center">
          <div className="text-center max-w-md">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">{t("page.errorLoading")}</h2>
            <p className="text-muted-foreground mb-4">{error}</p>
            <Button onClick={() => loadData(true)}>{tc("retry")}</Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  const selectedInstance = config?.instances.find((v) => v.name === selectedVrf) ?? null;

  return (
    <AppLayout>
      <SplitPage>
        {/* Left Sidebar - VRF Instance Selector */}
        <SplitPageSide className="w-80 bg-card">
          <div className="p-6 pb-4">
            <div className="flex items-center gap-3 mb-2">
              <Network className="h-6 w-6 text-primary" />
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("page.instancesTitle")}</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t("page.subtitle")}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* VRF Instance List */}
          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {config && config.instances.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                  <Network className="h-8 w-8 text-muted-foreground mb-3" />
                  <p className="text-sm text-muted-foreground mb-1">{t("page.noInstances")}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("page.createToStart")}
                  </p>
                </div>
              ) : (
                config?.instances.map((vrf) => {
                  const active = selectedVrf === vrf.name;
                  const protocolCount = vrf.protocols.length + vrf.services.length;
                  return (
                    <button
                      key={vrf.name}
                      onClick={() => setSelectedVrf(vrf.name)}
                      // Leaving a VRF mid-commit would lose a refused commit's error.
                      disabled={screen.busy && !loading}
                      className={cn(
                        "w-full text-left rounded-lg px-3 py-3 transition-all disabled:pointer-events-none disabled:opacity-50",
                        active
                          ? "bg-accent text-accent-foreground shadow-sm"
                          : "hover:bg-accent/50"
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={cn(
                            "mt-0.5 rounded-md p-1.5",
                            active ? "bg-primary/10" : "bg-muted"
                          )}
                        >
                          <Network
                            className={cn(
                              "h-4 w-4",
                              active ? "text-primary" : "text-muted-foreground"
                            )}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-medium text-sm truncate">
                              {vrf.name}
                            </span>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              {vrf.disabled && (
                                <Badge variant="outline" className="text-[10px] px-1 py-0">
                                  {t("page.off")}
                                </Badge>
                              )}
                              {active && (
                                <ChevronRight className="h-4 w-4 text-primary" />
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            {vrf.table && <span>{t("page.table", { table: String(vrf.table) })}</span>}
                            {vrf.table && protocolCount > 0 && <span>&middot;</span>}
                            {protocolCount > 0 && (
                              <span>
                                {t("page.protocolCount", { count: protocolCount })}
                              </span>
                            )}
                          </div>
                          {vrf.description && (
                            <p className="text-xs text-muted-foreground mt-1 truncate">
                              {vrf.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </ScrollArea>

          <Separator />

          {/* Global Settings + Actions */}
          <div className="p-3 space-y-2">
            {/* Bind to All toggle */}
            <button
              onClick={openBindConfirm}
              disabled={!hasWrite || screen.busy}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-accent/50 transition-all disabled:pointer-events-none disabled:opacity-50"
            >
              {config?.bind_to_all ? (
                <ToggleRight className="h-4 w-4 text-primary" />
              ) : (
                <ToggleLeft className="h-4 w-4 text-muted-foreground" />
              )}
              <span className="text-muted-foreground">{t("page.bindToAll")}</span>
              {config?.bind_to_all && (
                <Badge variant="secondary" className="ml-auto text-[10px]">
                  {t("on")}
                </Badge>
              )}
            </button>

            {/* Create VRF button */}
            {hasWrite && (
              <Button
                onClick={openCreate}
                disabled={screen.busy || !capabilities}
                className="w-full"
                size="sm"
              >
                <Plus className="h-4 w-4 mr-2" />
                {t("createVrf")}
              </Button>
            )}
          </div>
        </SplitPageSide>

        {/* Main Content Area */}
        <SplitPageContent className="overflow-hidden flex flex-col">
          {/* A re-read that failed after a save: the tabs below still show the earlier read. */}
          {error && (
            <div className="m-6 mb-0">
              <FormErrorLine message={error} />
            </div>
          )}
          <div className="flex-1 min-h-0">
          {selectedInstance && capabilities ? (
            <VrfContent
              vrf={selectedInstance}
              instances={config?.instances ?? []}
              capabilities={capabilities}
              canWrite={hasWrite}
              screen={screen}
              reloading={loading}
              onRefresh={() => loadData(true)}
              onVrfDeleted={handleVrfDeleted}
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <div className="text-center max-w-md">
                <Network className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h2 className="text-xl font-semibold mb-2">
                  {config?.instances.length === 0
                    ? t("page.noInstancesTitle")
                    : t("page.selectVrf")}
                </h2>
                <p className="text-muted-foreground">
                  {config?.instances.length === 0
                    ? t("page.noInstancesHint")
                    : t("page.selectVrfHint")}
                </p>
              </div>
            </div>
          )}
          </div>
        </SplitPageContent>
      </SplitPage>

      {/* Create VRF Modal */}
      {hasWrite && capabilities && (
        <CreateVrfModal
          key={createModalKey}
          open={createModalOpen}
          onOpenChange={setCreateModalOpen}
          onCreated={() => void loadData(true)}
          instances={config?.instances ?? []}
          capabilities={capabilities}
        />
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmBind === null ? null : bindConfirm(confirmBind)}
      />
    </AppLayout>
  );
}

export default function VRFPage() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.VRF} page={navTitle("VRF")}>
      {({ hasWrite }) => <VRFScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}
