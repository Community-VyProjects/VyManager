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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { ValueChecks } from "@/components/network/ValueFieldControls";
import type { WebProxyConfig, WebProxyCapabilities } from "@/lib/api/webproxy";
import {
  WEBPROXY_RANGES,
  webProxySettingsDraft,
  webProxySettingsFromDraft,
  webProxySettingsProblem,
  type WebProxySettingsDraft,
  type WebProxySettingsField,
} from "@/lib/api/webproxy-save-ops";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: WebProxyConfig;
  caps: WebProxyCapabilities;
  onSubmit: (config: WebProxyConfig) => Promise<void>;
}

/** The add-box text of each chip list, saved too when it was typed but not added. */
type Pending = Record<"safePorts" | "sslSafePorts" | "domainBlock" | "domainNoncache", string>;

const NO_PENDING: Pending = { safePorts: "", sslSafePorts: "", domainBlock: "", domainNoncache: "" };

export function WebProxySettingsModal({ open, onOpenChange, config, caps, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<WebProxySettingsDraft>(() => webProxySettingsDraft(config));
  const [pending, setPending] = useState<Pending>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<WebProxySettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const editList = listEditor(() => setError(null));

  const fieldLabels: Record<WebProxySettingsField, string> = {
    defaultPort: t("content.defaultPort"),
    cacheSize: t("settings.diskCacheSizeMb"),
    memCacheSize: t("settings.memCacheSizeMb"),
    maxObjectSize: t("settings.maxObjectSizeKb"),
    minObjectSize: t("settings.minObjectSizeKb"),
    replyBodyMaxSize: t("settings.replyBodyMaxSizeKb"),
    safePorts: t("content.safePorts"),
    sslSafePorts: t("content.sslSafePorts"),
    appendDomain: t("content.appendDomain"),
    outgoingAddress: t("content.outgoingAddress"),
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    // Text typed into an add box but not added is saved too.
    const submitted: WebProxySettingsDraft = {
      ...draft,
      safePorts: withPendingValue(draft.safePorts, pending.safePorts),
      sslSafePorts: withPendingValue(draft.sslSafePorts, pending.sslSafePorts),
      domainBlock: withPendingValue(draft.domainBlock, pending.domainBlock),
      domainNoncache: withPendingValue(draft.domainNoncache, pending.domainNoncache),
    };
    const problem = webProxySettingsProblem(submitted, config.outgoing_address ?? "");
    if (problem) {
      setError(
        problem.key === "range"
          ? tc("rangeError", { ...problem.values, field: fieldLabels[problem.field] })
          : t(`errors.${problem.key}`, { ...problem.values, field: fieldLabels[problem.field] }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(webProxySettingsFromDraft(config, submitted));
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="wp-default-port"
              label={t("content.defaultPort")}
              range={WEBPROXY_RANGES.defaultPort}
              value={draft.defaultPort}
              onChange={(defaultPort) => update({ defaultPort })}
              mono
            />
            <div className="space-y-2">
              <Label htmlFor="wp-outgoing">{t("content.outgoingAddress")}</Label>
              <Input
                id="wp-outgoing"
                value={draft.outgoingAddress}
                onChange={(e) => update({ outgoingAddress: e.target.value })}
                placeholder={t("settings.outgoingPlaceholder")}
                className="font-mono"
              />
            </div>
            <NumberField
              id="wp-cache-size"
              label={t("settings.diskCacheSizeMb")}
              range={WEBPROXY_RANGES.cacheSize}
              value={draft.cacheSize}
              onChange={(cacheSize) => update({ cacheSize })}
              mono
            />
            <NumberField
              id="wp-mem-cache"
              label={t("settings.memCacheSizeMb")}
              range={WEBPROXY_RANGES.memCacheSize}
              value={draft.memCacheSize}
              onChange={(memCacheSize) => update({ memCacheSize })}
              mono
            />
            <NumberField
              id="wp-max-obj"
              label={t("settings.maxObjectSizeKb")}
              range={WEBPROXY_RANGES.maxObjectSize}
              value={draft.maxObjectSize}
              onChange={(maxObjectSize) => update({ maxObjectSize })}
              mono
            />
            <NumberField
              id="wp-min-obj"
              label={t("settings.minObjectSizeKb")}
              range={WEBPROXY_RANGES.minObjectSize}
              value={draft.minObjectSize}
              onChange={(minObjectSize) => update({ minObjectSize })}
              mono
            />
            <NumberField
              id="wp-reply-max"
              label={t("settings.replyBodyMaxSizeKb")}
              range={WEBPROXY_RANGES.replyBodyMaxSize}
              value={draft.replyBodyMaxSize}
              onChange={(replyBodyMaxSize) => update({ replyBodyMaxSize })}
              mono
            />
            <div className="space-y-2">
              <Label htmlFor="wp-append">{t("content.appendDomain")}</Label>
              <Input
                id="wp-append"
                value={draft.appendDomain}
                onChange={(e) => update({ appendDomain: e.target.value })}
                placeholder=".example.com"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="wp-disable-log"
              checked={draft.disableAccessLog}
              onCheckedChange={(c) => update({ disableAccessLog: c === true })}
            />
            <Label htmlFor="wp-disable-log" className="cursor-pointer">{t("settings.disableAccessLog")}</Label>
          </div>

          <MultiValueInput
            label={t("content.safePorts")}
            values={draft.safePorts}
            onChange={(safePorts) => update({ safePorts })}
            draft={pending.safePorts}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, safePorts: text })))}
            placeholder={t("settings.safePortsPlaceholder")}
            disabled={loading}
          />
          <MultiValueInput
            label={t("content.sslSafePorts")}
            values={draft.sslSafePorts}
            onChange={(sslSafePorts) => update({ sslSafePorts })}
            draft={pending.sslSafePorts}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, sslSafePorts: text })))}
            placeholder={t("settings.sslSafePortsPlaceholder")}
            disabled={loading}
          />
          <MultiValueInput
            label={t("content.blockedDomains")}
            values={draft.domainBlock}
            onChange={(domainBlock) => update({ domainBlock })}
            draft={pending.domainBlock}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, domainBlock: text })))}
            placeholder={t("settings.blockedDomainsPlaceholder")}
            disabled={loading}
          />
          <MultiValueInput
            label={t("content.noncachedDomains")}
            values={draft.domainNoncache}
            onChange={(domainNoncache) => update({ domainNoncache })}
            draft={pending.domainNoncache}
            onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, domainNoncache: text })))}
            placeholder={t("settings.noncachedDomainsPlaceholder")}
            disabled={loading}
          />

          {/* The lab takes only the served MIME list; ValueChecks keeps a loaded type missing from it so it can be removed. */}
          <div className="max-h-60 overflow-y-auto rounded-md border border-border p-3">
            <ValueChecks
              id="wp-mime"
              label={t("content.blockedMimeTypes")}
              values={caps.options.reply_block_mime}
              selected={draft.replyBlockMime}
              onChange={(replyBlockMime) => update({ replyBlockMime })}
              disabled={loading}
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : t("settings.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
