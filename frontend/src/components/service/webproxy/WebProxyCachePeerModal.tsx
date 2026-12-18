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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import type { CachePeer, WebProxyCapabilities } from "@/lib/api/webproxy";
import {
  WEBPROXY_RANGES,
  cachePeerDraft,
  cachePeerFromDraft,
  cachePeerProblem,
  type CachePeerDraft,
  type CachePeerField,
} from "@/lib/api/webproxy-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  peer: CachePeer | null;
  /** The configured peer names (Add refuses a taken one). */
  existingNames: string[];
  caps: WebProxyCapabilities;
  onSubmit: (peer: CachePeer) => Promise<void>;
}

export function WebProxyCachePeerModal({ open, onOpenChange, peer, existingNames, caps, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const isEdit = !!peer;
  const [draft, setDraft] = useState<CachePeerDraft>(() => cachePeerDraft(peer));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<CachePeerDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const fieldLabels: Record<CachePeerField, string> = {
    name: t("peer.name"),
    address: t("peer.addressHostname"),
    httpPort: t("content.httpPort"),
    icpPort: t("content.icpPort"),
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = cachePeerProblem(draft, existingNames, isEdit);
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
      await onSubmit(cachePeerFromDraft(draft));
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("peer.editTitle") : t("peer.addTitle")}</DialogTitle>
          <DialogDescription>{t("peer.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="cp-name">{t("peer.name")}</Label>
            <Input
              id="cp-name"
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="upstream-cache"
              disabled={isEdit}
              className={isEdit ? "bg-muted font-mono" : "font-mono"}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cp-address">{t("peer.addressHostname")}</Label>
            <Input
              id="cp-address"
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              placeholder={t("peer.addressPlaceholder")}
              className="font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="cp-type">{t("content.type")}</Label>
              <NamedListSelect
                id="cp-type"
                value={draft.type}
                names={caps.options.cache_peer_type}
                onValueChange={(type) => update({ type })}
                noneLabel={t("content.withDefault", { value: tc("shown.parent") })}
                disabled={loading}
              />
            </div>
            <NumberField
              id="cp-http"
              label={t("content.httpPort")}
              range={WEBPROXY_RANGES.cachePeerHttpPort}
              value={draft.httpPort}
              onChange={(httpPort) => update({ httpPort })}
              mono
            />
            <NumberField
              id="cp-icp"
              label={t("content.icpPort")}
              range={WEBPROXY_RANGES.cachePeerIcpPort}
              value={draft.icpPort}
              onChange={(icpPort) => update({ icpPort })}
              mono
            />
            <div className="space-y-2">
              <Label htmlFor="cp-options">{t("content.options")}</Label>
              {/* eslint-disable-next-line vymanager/no-untranslated-text -- example value */}
              <Input id="cp-options" value={draft.options} onChange={(e) => update({ options: e.target.value })} placeholder="no-query default" className="font-mono" />
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : isEdit ? tc("saveChanges") : t("content.addPeer")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
