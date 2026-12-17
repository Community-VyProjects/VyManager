"use client";

import { useState, type FormEvent } from "react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dnsForwardingService,
  type DNSForwardingCapabilities,
  type ZoneCache,
} from "@/lib/api/dns-forwarding";
import {
  zoneCacheDraftFromConfig,
  zoneCacheProblem,
  type ZoneCacheDraft,
  type ZoneCacheSource,
} from "@/lib/api/dns-forwarding-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField } from "@/components/ui/number-field";
import { useProblemText } from "./DNSForwardingFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored zone cache being edited; null adds one. */
  zoneCache: ZoneCache | null;
  /** Every configured zone-cache zone (Add may not reuse one). */
  existingZones: string[];
  capabilities: DNSForwardingCapabilities;
  onSuccess: () => void;
}

export function DNSForwardingZoneCacheModal({
  open,
  onOpenChange,
  zoneCache,
  existingZones,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = zoneCache !== null;
  const [draft, setDraft] = useState<ZoneCacheDraft>(() => zoneCacheDraftFromConfig(zoneCache));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ranges, values } = capabilities;

  const update = (patch: Partial<ZoneCacheDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = zoneCacheProblem(zoneCache, draft, existingZones, ranges);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsForwardingService.saveZoneCache(zoneCache, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("zoneCache.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("zoneCache.editTitle") : t("content.addZoneCache")}</DialogTitle>
          <DialogDescription>{t("zoneCache.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="dnsf-zc-zone">{t("labels.zone")}</Label>
            <Input
              id="dnsf-zc-zone"
              value={draft.zone}
              onChange={(e) => update({ zone: e.target.value })}
              disabled={isEdit}
              className="font-mono"
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="dnsf-zc-source">{t("labels.source")}</Label>
              <Select value={draft.source} onValueChange={(v) => update({ source: v as ZoneCacheSource })}>
                <SelectTrigger id="dnsf-zc-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="url">{t("labels.url")}</SelectItem>
                  <SelectItem value="axfr">{t("zoneCache.axfr")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {draft.source === "url" ? (
              <div className="col-span-2 space-y-2">
                <Label htmlFor="dnsf-zc-url">{t("labels.url")}</Label>
                <Input
                  id="dnsf-zc-url"
                  value={draft.url}
                  onChange={(e) => update({ url: e.target.value })}
                  className="font-mono"
                />
              </div>
            ) : (
              <div className="col-span-2 space-y-2">
                <Label htmlFor="dnsf-zc-axfr">{t("labels.axfr")}</Label>
                <Input
                  id="dnsf-zc-axfr"
                  value={draft.axfr}
                  onChange={(e) => update({ axfr: e.target.value })}
                  className="font-mono"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="dnsf-zc-dnssec">{t("labels.dnssec")}</Label>
              <NamedListSelect
                id="dnsf-zc-dnssec"
                value={draft.dnssec}
                names={values.zone_cache_dnssec}
                onValueChange={(dnssec) => update({ dnssec })}
                noneLabel={tc("default")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dnsf-zc-zonemd">{t("labels.zonemd")}</Label>
              <NamedListSelect
                id="dnsf-zc-zonemd"
                value={draft.zonemd}
                names={values.zone_cache_zonemd}
                onValueChange={(zonemd) => update({ zonemd })}
                noneLabel={tc("default")}
              />
            </div>
            <NumberField
              mono
              id="dnsf-zc-max-size"
              label={t("labels.maxZoneSize")}
              value={draft.maxZoneSize}
              onChange={(maxZoneSize) => update({ maxZoneSize })}
              range={ranges.zone_cache_max_zone_size}
            />
            <NumberField
              mono
              id="dnsf-zc-refresh"
              label={t("labels.refreshInterval")}
              value={draft.refreshInterval}
              onChange={(refreshInterval) => update({ refreshInterval })}
              range={ranges.zone_cache_refresh_interval}
            />
            <NumberField
              mono
              id="dnsf-zc-retry"
              label={t("labels.retryInterval")}
              value={draft.retryInterval}
              onChange={(retryInterval) => update({ retryInterval })}
              range={ranges.zone_cache_retry_interval}
            />
            <NumberField
              mono
              id="dnsf-zc-timeout"
              label={t("labels.zoneTimeout")}
              value={draft.timeout}
              onChange={(timeout) => update({ timeout })}
              range={ranges.zone_cache_timeout}
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="dnsf-zc-reload"
              checked={draft.refreshOnReload}
              onCheckedChange={(c) => update({ refreshOnReload: c === true })}
            />
            <Label htmlFor="dnsf-zc-reload" className="cursor-pointer">{t("labels.refreshOnReload")}</Label>
          </div>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("content.addZoneCache")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
