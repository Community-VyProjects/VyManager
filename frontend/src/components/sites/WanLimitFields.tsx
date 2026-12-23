"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import {
  sessionService,
  type RouterAccessWan,
  type RouterAccessWanLimit,
  type RouterAccessWanPreview,
} from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import {
  failureText,
  wanAddressProblem,
  wanComplete,
  wanLimitOf,
  type RouterAccessReasonKey,
  type WanDraft,
} from "./router-access";

/** The wait after the last keystroke before the router is asked. */
const PREVIEW_DELAY_MS = 400;

interface PreviewAnswer {
  /** The choice it answers. */
  key: string;
  preview: RouterAccessWanPreview | null;
  error: string | null;
}

export interface WanPreview {
  /** What the choice on screen would send; null while it is not known. */
  preview: RouterAccessWanPreview | null;
  error: string | null;
  /** The limit that can be applied: its commands are on screen. */
  limit: RouterAccessWanLimit | null;
}

/**
 * The commands of the WAN limit being filled in, asked again whenever the choice or the plan
 * (`request`) changes. `draft` is null while the limit is not picked.
 */
export function useWanPreview(instanceId: string, draft: WanDraft | null, request: number): WanPreview {
  const t = useTranslations("sites");
  const [answer, setAnswer] = useState<PreviewAnswer | null>(null);
  const limit = draft && wanLimitOf(draft);
  const asked = limit && wanComplete(limit) ? JSON.stringify(limit) : null;
  const key = asked && `${request} ${asked}`;

  useEffect(() => {
    if (asked === null || key === null) return;
    let stale = false;
    const timer = setTimeout(() => {
      sessionService
        .previewWanLimit(instanceId, JSON.parse(asked) as RouterAccessWanLimit)
        .then((preview) => {
          if (!stale) setAnswer({ key, preview, error: null });
        })
        .catch((err: unknown) => {
          if (!stale) setAnswer({ key, preview: null, error: answeredMessage(err, t("routerAccess.wan.previewFailed")) });
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [instanceId, asked, key, t]);

  const current = key !== null && answer?.key === key ? answer : null;
  const preview = current?.preview ?? null;
  return { preview, error: current?.error ?? null, limit: preview && preview.reason === null ? limit : null };
}

interface WanLimitFieldsProps {
  offer: RouterAccessWan;
  draft: WanDraft;
  /** Changes these fields of the draft and keeps the others as they are by then: adding an address changes two in turn. */
  onEdit: (fields: Partial<WanDraft>) => void;
  shown: WanPreview;
  reasonText: (key: RouterAccessReasonKey) => string;
  disabled: boolean;
}

/** The WAN interface, the addresses that keep access, and the commands this choice sends. */
export function WanLimitFields({ offer, draft, onEdit, shown, reasonText, disabled }: WanLimitFieldsProps) {
  const t = useTranslations("sites");
  const id = useId();
  const invalid = wanAddressProblem(wanLimitOf(draft));
  const { preview } = shown;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor={`${id}-interface`}>{t("routerAccess.wan.interface")}</Label>
        <InterfaceSelect
          id={`${id}-interface`}
          className="w-full"
          value={draft.interface}
          onValueChange={(name) => onEdit({ interface: name })}
          interfaces={offer.interfaces}
          disabled={disabled}
        />
      </div>
      <MultiValueInput
        id={`${id}-addresses`}
        label={t("routerAccess.wan.addresses")}
        values={draft.addresses}
        onChange={(addresses) => onEdit({ addresses })}
        draft={draft.typed}
        onDraftChange={(typed) => onEdit({ typed })}
        disabled={disabled}
      />
      <FormErrorLine message={invalid === null ? null : t("routerAccess.wan.addressInvalid", { value: invalid })} />
      <p className="text-sm text-muted-foreground">{t("routerAccess.wan.addressChange")}</p>
      <FormErrorLine message={shown.error ?? (preview?.reason ? failureText(preview, reasonText) : null)} />
      {preview?.reason === null && preview.commands.length === 0 && (
        <Badge variant="outline">{t("routerAccess.alreadyInPlace")}</Badge>
      )}
      {preview !== null && preview.commands.length > 0 && (
        <pre className="rounded bg-muted p-2 text-xs font-mono whitespace-pre-wrap break-all">
          {preview.commands.join("\n")}
        </pre>
      )}
    </div>
  );
}
