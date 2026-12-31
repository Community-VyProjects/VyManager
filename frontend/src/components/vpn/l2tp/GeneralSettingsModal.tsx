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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { l2tpService, L2TPCapabilities, L2TPConfigResponse } from "@/lib/api/l2tp";
import { generalProblem, type L2TPGeneralDraft } from "@/lib/api/l2tp-save-ops";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";

interface GeneralSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: L2TPConfigResponse;
  capabilities: L2TPCapabilities;
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function GeneralSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: GeneralSettingsModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<L2TPGeneralDraft>(() => ({
    description: config.description || "",
    outside_address: config.outside_address || "",
    gateway_address: config.gateway_address || "",
    name_servers: config.name_servers,
    wins_servers: config.wins_servers,
    mtu: config.mtu || "",
    max_concurrent_sessions: config.max_concurrent_sessions || "",
    thread_count: config.thread_count || "",
    default_pool: config.default_pool || "",
    default_ipv6_pool: config.default_ipv6_pool || "",
  }));
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [nameServerDraft, setNameServerDraft] = useState("");
  const [winsServerDraft, setWinsServerDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const threadKeywords = capabilities.values.thread_count_keywords;
  const update = (patch: Partial<L2TPGeneralDraft>) => setDraft((current) => ({ ...current, ...patch }));
  /** A list edit drops the last save check, which may have been about that list. */
  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved: L2TPGeneralDraft = {
      ...draft,
      name_servers: withDraftValue(draft.name_servers, nameServerDraft),
      wins_servers: withDraftValue(draft.wins_servers, winsServerDraft),
    };
    const issue = generalProblem(config, saved, capabilities.ranges, threadKeywords);
    if (issue) {
      setError(
        isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params)
          : issue.problem === "mtuRange" ? tc("rangeError", { field: t("general.mtu"), ...issue.params })
          : t(`general.${issue.problem}`, issue.params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.updateGeneralSettings(config, saved);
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
          <div className="space-y-2">
            <Label htmlFor="l2tp-description">{tc("description")}</Label>
            <Input
              id="l2tp-description"
              value={draft.description}
              onChange={(e) => update({ description: e.target.value })}
              placeholder={t("general.descriptionPlaceholder")}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-outside-address">{t("general.outsideAddress")}</Label>
              <Input
                id="l2tp-outside-address"
                value={draft.outside_address}
                onChange={(e) => update({ outside_address: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "203.0.113.1" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-gateway-address">{t("general.gatewayAddress")}</Label>
              <Input
                id="l2tp-gateway-address"
                value={draft.gateway_address}
                onChange={(e) => update({ gateway_address: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10.255.0.1" })}
              />
            </div>
          </div>
          <MultiValueInput
            id="l2tp-name-servers"
            label={t("general.nameServers")}
            values={draft.name_servers}
            placeholder={t("examplePlaceholder", { example: "8.8.8.8" })}
            onChange={editList((name_servers: string[]) => update({ name_servers }))}
            draft={nameServerDraft}
            onDraftChange={editList(setNameServerDraft)}
            disabled={loading}
          />
          <MultiValueInput
            id="l2tp-wins-servers"
            label={t("general.winsServers")}
            values={draft.wins_servers}
            placeholder={t("examplePlaceholder", { example: "10.0.0.10" })}
            onChange={editList((wins_servers: string[]) => update({ wins_servers }))}
            draft={winsServerDraft}
            onDraftChange={editList(setWinsServerDraft)}
            disabled={loading}
          />
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-default-pool">{t("general.defaultPool")}</Label>
              <NamedListSelect
                id="l2tp-default-pool"
                value={draft.default_pool}
                names={config.client_ip_pools.map((pool) => pool.name)}
                onValueChange={(default_pool) => update({ default_pool })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-default-ipv6-pool">{t("general.defaultIpv6Pool")}</Label>
              <NamedListSelect
                id="l2tp-default-ipv6-pool"
                value={draft.default_ipv6_pool}
                names={config.client_ipv6_pools.map((pool) => pool.name)}
                onValueChange={(default_ipv6_pool) => update({ default_ipv6_pool })}
                disabled={loading}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="l2tp-mtu"
              label={t("general.mtu")}
              value={draft.mtu}
              onChange={(mtu) => update({ mtu })}
              range={capabilities.ranges.mtu}
            />
            <NumberField
              id="l2tp-max-sessions"
              label={t("general.maxSessions")}
              value={draft.max_concurrent_sessions}
              onChange={(max_concurrent_sessions) => update({ max_concurrent_sessions })}
              range={capabilities.ranges.max_concurrent_sessions}
            />
            <div className="space-y-2">
              <Label htmlFor="l2tp-thread-count">{t("general.threadCount")}</Label>
              <Input
                id="l2tp-thread-count"
                list="l2tp-thread-count-keywords"
                value={draft.thread_count}
                onChange={(e) => update({ thread_count: e.target.value })}
                placeholder={tc("rangePlaceholder", { ...capabilities.ranges.thread_count })}
              />
              <datalist id="l2tp-thread-count-keywords">
                {threadKeywords.map((keyword) => <option key={keyword} value={keyword} />)}
              </datalist>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
