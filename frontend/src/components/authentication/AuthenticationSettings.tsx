"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Loader2,
  RefreshCw,
  Settings,
  Trash2,
  CheckCircle2,
  XCircle,
  Plus,
  KeyRound,
  Users,
} from "lucide-react";
import {
  oauthConfigService,
  OAuthProviderConfig,
  WELL_KNOWN_PROVIDERS,
} from "@/lib/api/oauth";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { listIsCurrent, listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { ProviderIcon, useProviderDescription } from "./ProviderIcon";
import { AddProviderModal } from "./AddProviderModal";
import { ConfigureProviderModal } from "./ConfigureProviderModal";
import { RoleMappingManager } from "./RoleMappingManager";
import { providerConfirmSubjectPresent, type ProviderConfirmSubject } from "./authentication-form";
import { cn } from "@/lib/utils";

const NO_CONFIGS: OAuthProviderConfig[] = [];

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function AuthenticationSettings() {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const describe = useProviderDescription();

  // The providers are read once, and again whenever `reload` is bumped. A failed read keeps the
  // providers of the last good one, so the role mapping view of a provider is not left because a
  // reload failed.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<OAuthProviderConfig> | null>(null);

  useEffect(() => {
    let stale = false;
    oauthConfigService
      .listProviders()
      .then((configs) => {
        if (!stale) setLoad(listRead(reload, configs));
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("loadFailed"))));
      });
    return () => {
      stale = true;
    };
  }, [reload, t]);

  const configs = load?.rows ?? NO_CONFIGS;
  const error = load?.error ?? null;
  // Adding needs the providers as the backend holds them now: the Add dialog leaves out the
  // configured ones, and saving one of those again would overwrite its secret and settings.
  const listed = listIsCurrent(load);
  // While a reload runs, nothing that opens a dialog is offered: it would be seeded from the
  // providers the reload is about to replace.
  const refreshing = load?.reload !== reload;
  const reloadConfigs = () => setReload((count) => count + 1);

  // The dialogs are mounted anew per open (`key`). The provider an edit opened for stays set after
  // the dialog closes.
  const [addKey, setAddKey] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [editor, setEditor] = useState<{ key: number; config: OAuthProviderConfig | null }>({ key: 0, config: null });
  const [editorOpen, setEditorOpen] = useState(false);

  // Remove, enable and disable share one confirm.
  const [confirmSubject, setConfirmSubject] = useState<ProviderConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // The role mapping view is shown for a provider by id, read from the list each render: when a
  // reload that succeeded no longer lists that provider, the list is shown again.
  const [roleMappingId, setRoleMappingId] = useState<string | null>(null);
  const roleMappingProvider = configs.find((config) => config.providerId === roleMappingId) ?? null;

  const openAdd = () => {
    setAddKey((key) => key + 1);
    setAddOpen(true);
  };

  const openEditor = (config: OAuthProviderConfig) => {
    setEditor((previous) => ({ key: previous.key + 1, config }));
    setEditorOpen(true);
  };

  const openConfirm = (kind: ProviderConfirmSubject["kind"], provider: OAuthProviderConfig) => {
    setConfirmSubject({ kind, providerId: provider.providerId, name: provider.displayName });
    setConfirmOpen(true);
  };

  const pageConfirm = (subject: ProviderConfirmSubject): PageConfirmAction => {
    switch (subject.kind) {
      case "remove":
        return {
          title: t("confirm.removeTitle"),
          description: t.rich("confirm.remove", { name: subject.name, strong }),
          confirmLabel: tc("remove"),
          failedMessage: t("confirm.removeFailed"),
          destructive: true,
          run: answeredRun(() => oauthConfigService.deleteProvider(subject.providerId), t("confirm.removeFailed")),
          onSuccess: reloadConfigs,
        };
      case "enable":
        return {
          title: t("confirm.enableTitle"),
          description: t.rich("confirm.enable", { name: subject.name, strong }),
          confirmLabel: t("enable"),
          failedMessage: t("confirm.enableFailed"),
          run: answeredRun(() => oauthConfigService.toggleProvider(subject.providerId, true), t("confirm.enableFailed")),
          onSuccess: reloadConfigs,
        };
      case "disable":
        return {
          title: t("confirm.disableTitle"),
          description: t.rich("confirm.disable", { name: subject.name, strong }),
          confirmLabel: t("disable"),
          failedMessage: t("confirm.disableFailed"),
          destructive: true,
          run: answeredRun(() => oauthConfigService.toggleProvider(subject.providerId, false), t("confirm.disableFailed")),
          onSuccess: reloadConfigs,
        };
    }
  };

  // The panel stays mounted across its reloads: a provider that a read no longer lists, or shows
  // in the asked state already, closes the confirm.
  const subjectPresent = !!confirmSubject && providerConfirmSubjectPresent(confirmSubject, configs);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  if (roleMappingProvider) {
    return (
      <RoleMappingManager
        key={roleMappingProvider.providerId}
        provider={roleMappingProvider}
        onBack={() => setRoleMappingId(null)}
        onProviderChanged={reloadConfigs}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">{t("title")}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {t("subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="icon"
            onClick={reloadConfigs}
            disabled={refreshing}
            className="h-9 w-9"
            aria-label={tc("refresh")}
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
          </Button>
          <Button onClick={openAdd} className="gap-2" disabled={refreshing || !listed}>
            <Plus className="h-4 w-4" />
            {t("addProvider")}
          </Button>
        </div>
      </div>

      {/* Content */}
      {error ? (
        // Kept while the retry runs, so the panel does not flash back to the spinner.
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FormErrorLine message={error} />
          </div>
          <Button variant="ghost" size="sm" onClick={reloadConfigs} disabled={refreshing}>
            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {tc("retry")}
          </Button>
        </div>
      ) : load === null ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : configs.length === 0 ? (
        /* Empty state */
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-20 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-4">
            <KeyRound className="h-7 w-7 text-muted-foreground" />
          </div>
          <h3 className="text-base font-semibold text-foreground mb-1">{t("emptyTitle")}</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-xs">
            {t("emptyDescription")}
          </p>
          <Button onClick={openAdd} className="gap-2" disabled={refreshing || !listed}>
            <Plus className="h-4 w-4" />
            {t("addProvider")}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {configs.map((provider) => {
            const meta = WELL_KNOWN_PROVIDERS.find((known) => known.providerId === provider.providerId);
            const iconKey = meta?.iconKey ?? "custom";

            return (
              <div
                key={provider.providerId}
                className={cn(
                  "relative rounded-xl border bg-card p-5 transition-all",
                  provider.enabled
                    ? "border-primary/40 shadow-sm shadow-primary/10"
                    : "border-border"
                )}
              >
                {/* Status badge */}
                <div className="absolute top-4 right-4">
                  {provider.enabled ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/15 px-2.5 py-0.5 text-xs font-medium text-green-600 dark:text-green-400">
                      <CheckCircle2 className="h-3 w-3" />
                      {tc("enabled")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      <XCircle className="h-3 w-3" />
                      {tc("disabled")}
                    </span>
                  )}
                </div>

                {/* Icon + name */}
                <div className="flex items-center gap-3 mb-4 pr-24">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <ProviderIcon iconKey={iconKey} className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground text-sm wrap-anywhere">{provider.displayName}</p>
                    {meta && (
                      <p className="text-xs text-muted-foreground leading-tight mt-0.5">
                        {describe(meta)}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 gap-1.5 text-xs"
                    onClick={() => openEditor(provider)}
                    disabled={refreshing}
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {tc("edit")}
                  </Button>

                  <Button
                    size="sm"
                    variant={provider.enabled ? "secondary" : "outline"}
                    className="flex-1 text-xs"
                    onClick={() => openConfirm(provider.enabled ? "disable" : "enable", provider)}
                    disabled={refreshing}
                  >
                    {provider.enabled ? t("disable") : t("enable")}
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2 text-muted-foreground hover:text-foreground"
                    aria-label={t("roleMappingFor", { name: provider.displayName })}
                    onClick={() => setRoleMappingId(provider.providerId)}
                    disabled={refreshing}
                  >
                    <Users className="h-3.5 w-3.5" />
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2 text-muted-foreground hover:text-destructive"
                    aria-label={tc("removeValue", { value: provider.displayName })}
                    onClick={() => openConfirm("remove", provider)}
                    disabled={refreshing}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AddProviderModal
        key={`add-${addKey}`}
        open={addOpen}
        onOpenChange={setAddOpen}
        existingProviderIds={configs.map((c) => c.providerId)}
        onSaved={reloadConfigs}
      />

      {editor.config && (
        <ConfigureProviderModal
          key={`edit-${editor.key}`}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          config={editor.config}
          onSaved={reloadConfigs}
        />
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </div>
  );
}
