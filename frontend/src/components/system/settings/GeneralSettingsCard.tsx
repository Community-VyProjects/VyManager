"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { systemSettingsService, type SystemConfig, type SystemCapabilities } from "@/lib/api/system-settings";
import { generalOps, type GeneralValues } from "@/lib/api/system-save-ops";
import { EditableCard, ListField, TextField, ValuesField, useCardDraft } from "./EditableCard";
import { withDraftValue } from "@/lib/multi-value-drafts";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

/** The card's draft: the general leaves plus the name server / domain text typed but not yet added. */
interface GeneralDraft extends GeneralValues {
  nameServerDraft: string;
  domainSearchDraft: string;
}

function generalDraft(config: SystemConfig): GeneralDraft {
  return {
    hostname: config.hostname ?? "",
    domainName: config.domain_name ?? "",
    timeZone: config.time_zone ?? "",
    nameServers: config.name_servers,
    domainSearch: config.domain_search,
    performance: config.performance,
    nameServerDraft: "",
    domainSearchDraft: "",
  };
}

/** A value typed but not yet added with "+" or Enter still counts. */
function withDrafts(draft: GeneralDraft): GeneralValues {
  return {
    ...draft,
    nameServers: withDraftValue(draft.nameServers, draft.nameServerDraft),
    domainSearch: withDraftValue(draft.domainSearch, draft.domainSearchDraft),
  };
}

export function GeneralSettingsCard({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const performanceMulti = capabilities.performance_multi;
  const profiles = capabilities.values.performance_profiles;

  const card = useCardDraft({
    loaded: generalDraft(config),
    opsOf: (before, after) => generalOps(before, withDrafts(after), performanceMulti),
    save: (before, after) => systemSettingsService.saveGeneral(before, withDrafts(after), performanceMulti),
    check: () => null,
    savedToast: t("general.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;

  return (
    <EditableCard title={t("page.tabs.general")} card={card} canEdit={!isReadOnly}>
      <div className="grid gap-6 sm:grid-cols-2">
        <TextField
          id="general-hostname"
          label={t("general.hostname")}
          value={shown.hostname}
          editing={editing}
          placeholder="vyos"
          onChange={(hostname) => update({ hostname })}
        />
        <TextField
          id="general-domain"
          label={t("general.domainName")}
          value={shown.domainName}
          editing={editing}
          placeholder="example.com"
          onChange={(domainName) => update({ domainName })}
        />
        <ListField
          id="general-timezone"
          label={tc("timezone")}
          value={shown.timeZone}
          names={capabilities.values.time_zones}
          editing={editing}
          onChange={(timeZone) => update({ timeZone })}
        />
        {editing && performanceMulti ? (
          <div className="space-y-1.5">
            <p className="text-xs font-medium">{t("general.performanceProfile")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6">
              {profiles.map((profile) => (
                <div key={profile} className="flex items-center gap-2">
                  <Checkbox
                    id={`general-performance-${profile}`}
                    checked={shown.performance.includes(profile)}
                    onCheckedChange={(on) =>
                      update({
                        performance:
                          on === true ? [...shown.performance, profile] : shown.performance.filter((p) => p !== profile),
                      })
                    }
                  />
                  <Label htmlFor={`general-performance-${profile}`} className="font-mono font-normal">
                    {profile}
                  </Label>
                </div>
              ))}
            </div>
          </div>
        ) : editing ? (
          <ListField
            id="general-performance"
            label={t("general.performanceProfile")}
            value={shown.performance[0] ?? ""}
            names={profiles}
            editing
            onChange={(profile) => update({ performance: profile ? [profile] : [] })}
          />
        ) : (
          <TextField
            id="general-performance"
            label={t("general.performanceProfile")}
            value={shown.performance.join(", ")}
            editing={false}
            onChange={() => undefined}
          />
        )}
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <ValuesField
          id="general-name-servers"
          label={t("general.nameServers")}
          values={shown.nameServers}
          draft={shown.nameServerDraft}
          editing={editing}
          placeholder="192.0.2.53"
          onChange={(nameServers) => update({ nameServers })}
          onDraftChange={(nameServerDraft) => update({ nameServerDraft })}
        />
        <ValuesField
          id="general-domain-search"
          label={t("general.domainSearch")}
          values={shown.domainSearch}
          draft={shown.domainSearchDraft}
          editing={editing}
          placeholder="example.com"
          onChange={(domainSearch) => update({ domainSearch })}
          onDraftChange={(domainSearchDraft) => update({ domainSearchDraft })}
        />
      </div>
    </EditableCard>
  );
}
