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
import { ipoeServerService, IPoECapabilities, IPoEConfigResponse } from "@/lib/api/ipoe-server";
import { generalProblem } from "@/lib/api/ipoe-server-save-ops";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { isFieldRange } from "@/lib/save-issue";

interface GeneralSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: IPoEConfigResponse;
  capabilities: IPoECapabilities;
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function GeneralSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: GeneralSettingsModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const rangeLabels = {
    maxSessionsRange: t("generalModal.maxConcurrentSessions"),
    idleTimeoutRange: t("generalModal.idleTimeout"),
  };
  const [description, setDescription] = useState(config.description || "");
  const [defaultPool, setDefaultPool] = useState(config.default_pool || "");
  const [defaultIpv6Pool, setDefaultIpv6Pool] = useState(config.default_ipv6_pool || "");
  const [gatewayAddresses, setGatewayAddresses] = useState<string[]>(config.gateway_addresses || []);
  const [nameServers, setNameServers] = useState<string[]>(config.name_servers || []);
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [gatewayDraft, setGatewayDraft] = useState("");
  const [nameServerDraft, setNameServerDraft] = useState("");
  const [maxSessions, setMaxSessions] = useState(config.max_concurrent_sessions || "");
  const [threadCount, setThreadCount] = useState(config.thread_count || "");
  const [luaFile, setLuaFile] = useState(config.lua_file || "");
  const [idleTimeout, setIdleTimeout] = useState(config.idle_timeout || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idleTimeoutSupported = capabilities.features.idle_timeout;
  const threadKeywords = capabilities.values.thread_count_keywords;
  const poolNames = config.client_ip_pools.map((pool) => pool.name);
  const ipv6PoolNames = config.client_ipv6_pools.map((pool) => pool.name);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    setError(null);
    const issue = generalProblem(config, {
      description,
      lua_file: luaFile,
      max_concurrent_sessions: maxSessions,
      thread_count: threadCount,
      idle_timeout: idleTimeoutSupported ? idleTimeout : "",
    }, capabilities.ranges, threadKeywords);
    if (issue) {
      const { problem: key, params } = issue;
      setError(
        isDescriptionProblem(key) ? tc(key, params)
          : isFieldRange(rangeLabels, key) ? tc("rangeError", { field: rangeLabels[key], ...params })
          : t(`generalModal.${key}`, params),
      );
      return;
    }
    setLoading(true);
    try {
      await ipoeServerService.updateGeneralSettings(config, {
        description,
        default_pool: defaultPool,
        default_ipv6_pool: defaultIpv6Pool,
        gateway_addresses: withDraftValue(gatewayAddresses, gatewayDraft),
        name_servers: withDraftValue(nameServers, nameServerDraft),
        max_concurrent_sessions: maxSessions,
        thread_count: threadCount,
        lua_file: luaFile,
        idle_timeout: idleTimeout,
      }, idleTimeoutSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("generalModal.updateFailed")));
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
            {t("generalModal.title")}
          </DialogTitle>
          <DialogDescription>{t("generalModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-description">{tc("description")}</Label>
            <Input id="ipoe-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("generalModal.descriptionPlaceholder")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-default-pool">{t("generalModal.defaultPool")}</Label>
              <NamedListSelect id="ipoe-default-pool" value={defaultPool} names={poolNames} onValueChange={setDefaultPool} disabled={loading} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-default-ipv6-pool">{t("generalModal.defaultIpv6Pool")}</Label>
              <NamedListSelect id="ipoe-default-ipv6-pool" value={defaultIpv6Pool} names={ipv6PoolNames} onValueChange={setDefaultIpv6Pool} disabled={loading} />
            </div>
          </div>

          <MultiValueInput
            id="ipoe-gateway-addresses"
            label={t("generalModal.gatewayAddresses")}
            values={gatewayAddresses}
            placeholder={t("examplePlaceholder", { example: "10.0.0.1/24" })}
            onChange={setGatewayAddresses}
            draft={gatewayDraft}
            onDraftChange={setGatewayDraft}
          />

          <MultiValueInput
            id="ipoe-name-servers"
            label={t("generalModal.nameServers")}
            values={nameServers}
            placeholder={t("examplePlaceholder", { example: "8.8.8.8" })}
            onChange={setNameServers}
            draft={nameServerDraft}
            onDraftChange={setNameServerDraft}
          />

          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ipoe-max-sessions"
              label={t("generalModal.maxConcurrentSessions")}
              value={maxSessions}
              onChange={setMaxSessions}
              range={capabilities.ranges.max_concurrent_sessions}
            />
            <div className="space-y-2">
              <Label htmlFor="ipoe-thread-count">{t("generalModal.threadCount")}</Label>
              <Input
                id="ipoe-thread-count"
                list="ipoe-thread-count-keywords"
                value={threadCount}
                onChange={(e) => setThreadCount(e.target.value)}
                placeholder={tc("rangePlaceholder", { ...capabilities.ranges.thread_count })}
              />
              <datalist id="ipoe-thread-count-keywords">
                {threadKeywords.map((keyword) => <option key={keyword} value={keyword} />)}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-lua-file">{t("generalModal.luaFile")}</Label>
              <Input
                id="ipoe-lua-file"
                value={luaFile}
                onChange={(e) => setLuaFile(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "/config/scripts/ipoe.lua" })}
              />
            </div>
            {idleTimeoutSupported && (
              <NumberField
                id="ipoe-idle-timeout"
                label={t("generalModal.idleTimeout")}
                value={idleTimeout}
                onChange={setIdleTimeout}
                range={capabilities.ranges.idle_timeout}
              />
            )}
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
