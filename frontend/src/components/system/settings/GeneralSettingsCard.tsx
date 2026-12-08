"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { systemSettingsService, type SystemConfig, type SystemCapabilities } from "@/lib/api/system-settings";
import { generalOps, type GeneralValues } from "@/lib/api/system-save-ops";
import { EditableCard, ListField, TextField, ValuesField, useCardDraft } from "./EditableCard";
import { listWithDraft } from "./host-mapping-form";

/** The `Etc/*` zones and UTC from the labs' `timedatectl list-timezones` (both versions); `Intl` has none of them. */
const LAB_ONLY_ZONES: string[] = [
  "UTC",
  "Etc/GMT", "Etc/GMT+0", "Etc/GMT+1", "Etc/GMT+2", "Etc/GMT+3", "Etc/GMT+4", "Etc/GMT+5", "Etc/GMT+6",
  "Etc/GMT+7", "Etc/GMT+8", "Etc/GMT+9", "Etc/GMT+10", "Etc/GMT+11", "Etc/GMT+12",
  "Etc/GMT-0", "Etc/GMT-1", "Etc/GMT-2", "Etc/GMT-3", "Etc/GMT-4", "Etc/GMT-5", "Etc/GMT-6", "Etc/GMT-7",
  "Etc/GMT-8", "Etc/GMT-9", "Etc/GMT-10", "Etc/GMT-11", "Etc/GMT-12", "Etc/GMT-13", "Etc/GMT-14",
  "Etc/GMT0", "Etc/Greenwich", "Etc/UCT", "Etc/UTC", "Etc/Universal", "Etc/Zulu",
];
/** The browser's IANA zones plus the lab zones it leaves out. */
const TIME_ZONES: string[] = [
  ...LAB_ONLY_ZONES,
  ...Intl.supportedValuesOf("timeZone").filter((zone) => !LAB_ONLY_ZONES.includes(zone)),
];

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

/** The card's draft: the general leaves plus the name server / domain text typed but not yet added. */
interface GeneralDraft extends GeneralValues {
  nameServerInput: string;
  domainSearchInput: string;
}

function generalDraft(config: SystemConfig): GeneralDraft {
  return {
    hostname: config.hostname ?? "",
    domainName: config.domain_name ?? "",
    timeZone: config.time_zone ?? "",
    nameServers: config.name_servers,
    domainSearch: config.domain_search,
    performance: config.performance,
    nameServerInput: "",
    domainSearchInput: "",
  };
}

/** A value typed but not yet added with "+" or Enter still counts. */
function withTyped(draft: GeneralDraft): GeneralValues {
  return {
    ...draft,
    nameServers: listWithDraft(draft.nameServers, draft.nameServerInput),
    domainSearch: listWithDraft(draft.domainSearch, draft.domainSearchInput),
  };
}

export function GeneralSettingsCard({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const performanceMulti = capabilities.performance_multi;
  const profiles = capabilities.values.performance_profiles;

  const card = useCardDraft({
    loaded: generalDraft(config),
    opsOf: (before, after) => generalOps(before, withTyped(after), performanceMulti),
    save: (before, after) => systemSettingsService.saveGeneral(before, withTyped(after), performanceMulti),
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
          names={TIME_ZONES}
          editing={editing}
          onChange={(timeZone) => update({ timeZone })}
        />
        {editing && performanceMulti ? (
          <div className="space-y-1.5">
            <p className="text-xs font-medium">{t("general.performanceProfile")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6">
              {/* A configured profile missing from the lab list stays visible so it can be removed. */}
              {[...new Set([...profiles, ...config.performance])].map((profile) => (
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
          pending={shown.nameServerInput}
          editing={editing}
          placeholder="192.0.2.53"
          onChange={(nameServers) => update({ nameServers })}
          onPendingChange={(nameServerInput) => update({ nameServerInput })}
        />
        <ValuesField
          id="general-domain-search"
          label={t("general.domainSearch")}
          values={shown.domainSearch}
          pending={shown.domainSearchInput}
          editing={editing}
          placeholder="example.com"
          onChange={(domainSearch) => update({ domainSearch })}
          onPendingChange={(domainSearchInput) => update({ domainSearchInput })}
        />
      </div>
    </EditableCard>
  );
}
