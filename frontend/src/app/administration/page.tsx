"use client";

export const dynamic = "force-dynamic";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { FeatureGroup } from "@/lib/api/user-management";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Pencil, RefreshCw, Server, Users, KeyRound, Key, Download } from "lucide-react";
import {
  administrationPathAfterEditorClose,
  administrationTabFromSearch,
  instanceEditorTabFromSearch,
  instanceEditorToOpen,
  INSTANCE_EDITOR_QUERY,
  type AdministrationTab,
  type InstanceEditorTab,
} from "@/lib/query-tabs";
import { hideSiteInventory } from "@/lib/appliance";
import { answeredMessage } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { useSessionStore } from "@/store/session-store";
import { sessionService, type Instance } from "@/lib/api/session";
import { UserManagement } from "@/components/user-management/UserManagement";
import { AuthenticationSettings } from "@/components/authentication/AuthenticationSettings";
import { ApiTokensPanel } from "@/components/tokens/ApiTokensPanel";
import { BackupRestoreModal } from "@/components/session/BackupRestoreModal";
import { InstanceModal } from "@/components/sites/InstanceModal";
import { hostPortText, isSystemAdministrator } from "@/components/sites/sites-form";

/** The answer of one read of this router's instance, with the request it answers. */
interface InstanceLoad {
  reload: number;
  instance: Instance | null;
  error: string | null;
}

/** The tabs only a System Administrator is offered. */
const MANAGER_TABS: AdministrationTab[] = ["authentication", "backup"];

/** The first instance of the first site: the only instance of an appliance. */
async function readLocalInstance(): Promise<Instance | null> {
  const site = (await sessionService.listSites())[0];
  if (!site) return null;
  const instances = await sessionService.listInstances(site.id);
  return instances[0] ?? null;
}

