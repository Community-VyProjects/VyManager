"use client";

import { useState, useEffect } from "react";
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
import { AlertCircle, Loader2, Settings } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEConfigResponse } from "@/lib/api/ipoe-server";
import { generalProblem, IPOE_RANGES } from "@/lib/api/ipoe-server-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { ApiError } from "@/lib/types/api";

interface GeneralSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: IPoEConfigResponse;
  capabilities: IPoECapabilities | null;
}

export function GeneralSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: GeneralSettingsModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const [description, setDescription] = useState("");
  const [defaultPool, setDefaultPool] = useState("");
  const [defaultIpv6Pool, setDefaultIpv6Pool] = useState("");
  const [gatewayAddresses, setGatewayAddresses] = useState<string[]>([]);
  const [nameServers, setNameServers] = useState<string[]>([]);
  // Text still in the add boxes; saved with the lists so a typed value is not lost.
  const [pendingGateway, setPendingGateway] = useState("");
  const [pendingNameServer, setPendingNameServer] = useState("");
  const [maxSessions, setMaxSessions] = useState("");
  const [threadCount, setThreadCount] = useState("");
  const [luaFile, setLuaFile] = useState("");
  const [idleTimeout, setIdleTimeout] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idleTimeoutSupported = capabilities?.features.idle_timeout ?? false;
  const threadKeywords = capabilities?.values.thread_count_keywords || [];
  const poolNames = config.client_ip_pools.map((pool) => pool.name);
  const ipv6PoolNames = config.client_ipv6_pools.map((pool) => pool.name);

  useEffect(() => {
    if (open) {
      setDescription(config.description || "");
      setDefaultPool(config.default_pool || "");
      setDefaultIpv6Pool(config.default_ipv6_pool || "");
      setGatewayAddresses(config.gateway_addresses || []);
      setPendingGateway("");
      setNameServers(config.name_servers || []);
      setPendingNameServer("");
      setMaxSessions(config.max_concurrent_sessions || "");
      setThreadCount(config.thread_count || "");
      setLuaFile(config.lua_file || "");
      setIdleTimeout(config.idle_timeout || "");
      setError(null);
    }
  }, [open, config]);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    setError(null);
    const problem = generalProblem(config, {
      lua_file: luaFile,
      max_concurrent_sessions: maxSessions,
      thread_count: threadCount,
      idle_timeout: idleTimeoutSupported ? idleTimeout : "",
    }, threadKeywords);
    if (problem === "luaFileInUse") {
      setError(t("generalModal.luaFileInUse"));
      return;
    }
    if (problem === "threadCountInvalid") {
      setError(t("generalModal.threadCountInvalid", { keywords: threadKeywords.join(", "), ...IPOE_RANGES.threadCount }));
      return;
    }
    if (problem) {
      const range = problem === "maxSessionsRange" ? IPOE_RANGES.maxConcurrentSessions : IPOE_RANGES.idleTimeout;
      setError(t(`generalModal.${problem}`, { ...range }));
      return;
    }
    setLoading(true);
    try {
      const result = await ipoeServerService.updateGeneralSettings(config, {
        description,
        default_pool: defaultPool,
        default_ipv6_pool: defaultIpv6Pool,
        gateway_addresses: withPendingValue(gatewayAddresses, pendingGateway),
        name_servers: withPendingValue(nameServers, pendingNameServer),
        max_concurrent_sessions: maxSessions,
        thread_count: threadCount,
        lua_file: luaFile,
        idle_timeout: idleTimeout,
      }, idleTimeoutSupported);
      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("generalModal.updateFailed"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("generalModal.updateFailed"));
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

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-description">{tc("description")}</Label>
            <Input id="ipoe-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("generalModal.descriptionPlaceholder")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-default-pool">{t("generalModal.defaultPool")}</Label>
              <NamedListSelect id="ipoe-default-pool" value={defaultPool} names={poolNames} onValueChange={setDefaultPool} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-default-ipv6-pool">{t("generalModal.defaultIpv6Pool")}</Label>
              <NamedListSelect id="ipoe-default-ipv6-pool" value={defaultIpv6Pool} names={ipv6PoolNames} onValueChange={setDefaultIpv6Pool} />
            </div>
          </div>

          <MultiValueInput
            id="ipoe-gateway-addresses"
            label={t("generalModal.gatewayAddresses")}
            values={gatewayAddresses}
            placeholder="10.0.0.1/24"
            onChange={setGatewayAddresses}
            draft={pendingGateway}
            onDraftChange={setPendingGateway}
          />

          <MultiValueInput
            id="ipoe-name-servers"
            label={t("generalModal.nameServers")}
            values={nameServers}
            placeholder="8.8.8.8"
            onChange={setNameServers}
            draft={pendingNameServer}
            onDraftChange={setPendingNameServer}
          />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-max-sessions">{t("generalModal.maxConcurrentSessions")}</Label>
              <Input
                id="ipoe-max-sessions"
                type="number"
                min={IPOE_RANGES.maxConcurrentSessions.min}
                max={IPOE_RANGES.maxConcurrentSessions.max}
                value={maxSessions}
                onChange={(e) => setMaxSessions(e.target.value)}
                placeholder={`${IPOE_RANGES.maxConcurrentSessions.min}-${IPOE_RANGES.maxConcurrentSessions.max}`}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-thread-count">{t("generalModal.threadCount")}</Label>
              <Input
                id="ipoe-thread-count"
                list="ipoe-thread-count-keywords"
                value={threadCount}
                onChange={(e) => setThreadCount(e.target.value)}
                placeholder={`${IPOE_RANGES.threadCount.min}-${IPOE_RANGES.threadCount.max}`}
              />
              <datalist id="ipoe-thread-count-keywords">
                {threadKeywords.map((keyword) => <option key={keyword} value={keyword} />)}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-lua-file">{t("generalModal.luaFile")}</Label>
              <Input id="ipoe-lua-file" value={luaFile} onChange={(e) => setLuaFile(e.target.value)} placeholder="/config/scripts/ipoe.lua" />
            </div>
            {idleTimeoutSupported && (
              <div className="space-y-2">
                <Label htmlFor="ipoe-idle-timeout">{t("generalModal.idleTimeout")}</Label>
                <Input
                  id="ipoe-idle-timeout"
                  type="number"
                  min={IPOE_RANGES.idleTimeout.min}
                  max={IPOE_RANGES.idleTimeout.max}
                  value={idleTimeout}
                  onChange={(e) => setIdleTimeout(e.target.value)}
                  placeholder={`${IPOE_RANGES.idleTimeout.min}-${IPOE_RANGES.idleTimeout.max}`}
                />
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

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
