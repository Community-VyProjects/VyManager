"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageConfirmDialog } from "@/components/ui/page-confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredMessage, answeredRun, caughtMessage } from "@/lib/api-error";
import { readPickLists } from "@/lib/pick-lists";
import { usePickListText } from "@/hooks/usePickLists";
import { suricataService, type SuricataCapabilities } from "@/lib/api/suricata";
import type { InterfaceName } from "@/lib/api/show";
import {
  blockers,
  cloneConfig,
  configsEqual,
  emptyConfig,
  type EveValues,
  type SuricataConfig,
} from "@/lib/api/suricata-save-ops";
import { Loads } from "@/lib/overlapping-reads";
import { SuricataEditor } from "./SuricataEditor";
import { useIssueText } from "./SuricataFields";
import { SuricataSetup } from "./SuricataSetup";
import { PageLoadFailed, PageLoading } from "@/components/layout/PageStates";

export function SuricataContent() {
  const t = useTranslations("suricata");
  const tc = useTranslations("common");
  const issueText = useIssueText();
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SURICATA);
  const searchParams = useSearchParams();

  const [capabilities, setCapabilities] = useState<SuricataCapabilities | null>(null);
  const [original, setOriginal] = useState<SuricataConfig | null>(null);
  const [draft, setDraft] = useState<SuricataConfig | null>(null);
  const pickListText = usePickListText();
  const [interfaces, setInterfaces] = useState<InterfaceName[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interfacesError, setInterfacesError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmRefresh, setConfirmRefresh] = useState(false);

  const [loads] = useState(() => new Loads());
  /** Reads capabilities, config and interfaces; throws when Suricata itself cannot be read. */
  const fetchAll = useCallback(async (refresh: boolean, overtaken: () => boolean) => {
    try {
      const [caps, cfg, picks] = await Promise.all([
        suricataService.getCapabilities(),
        suricataService.getConfig(refresh),
        readPickLists(["interfaces"], pickListText),
      ]);
      if (overtaken()) return;
      setCapabilities(caps);
      setOriginal(cfg);
      setDraft(cloneConfig(cfg));
      setInterfaces(picks.lists.interfaces);
      setInterfacesError(picks.errors.join("\n") || null);
      setError(null);
    } finally {
      if (!overtaken()) setLoading(false);
    }
  }, [pickListText]);

  const load = useCallback(async (refresh = false) => {
    const overtaken = loads.begin();
    setLoading(true);
    setError(null);
    try {
      await fetchAll(refresh, overtaken);
    } catch (err) {
      if (!overtaken()) setError(answeredMessage(err, t("loadFailed")));
    }
  }, [fetchAll, t, loads]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const section = searchParams.get("section");
    if (!section || loading) return;
    document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [searchParams, loading, original]);

  const eve: EveValues = useMemo(
    () => ({
      filetypes: capabilities?.features.eve_log.filetypes || [],
      types: capabilities?.features.eve_log.types || [],
    }),
    [capabilities],
  );

  async function save(next: SuricataConfig, base: SuricataConfig) {
    const reasons = blockers(next, eve, base);
    if (reasons.length > 0) {
      setError(issueText(reasons[0]));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await suricataService.save(base, next);
      await load(true);
    } catch (err) {
      setError(caughtMessage(err, tc("saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  if (loading && !original) {
    return <PageLoading />;
  }

  if (error && !original) {
    return <PageLoadFailed message={error} onRetry={() => void load(true)} />;
  }

  const supported = capabilities?.features.suricata.supported ?? false;
  const dirty = original && draft ? !configsEqual(original, draft) : false;
  const saveBlocked = draft ? blockers(draft, eve, original) : [];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-6 pb-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-primary/10 p-2">
              <ShieldAlert className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold">{t("title")}</h1>
                {!hasWrite ? <Badge variant="secondary">{tc("readOnly")}</Badge> : null}
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {t("subtitle")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {supported && original?.configured && hasWrite && dirty ? (
              <Button
                size="sm"
                disabled={saving || saveBlocked.length > 0}
                onClick={() => draft && original && save(draft, original)}
              >
                {saving ? tc("saving") : tc("save")}
              </Button>
            ) : null}
            {supported && original?.configured && hasWrite && dirty ? (
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => {
                  if (!original) return;
                  setDraft(cloneConfig(original));
                  setError(null);
                }}
              >
                {t("discard")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (dirty) setConfirmRefresh(true);
                else void load(true);
              }}
              disabled={saving}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              {tc("refresh")}
            </Button>
          </div>
        </div>
        <div className="mt-3 space-y-2 empty:hidden">
          <FormErrorLine message={error} />
          <FormErrorLine message={interfacesError} />
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-auto p-6">
        {!supported ? (
          <div className="mx-auto max-w-2xl rounded-md border p-6">
            <h2 className="text-lg font-semibold">{t("unsupportedTitle")}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("unsupportedBody")}
            </p>
          </div>
        ) : !original?.configured ? (
          <SuricataSetup
            interfaces={interfaces}
            eve={eve}
            hasWrite={hasWrite}
            saving={saving}
            onSave={(config) => void save(config, emptyConfig())}
          />
        ) : draft ? (
          <>
            <SuricataEditor
              draft={draft}
              stored={original}
              onChange={setDraft}
              interfaces={interfaces}
              eve={eve}
              hasWrite={hasWrite}
              saving={saving}
            />
            {hasWrite ? (
              <div className="border-t pt-6">
                <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmRemove(true)}>
                  {t("removeSuricata")}
                </Button>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t("removeSuricataHelp")}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <PageConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        action={{
          title: t("removeSuricataTitle"),
          description: t("removeSuricataDescription"),
          confirmLabel: tc("remove"),
          failedMessage: t("removeFailed"),
          destructive: true,
          run: answeredRun(() => suricataService.remove(), t("removeFailed")),
          onSuccess: () => void load(true),
        }}
      />
      <PageConfirmDialog
        open={confirmRefresh}
        onOpenChange={setConfirmRefresh}
        action={{
          title: t("discardUnsavedTitle"),
          description: t("discardUnsavedDescription"),
          confirmLabel: tc("refresh"),
          failedMessage: t("loadFailed"),
          run: answeredRun(() => fetchAll(true, loads.begin()), t("loadFailed")),
        }}
      />
    </div>
  );
}
