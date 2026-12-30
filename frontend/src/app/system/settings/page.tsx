"use client";

export const dynamic = 'force-dynamic';

import { useCallback, useEffect, useRef, useState } from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";
import { ReadGate, type Granted } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Server, Users, FileText, Shield, Map, Settings2, Network, Clock, Activity, History } from "lucide-react";
import {
  systemSettingsService,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { caughtMessage } from "@/lib/api-error";
import { FeatureGroup } from "@/lib/api/user-management";
import { Loads } from "@/lib/overlapping-reads";
import { GeneralSettingsCard } from "@/components/system/settings/GeneralSettingsCard";
import { UserManagementPanel } from "@/components/system/settings/UserManagementPanel";
import { SyslogPanel } from "@/components/system/settings/SyslogPanel";
import { ConntrackPanel } from "@/components/system/settings/ConntrackPanel";
import { HostMappingPanel } from "@/components/system/settings/HostMappingPanel";
import { AdvancedPanel } from "@/components/system/settings/AdvancedPanel";
import { LoginAuthPanel } from "@/components/system/settings/LoginAuthPanel";
import { IpSettingsPanel } from "@/components/system/settings/IpSettingsPanel";
import { TaskSchedulerPanel } from "@/components/system/settings/TaskSchedulerPanel";
import { FlowAccountingPanel } from "@/components/system/settings/FlowAccountingPanel";
import { CommitHistoryPanel } from "@/components/config/CommitHistoryPanel";
import { historyShown, settingsTab } from "@/components/config/commit-history";

function SystemSettingsScreen({ hasWrite, canRead }: Pick<Granted, "hasWrite" | "canRead">) {
  const t = useTranslations("systemGeneral");
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isReadOnly = !hasWrite;
  const showsHistory = historyShown(canRead);
  // The URL picks the tab and a click picks another; each change of the URL picks again.
  const urlTab = searchParams.get("tab") ?? "general";
  const [shownUrlTab, setShownUrlTab] = useState(urlTab);
  const [selectedTab, setSelectedTab] = useState(urlTab);
  if (urlTab !== shownUrlTab) {
    setShownUrlTab(urlTab);
    setSelectedTab(urlTab);
  }

  // `loading` is only the first load: a refresh after a save keeps the tabs (and their open drafts)
  // mounted. A save waits for the returned reload before its controls are enabled again. Only the
  // newest reload's answer is shown, and every caller waits until that one landed, so an older
  // answer arriving last never replaces newer config.
  const [loads] = useState(() => new Loads());
  const newestLoad = useRef<Promise<void>>(Promise.resolve());
  const load = useCallback(async () => {
    const overtaken = loads.begin();
    const own = Promise.all([systemSettingsService.getConfig(true), systemSettingsService.getCapabilities()])
      .then(
        ([cfg, caps]) => {
          if (overtaken()) return;
          setConfig(cfg);
          setCapabilities(caps);
          setError(null);
        },
        (err: unknown) => {
          if (!overtaken()) setError(caughtMessage(err, t("page.loadFailed")));
        },
      )
      .finally(() => {
        if (!overtaken()) setLoading(false);
      });
    newestLoad.current = own;
    let awaited = own;
    await awaited;
    while (newestLoad.current !== awaited) {
      awaited = newestLoad.current;
      await awaited;
    }
  }, [t, loads]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (error && (!config || !capabilities)) {
    return (
      <AppLayout>
        <PageLoadFailed
          message={error}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="p-8 space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Server className="h-8 w-8" />
            {t("page.title")}
          </h1>
          <p className="text-muted-foreground mt-2">
            {t("page.subtitle")}
          </p>
          {isReadOnly && (
            <p className="text-sm text-amber-600 dark:text-amber-400 mt-1">
              {t("page.readOnly")}
            </p>
          )}
        </div>

        <FormErrorLine message={error} />

        {config && capabilities && (
          <Tabs value={settingsTab(selectedTab, showsHistory)} onValueChange={setSelectedTab} className="space-y-6">
            <TabsList className="gap-1">
              <TabsTrigger value="general" className="flex items-center gap-2">
                <Settings2 className="h-4 w-4" />
                {t("page.tabs.general")}
              </TabsTrigger>
              <TabsTrigger value="users" className="flex items-center gap-2">
                <Users className="h-4 w-4" />
                {t("page.tabs.users")}
              </TabsTrigger>
              <TabsTrigger value="syslog" className="flex items-center gap-2">
                <FileText className="h-4 w-4" />
                {t("page.tabs.syslog")}
              </TabsTrigger>
              <TabsTrigger value="conntrack" className="flex items-center gap-2">
                <Shield className="h-4 w-4" />
                {t("page.tabs.conntrack")}
              </TabsTrigger>
              <TabsTrigger value="hostmap" className="flex items-center gap-2">
                <Map className="h-4 w-4" />
                {t("page.tabs.hostmap")}
              </TabsTrigger>
              <TabsTrigger value="ipsettings" className="flex items-center gap-2">
                <Network className="h-4 w-4" />
                {t("page.tabs.ipSettings")}
              </TabsTrigger>
              <TabsTrigger value="scheduler" className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                {t("page.tabs.scheduler")}
              </TabsTrigger>
              <TabsTrigger value="flowaccounting" className="flex items-center gap-2">
                <Activity className="h-4 w-4" />
                {t("page.tabs.flowAccounting")}
              </TabsTrigger>
              <TabsTrigger value="advanced" className="flex items-center gap-2">
                <Settings2 className="h-4 w-4" />
                {t("page.tabs.advanced")}
              </TabsTrigger>
              {showsHistory && (
                <TabsTrigger value="history" className="flex items-center gap-2">
                  <History className="h-4 w-4" />
                  {t("page.tabs.history")}
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="general">
              <GeneralSettingsCard
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="users">
              <div className="space-y-6">
                <UserManagementPanel
                  config={config}
                  capabilities={capabilities}
                  isReadOnly={isReadOnly}
                  onRefresh={load}
                />
                <LoginAuthPanel
                  config={config}
                  capabilities={capabilities}
                  isReadOnly={isReadOnly}
                  onRefresh={load}
                />
              </div>
            </TabsContent>

            <TabsContent value="syslog">
              <SyslogPanel
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="conntrack">
              <ConntrackPanel
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="hostmap">
              <HostMappingPanel
                config={config}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="ipsettings">
              <IpSettingsPanel
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="scheduler">
              <TaskSchedulerPanel
                config={config}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="flowaccounting">
              <FlowAccountingPanel
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>

            <TabsContent value="advanced">
              <AdvancedPanel
                config={config}
                capabilities={capabilities}
                isReadOnly={isReadOnly}
                onRefresh={load}
              />
            </TabsContent>
            {showsHistory && (
              <TabsContent value="history">
                <CommitHistoryPanel />
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>
    </AppLayout>
  );
}

function SystemSettingsPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.SYSTEM} page={navTitle("System")}>
      {({ hasWrite, canRead }) => <SystemSettingsScreen hasWrite={hasWrite} canRead={canRead} />}
    </ReadGate>
  );
}

export default function SystemSettingsPage() {
  return (
    <Suspense>
      <SystemSettingsPageInner />
    </Suspense>
  );
}
