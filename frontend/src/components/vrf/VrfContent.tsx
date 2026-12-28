"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Network,
  Route,
  RefreshCw,
  Trash2,
  Settings,
  Globe,
  Layers,
  Server,
} from "lucide-react";
import {
  VrfInstance,
  VrfCapabilities,
  vrfOptionalTabs,
  vrfService,
} from "@/lib/api/vrf";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { answeredRun } from "@/lib/api-error";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { VrfSettingsTab } from "./VrfSettingsTab";
import { VrfStaticRoutesTab } from "./VrfStaticRoutesTab";
import { VrfOspfTab } from "./VrfOspfTab";
import { VrfOspfv3Tab } from "./VrfOspfv3Tab";
import { VrfIsisTab } from "./VrfIsisTab";
import { VrfBgpTab } from "./VrfBgpTab";
import { VrfRpkiTab } from "./VrfRpkiTab";
import { VrfFailoverTab } from "./VrfFailoverTab";
import { VrfDhcpTab } from "./VrfDhcpTab";
import { VrfDhcpv6Tab } from "./VrfDhcpv6Tab";

interface VrfContentProps {
  vrf: VrfInstance;
  /** Every configured instance. */
  instances: VrfInstance[];
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The page's busy state: true while it re-reads the device or a tab commits. */
  screen: ScreenBusy;
  /** The page is re-reading the device. */
  reloading: boolean;
  onRefresh: () => Promise<void>;
  onVrfDeleted: () => void;
}

