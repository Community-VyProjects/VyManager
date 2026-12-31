"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoEConfigResponse } from "@/lib/api/pppoe-server";
import { generalProblem, type PPPoEGeneralDraft } from "@/lib/api/pppoe-server-save-ops";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { isFieldRange } from "@/lib/save-issue";

interface GeneralSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: PPPoEConfigResponse;
  capabilities: PPPoECapabilities;
}

/** Labels for the `session-control` values; the page's overview reads the same map. */
export function sessionControlLabels(
  t: (key: "deny" | "general.sessionDisable" | "general.sessionReplace") => string,
): Record<string, string> {
  return {
    deny: t("deny"),
    disable: t("general.sessionDisable"),
    replace: t("general.sessionReplace"),
  };
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function GeneralSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: GeneralSettingsModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const rangeLabels = {
    maxSessionsRange: t("general.maxSessions"),
    mtuRange: t("general.mtu"),
  };
  const [draft, setDraft] = useState<PPPoEGeneralDraft>(() => ({
    description: config.description || "",
    access_concentrator: config.access_concentrator || "",
    service_names: config.service_names,
    gateway_address: config.gateway_address || "",
    name_servers: config.name_servers,
    wins_servers: config.wins_servers,
    mtu: config.mtu || "",
    max_concurrent_sessions: config.max_concurrent_sessions || "",
    thread_count: config.thread_count || "",
    default_pool: config.default_pool || "",
    default_ipv6_pool: config.default_ipv6_pool || "",
    session_control: config.session_control || "",
    accept_any_service: config.accept_any_service,
    accept_blank_service: config.accept_blank_service,
  }));
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [serviceNameDraft, setServiceNameDraft] = useState("");
  const [nameServerDraft, setNameServerDraft] = useState("");
  const [winsServerDraft, setWinsServerDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const values = capabilities.values;
  const threadKeywords = values.thread_count_keywords;
  const sessionLabels = sessionControlLabels(t);
  const update = (patch: Partial<PPPoEGeneralDraft>) => setDraft((current) => ({ ...current, ...patch }));
  /** A list edit drops the last save check, which may have been about that list. */
  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: PPPoEGeneralDraft = {
      ...draft,
      service_names: withDraftValue(draft.service_names, serviceNameDraft),
      name_servers: withDraftValue(draft.name_servers, nameServerDraft),
      wins_servers: withDraftValue(draft.wins_servers, winsServerDraft),
    };
    const issue = generalProblem(config, saved, capabilities.ranges, threadKeywords);
    if (issue) {
      setError(
        isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params)
          : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
          : t(`general.${issue.problem}`, issue.params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.updateGeneralSettings(config, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("general.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("general.title")}
          </DialogTitle>
          <DialogDescription>{t("general.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <h4 className="text-sm font-medium">{t("general.serverIdentity")}</h4>
          <div className="space-y-2">
            <Label htmlFor="pppoe-description">{tc("description")}</Label>
            <Input
              id="pppoe-description"
              value={draft.description}
              onChange={(e) => update({ description: e.target.value })}
              placeholder={t("general.descriptionPlaceholder")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-ac">{t("general.accessConcentrator")}</Label>
            <Input
              id="pppoe-ac"
              value={draft.access_concentrator}
              onChange={(e) => update({ access_concentrator: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "vyos-ac" })}
            />
          </div>
          <MultiValueInput
            id="pppoe-service-names"
            label={t("general.serviceNames")}
            values={draft.service_names}
            placeholder={t("examplePlaceholder", { example: "internet" })}
            onChange={editList((service_names: string[]) => update({ service_names }))}
            draft={serviceNameDraft}
            onDraftChange={editList(setServiceNameDraft)}
            disabled={loading}
          />

          <h4 className="text-sm font-medium">{t("general.addressing")}</h4>
          <div className="space-y-2">
            <Label htmlFor="pppoe-gateway">{t("general.gatewayAddress")}</Label>
            <Input
              id="pppoe-gateway"
              value={draft.gateway_address}
              onChange={(e) => update({ gateway_address: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
            />
          </div>
          <MultiValueInput
            id="pppoe-name-servers"
            label={t("general.nameServers")}
            values={draft.name_servers}
            placeholder={t("examplePlaceholder", { example: "8.8.8.8" })}
            onChange={editList((name_servers: string[]) => update({ name_servers }))}
            draft={nameServerDraft}
            onDraftChange={editList(setNameServerDraft)}
            disabled={loading}
          />
          <MultiValueInput
            id="pppoe-wins-servers"
            label={t("general.winsServers")}
            values={draft.wins_servers}
            placeholder={t("examplePlaceholder", { example: "192.168.1.10" })}
            onChange={editList((wins_servers: string[]) => update({ wins_servers }))}
            draft={winsServerDraft}
            onDraftChange={editList(setWinsServerDraft)}
            disabled={loading}
          />

          <h4 className="text-sm font-medium">{t("general.poolsSession")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-default-pool">{t("general.defaultPool")}</Label>
              <NamedListSelect
                id="pppoe-default-pool"
                value={draft.default_pool}
                names={config.client_ip_pools.map((pool) => pool.name)}
                onValueChange={(default_pool) => update({ default_pool })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pppoe-default-ipv6-pool">{t("general.defaultIpv6Pool")}</Label>
              <NamedListSelect
                id="pppoe-default-ipv6-pool"
                value={draft.default_ipv6_pool}
                names={config.client_ipv6_pools.map((pool) => pool.name)}
                onValueChange={(default_ipv6_pool) => update({ default_ipv6_pool })}
                disabled={loading}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-session-control">{t("general.sessionControl")}</Label>
            <NamedListSelect
              id="pppoe-session-control"
              value={draft.session_control}
              names={values.session_control_modes}
              labels={sessionLabels}
              onValueChange={(session_control) => update({ session_control })}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="pppoe-mtu"
              label={t("general.mtu")}
              value={draft.mtu}
              onChange={(mtu) => update({ mtu })}
              range={capabilities.ranges.mtu}
            />
            <NumberField
              id="pppoe-max-sessions"
              label={t("general.maxSessions")}
              value={draft.max_concurrent_sessions}
              onChange={(max_concurrent_sessions) => update({ max_concurrent_sessions })}
              range={capabilities.ranges.max_concurrent_sessions}
            />
            <div className="space-y-2">
              <Label htmlFor="pppoe-thread-count">{t("general.threadCount")}</Label>
              <Input
                id="pppoe-thread-count"
                list="pppoe-thread-count-keywords"
                value={draft.thread_count}
                onChange={(e) => update({ thread_count: e.target.value })}
                placeholder={tc("rangePlaceholder", { ...capabilities.ranges.thread_count })}
              />
              <datalist id="pppoe-thread-count-keywords">
                {threadKeywords.map((keyword) => <option key={keyword} value={keyword} />)}
              </datalist>
            </div>
          </div>

          <h4 className="text-sm font-medium">{t("general.flags")}</h4>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id="accept-any"
                checked={draft.accept_any_service}
                onCheckedChange={(v) => update({ accept_any_service: !!v })}
              />
              <Label htmlFor="accept-any" className="cursor-pointer">{t("general.acceptAnyService")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="accept-blank"
                checked={draft.accept_blank_service}
                onCheckedChange={(v) => update({ accept_blank_service: !!v })}
              />
              <Label htmlFor="accept-blank" className="cursor-pointer">{t("general.acceptBlankService")}</Label>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
