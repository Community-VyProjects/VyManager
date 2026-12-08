"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { failedSaveMessage } from "./save-results";
import { Edit2 } from "lucide-react";
import {
  systemSettingsService,
  type GeneralValues,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { listWithDraft } from "./host-mapping-form";

/** IANA zone names the browser knows; the lab's `time-zone` list is the same tz database. */
const TIME_ZONES: string[] = Intl.supportedValuesOf("timeZone");

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

function generalValues(config: SystemConfig): GeneralValues {
  return {
    hostname: config.hostname ?? "",
    domainName: config.domain_name ?? "",
    timeZone: config.time_zone ?? "",
    nameServers: config.name_servers,
    domainSearch: config.domain_search,
    performance: config.performance,
  };
}

export function GeneralSettingsCard({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<GeneralValues>(() => generalValues(config));
  const [nsInput, setNsInput] = useState("");
  const [dsInput, setDsInput] = useState("");

  const performanceMulti = capabilities.performance_multi;
  const performanceNames = capabilities.performance_options.map((o) => o.value);
  const performanceLabels = Object.fromEntries(capabilities.performance_options.map((o) => [o.value, o.label]));

  const update = (patch: Partial<GeneralValues>) => setDraft((prev) => ({ ...prev, ...patch }));

  const togglePerformance = (profile: string, on: boolean) =>
    setDraft((prev) => ({
      ...prev,
      performance: on ? [...prev.performance, profile] : prev.performance.filter((p) => p !== profile),
    }));

  const startEditing = () => {
    setDraft(generalValues(config));
    setNsInput("");
    setDsInput("");
    setError(null);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setError(null);
  };

  const handleSave = async () => {
    const staged = beginSave();
    setSaving(true);
    setError(null);
    try {
      // A value typed but not yet added with "+" or Enter still counts.
      const after: GeneralValues = {
        ...draft,
        nameServers: listWithDraft(draft.nameServers, nsInput),
        domainSearch: listWithDraft(draft.domainSearch, dsInput),
      };
      setDraft(after);
      setNsInput("");
      setDsInput("");

      const result = await systemSettingsService.saveGeneral(generalValues(config), after, performanceMulti);
      const refused = failedSaveMessage(result, t("general.saveFailed"));
      if (refused) {
        setError(refused);
        return;
      }

      if (staged()) toast.staged(t("general.saved"));
      setEditing(false);
      onRefresh();
    } catch (err) {
      setError(thrownMessage(err, t("general.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const shown = (value: string | null) =>
    value || <span className="text-muted-foreground">{tc("notSet")}</span>;

  const chips = (values: string[]) =>
    values.length === 0 ? (
      <span className="text-sm text-muted-foreground">{t("general.noneConfigured")}</span>
    ) : (
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <Badge key={v} variant="secondary" className="font-mono">
            {v}
          </Badge>
        ))}
      </div>
    );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between">
          <div>
            <CardTitle>{t("page.tabs.general")}</CardTitle>
            <CardDescription>{t("general.description")}</CardDescription>
          </div>
          {!isReadOnly && !editing && (
            <Button variant="outline" size="sm" onClick={startEditing}>
              <Edit2 className="h-4 w-4 mr-2" />
              {tc("edit")}
            </Button>
          )}
          {editing && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={cancelEditing} disabled={saving}>
                {tc("cancel")}
              </Button>
              <Button size="sm" onClick={handleSave} disabled={saving}>
                {saving ? tc("saving") : tc("save")}
              </Button>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <FormErrorLine message={error} />

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="general-hostname">{t("general.hostname")}</Label>
            {editing ? (
              <Input
                id="general-hostname"
                value={draft.hostname}
                onChange={(e) => update({ hostname: e.target.value })}
                placeholder="vyos"
              />
            ) : (
              <p className="text-sm text-foreground font-medium">{shown(config.hostname)}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="general-domain">{t("general.domainName")}</Label>
            {editing ? (
              <Input
                id="general-domain"
                value={draft.domainName}
                onChange={(e) => update({ domainName: e.target.value })}
                placeholder="example.com"
              />
            ) : (
              <p className="text-sm text-foreground font-medium">{shown(config.domain_name)}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="general-timezone">{tc("timezone")}</Label>
            {editing ? (
              <NamedListSelect
                id="general-timezone"
                value={draft.timeZone}
                names={TIME_ZONES}
                onValueChange={(timeZone) => update({ timeZone })}
                noneLabel={t("general.defaultNotSet")}
              />
            ) : (
              <p className="text-sm text-foreground font-medium">{shown(config.time_zone)}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor={performanceMulti ? undefined : "general-performance"}>{t("general.performanceProfile")}</Label>
            {editing && performanceMulti ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6">
                {[...new Set([...performanceNames, ...config.performance])].map((profile) => (
                  <div key={profile} className="flex items-center gap-2">
                    <Checkbox
                      id={`general-performance-${profile}`}
                      checked={draft.performance.includes(profile)}
                      onCheckedChange={(v) => togglePerformance(profile, v === true)}
                    />
                    <Label htmlFor={`general-performance-${profile}`} className="font-normal">
                      {performanceLabels[profile] ?? profile}
                    </Label>
                  </div>
                ))}
              </div>
            ) : editing ? (
              <NamedListSelect
                id="general-performance"
                value={draft.performance[0] ?? ""}
                names={performanceNames}
                labels={performanceLabels}
                onValueChange={(profile) => update({ performance: profile ? [profile] : [] })}
                noneLabel={t("general.defaultNotSet")}
              />
            ) : (
              <p className="text-sm text-foreground font-medium">
                {config.performance.length > 0
                  ? config.performance.map((p) => performanceLabels[p] ?? p).join(", ")
                  : <span className="text-muted-foreground">{t("general.defaultNotSet")}</span>}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          {editing ? (
            <MultiValueInput
              id="general-name-servers"
              label={t("general.nameServers")}
              values={draft.nameServers}
              onChange={(nameServers) => update({ nameServers })}
              draft={nsInput}
              onDraftChange={setNsInput}
              placeholder="192.0.2.53"
              addLabel={tc("addValue", { label: t("general.nameServers") })}
              removeLabel={(value) => tc("removeValue", { value })}
            />
          ) : (
            <div className="space-y-2">
              <Label>{t("general.nameServers")}</Label>
              {chips(config.name_servers)}
            </div>
          )}

          {editing ? (
            <MultiValueInput
              id="general-domain-search"
              label={t("general.domainSearch")}
              values={draft.domainSearch}
              onChange={(domainSearch) => update({ domainSearch })}
              draft={dsInput}
              onDraftChange={setDsInput}
              placeholder="example.com"
              addLabel={tc("addValue", { label: t("general.domainSearch") })}
              removeLabel={(value) => tc("removeValue", { value })}
            />
          ) : (
            <div className="space-y-2">
              <Label>{t("general.domainSearch")}</Label>
              {chips(config.domain_search)}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