export function VrfContent({
  vrf,
  instances,
  capabilities,
  canWrite,
  screen,
  reloading,
  onRefresh,
  onVrfDeleted,
}: VrfContentProps) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  const [activeTab, setActiveTab] = useState("settings");
  // The name the confirm was opened for: it names the delete, also while the dialog animates out.
  const [confirmName, setConfirmName] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openDelete = () => {
    if (!canWrite) return;
    setConfirmName(vrf.name);
    setConfirmOpen(true);
  };
  // A reload that shows another VRF must not leave the confirm open over it.
  if (confirmOpen && confirmName !== vrf.name) setConfirmOpen(false);
  const deleteConfirm = (name: string): PageConfirmAction => ({
    title: t("deleteVrf"),
    description: t.rich("delete.description", {
      name,
      strong: (chunks) => <strong>{chunks}</strong>,
    }),
    confirmLabel: tc("delete"),
    failedMessage: t("delete.deleteFailed"),
    destructive: true,
    run: answeredRun(() => vrfService.deleteVrf(name), t("delete.deleteFailed")),
    onSuccess: onVrfDeleted,
  });

  // Count stats for header
  const routeCount =
    (vrf.static?.routes.length ?? 0) + (vrf.static?.routes6.length ?? 0);
  const protocolCount = vrf.protocols.length;
  const serviceCount = vrf.services.length;

  const optionalTabs = vrfOptionalTabs(capabilities.features);
  // Leaving a tab mid-commit would unmount its form and lose a refused commit's error.
  const committing = screen.busy && !reloading;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="border-b border-border bg-card px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="min-w-0 flex-1 basis-72 wrap-anywhere flex items-center gap-3">
            <div className="shrink-0 p-2 rounded-lg bg-primary/10">
              <Network className="h-5 w-5 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 text-xl font-semibold">{vrf.name}</h1>
                {vrf.disabled && (
                  <Badge variant="outline" className="text-xs">
                    {tc("disabled")}
                  </Badge>
                )}
              </div>
              {vrf.description && (
                <p className="text-sm text-muted-foreground">{vrf.description}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void onRefresh()}
              disabled={screen.busy}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${reloading ? "animate-spin" : ""}`} />
              {tc("refresh")}
            </Button>
            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                onClick={openDelete}
                disabled={screen.busy}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {tc("delete")}
              </Button>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-3">
          <Card className="border-0 shadow-none bg-muted/50">
            <CardContent className="p-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold">{vrf.table ?? "—"}</p>
                  <p className="text-[11px] text-muted-foreground">{t("tableId")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-0 shadow-none bg-muted/50">
            <CardContent className="p-3">
              <div className="flex items-center gap-2">
                <Route className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold">{routeCount}</p>
                  <p className="text-[11px] text-muted-foreground">{t("staticRoutesTitle")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-0 shadow-none bg-muted/50">
            <CardContent className="p-3">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold">{protocolCount}</p>
                  <p className="text-[11px] text-muted-foreground">{t("content.protocols")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-0 shadow-none bg-muted/50">
            <CardContent className="p-3">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold">{serviceCount}</p>
                  <p className="text-[11px] text-muted-foreground">{t("content.services")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex-1 overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={(tab) => {
            // The fieldset alone does not stop a Radix trigger, which acts on mousedown and focus.
            if (!committing) setActiveTab(tab);
          }}
          className="flex flex-col h-full"
        >
          <fieldset disabled={committing} className="border-b border-border bg-card px-6 min-w-0">
            <TabsList className="min-h-10 items-stretch justify-start bg-transparent p-0 gap-0 [&>button]:h-auto [&>button]:flex-none">
              <TabsTrigger
                value="settings"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                <Settings className="h-3.5 w-3.5 mr-1.5" />
                {t("content.settings")}
              </TabsTrigger>

              <TabsTrigger
                value="static"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                <Route className="h-3.5 w-3.5 mr-1.5" />
                {t("staticRoutesTitle")}
                {routeCount > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {routeCount}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="ospf"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                OSPF
                {vrf.ospf.configured && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {t("on")}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="ospfv3"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                OSPFv3
                {vrf.ospfv3.configured && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {t("on")}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="isis"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                IS-IS
                {vrf.isis.configured && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {t("on")}
                  </Badge>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="bgp"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
              >
                BGP
                {vrf.bgp.configured && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {t("on")}
                  </Badge>
                )}
              </TabsTrigger>

              {optionalTabs.rpki && (
                <TabsTrigger
                  value="rpki"
                  className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
                >
                  RPKI
                  {vrf.rpki.config.cache_servers.length > 0 && (
                    <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                      {vrf.rpki.config.cache_servers.length}
                    </Badge>
                  )}
                </TabsTrigger>
              )}

              {optionalTabs.failover && (
                <TabsTrigger
                  value="failover"
                  className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
                >
                  {t("content.failover")}
                  {vrf.failover.config.routes.length > 0 && (
                    <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                      {vrf.failover.config.routes.length}
                    </Badge>
                  )}
                </TabsTrigger>
              )}

              {optionalTabs.dhcp && (
                <TabsTrigger
                  value="dhcp"
                  className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
                >
                  DHCP
                  {vrf.dhcp?.configured && (
                    <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                      {t("on")}
                    </Badge>
                  )}
                </TabsTrigger>
              )}

              {optionalTabs.dhcpv6 && (
                <TabsTrigger
                  value="dhcpv6"
                  className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4"
                >
                  DHCPv6
                  {vrf.dhcpv6?.configured && (
                    <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                      {t("on")}
                    </Badge>
                  )}
                </TabsTrigger>
              )}
            </TabsList>
          </fieldset>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {/* One lock for every tab: no control starts another change while a commit or a re-read
                runs. The dialogs are portals, so an open one is not part of it. */}
            <fieldset disabled={screen.busy} className="p-6 min-w-0">
              <TabsContent value="settings" className="mt-0">
                <VrfSettingsTab
                  key={vrf.name}
                  vrf={vrf}
                  instances={instances}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  run={screen.run}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              <TabsContent value="static" className="mt-0">
                <VrfStaticRoutesTab
                  key={vrf.name}
                  vrf={vrf}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              <TabsContent value="ospf" className="mt-0">
                <VrfOspfTab
                  vrf={vrf}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  run={screen.run}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              <TabsContent value="ospfv3" className="mt-0">
                <VrfOspfv3Tab
                  vrf={vrf}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  run={screen.run}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              <TabsContent value="isis" className="mt-0">
                <VrfIsisTab
                  vrf={vrf}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  run={screen.run}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              <TabsContent value="bgp" className="mt-0">
                <VrfBgpTab
                  vrf={vrf}
                  capabilities={capabilities}
                  canWrite={canWrite}
                  run={screen.run}
                  onRefresh={onRefresh}
                />
              </TabsContent>

              {optionalTabs.rpki && (
                <TabsContent value="rpki" className="mt-0">
                  <VrfRpkiTab
                    vrf={vrf}
                    capabilities={capabilities}
                    canWrite={canWrite}
                    run={screen.run}
                    onRefresh={onRefresh}
                  />
                </TabsContent>
              )}

              {optionalTabs.failover && (
                <TabsContent value="failover" className="mt-0">
                  <VrfFailoverTab
                    vrf={vrf}
                    capabilities={capabilities}
                    canWrite={canWrite}
                    run={screen.run}
                    onRefresh={onRefresh}
                  />
                </TabsContent>
              )}

              {optionalTabs.dhcp && capabilities.dhcp && (
                <TabsContent value="dhcp" className="mt-0">
                  <VrfDhcpTab
                    key={vrf.name}
                    vrf={vrf}
                    ranges={capabilities.dhcp.ranges}
                    values={capabilities.dhcp.values}
                    canWrite={canWrite}
                    locked={screen.busy}
                    onRefresh={onRefresh}
                  />
                </TabsContent>
              )}

              {optionalTabs.dhcpv6 && capabilities.dhcpv6 && (
                <TabsContent value="dhcpv6" className="mt-0">
                  <VrfDhcpv6Tab
                    key={vrf.name}
                    vrf={vrf}
                    ranges={capabilities.dhcpv6.ranges}
                    canWrite={canWrite}
                    locked={screen.busy}
                    onRefresh={onRefresh}
                  />
                </TabsContent>
              )}
            </fieldset>
          </div>
        </Tabs>
      </div>

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmName === null ? null : deleteConfirm(confirmName)}
      />
    </div>
  );
}