function AdministrationScreen() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  // The users and authentication tabs are titled as their panels are.
  const tu = useTranslations("userManagement");
  const ta = useTranslations("authentication");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const { appliance, loadSession } = useSessionStore();
  const [modeReady, setModeReady] = useState(false);
  // Editing the instance, authentication, and backup, preview and restore need a System
  // Administrator: every one of their backend routes refuses anyone else. The users tab holds each
  // user's own two-factor settings (the panel gates its users and instances tabs itself), and API
  // tokens are each user's own.
  const canManage = isSystemAdministrator(session?.user);
  const asked: AdministrationTab =
    administrationTabFromSearch((key) => searchParams.get(key)) ?? "instance";
  // A tab that is not offered resolves to the instance.
  const tab: AdministrationTab = MANAGER_TABS.includes(asked) && !canManage ? "instance" : asked;

  // The instance is read once the mode is known, and again whenever `reload` is bumped.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<InstanceLoad | null>(null);
  // The editor is mounted anew per open (`key`), seeded from the instance shown then.
  const [editor, setEditor] = useState<{ key: number; tab: InstanceEditorTab }>({ key: 0, tab: "basic" });
  const [editOpen, setEditOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [honoredEdit, setHonoredEdit] = useState<string | null>(null);
  const editorTab = instanceEditorTabFromSearch((key) => searchParams.get(key));

  useEffect(() => {
    void loadSession().finally(() => setModeReady(true));
  }, [loadSession]);

  const shown = modeReady && hideSiteInventory(appliance);

  useEffect(() => {
    if (!modeReady) return;
    if (!hideSiteInventory(appliance)) {
      router.replace("/sites");
    }
  }, [modeReady, appliance, router]);

  useEffect(() => {
    if (!shown) return;
    let stale = false;
    readLocalInstance()
      .then((found) => {
        if (!stale) setLoad({ reload, instance: found, error: null });
      })
      .catch((err: unknown) => {
        if (stale) return;
        setLoad({ reload, instance: null, error: answeredMessage(err, t("page.loadFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [shown, reload, t]);

  const loading = load?.reload !== reload;
  const instance = load?.instance ?? null;
  const error = load?.error ?? null;
  const reloadInstance = () => setReload((count) => count + 1);
  // A saved instance or a restore also changes what the session shows (the sidebar's instance and site names).
  const reloadAfterChange = () => {
    reloadInstance();
    void loadSession();
  };

  const openEditor = (tab: InstanceEditorTab) => {
    if (!canManage) return;
    setEditor((previous) => ({ key: previous.key + 1, tab }));
    setEditOpen(true);
  };

  // An editor asked for in the URL opens once per query value, after the instance has loaded.
  const editorToOpen = canManage ? instanceEditorToOpen(editorTab, instance != null, honoredEdit) : null;
  if (!editorTab && honoredEdit !== null) setHonoredEdit(null);
  if (editorToOpen) {
    setHonoredEdit(editorToOpen);
    openEditor(editorToOpen);
  }

  const setTab = (value: string) => {
    router.replace(`/administration?section=${value}`);
  };

  if (!shown) {
    return null;
  }

  return (
    <AppLayout>
      <div className="p-8 space-y-6">
        <div>
          <h1 className="text-3xl font-bold">{t("page.title")}</h1>
          <p className="text-muted-foreground mt-2">
            {t("page.subtitle")}
          </p>
        </div>

        <Tabs value={tab} onValueChange={setTab} className="space-y-6">
          <TabsList className="flex flex-wrap gap-1 h-auto">
            <TabsTrigger value="instance" className="flex items-center gap-2">
              <Server className="h-4 w-4" />
              {t("page.tabs.instance")}
            </TabsTrigger>
            <TabsTrigger value="users" className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              {tu("tabs.users")}
            </TabsTrigger>
            {canManage && (
              <TabsTrigger value="authentication" className="flex items-center gap-2">
                <KeyRound className="h-4 w-4" />
                {ta("title")}
              </TabsTrigger>
            )}
            <TabsTrigger value="tokens" className="flex items-center gap-2">
              <Key className="h-4 w-4" />
              {t("tokens.title")}
            </TabsTrigger>
            {canManage && (
              <TabsTrigger value="backup" className="flex items-center gap-2">
                <Download className="h-4 w-4" />
                {t("page.tabs.backup")}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="instance">
            {error ? (
              // Kept while the retry runs, so the page does not flash back to the spinner.
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <FormErrorLine message={error} />
                </div>
                <Button variant="ghost" size="sm" onClick={reloadInstance} disabled={loading}>
                  <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {tc("retry")}
                </Button>
              </div>
            ) : loading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("page.loadingInstance")}
              </div>
            ) : !instance ? (
              <p className="text-sm text-muted-foreground">{t("page.noInstance")}</p>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>{instance.name}</CardTitle>
                  <CardDescription>
                    {t("page.instanceDescription")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {t("page.instanceSummary", {
                      address: hostPortText(instance.host, instance.port),
                      version: instance.vyos_version ?? "",
                      timeout: String(instance.timeout),
                    })}
                  </p>
                  {canManage && (
                    <Button className="gap-2" onClick={() => openEditor("basic")}>
                      <Pencil className="h-4 w-4" />
                      {t("page.editInstance")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="users">
            <UserManagement />
          </TabsContent>
          {canManage && (
            <TabsContent value="authentication">
              <AuthenticationSettings />
            </TabsContent>
          )}
          <TabsContent value="tokens">
            <ApiTokensPanel />
          </TabsContent>
          {canManage && (
            <TabsContent value="backup">
              <Card>
                <CardHeader>
                  <CardTitle>{t("page.backupTitle")}</CardTitle>
                  <CardDescription>
                    {t("page.backupDescription")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button className="gap-2" onClick={() => setBackupOpen(true)}>
                    <Download className="h-4 w-4" />
                    {t("page.backupTitle")}
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          )}
        </Tabs>

        {canManage && (
          <InstanceModal
            key={`instance-${editor.key}`}
            open={editOpen}
            initialTab={editor.tab}
            onOpenChange={(open) => {
              setEditOpen(open);
              if (open || !searchParams.get(INSTANCE_EDITOR_QUERY)) return;
              router.replace(administrationPathAfterEditorClose(searchParams.toString()));
            }}
            onSuccess={reloadAfterChange}
            existing={instance}
          />
        )}
        {canManage && (
          <BackupRestoreModal
            open={backupOpen}
            onOpenChange={setBackupOpen}
            onRestored={reloadAfterChange}
          />
        )}
      </div>
    </AppLayout>
  );
}

function AdministrationPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.USER_MANAGEMENT} page={navTitle("Administration")}>
      <AdministrationScreen />
    </ReadGate>
  );
}

export default function AdministrationPage() {
  return (
    <Suspense>
      <AdministrationPageInner />
    </Suspense>
  );
}
