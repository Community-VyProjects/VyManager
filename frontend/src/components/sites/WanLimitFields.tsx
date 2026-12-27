"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalAddress } from "@/lib/validators/ip-address";
import { sessionService, type RouterAccessPlan, type RouterAccessWan, type RouterAccessWanLimit } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import {
  failureText,
  wanAddressProblem,
  wanAsked,
  wanPreviewOf,
  type RouterAccessReasonKey,
  type WanAnswer,
  type WanDraft,
  type WanPreview,
} from "./router-access";

/** The wait after the last keystroke before the router is asked. */
const PREVIEW_DELAY_MS = 400;

/**
 * The commands of the WAN limit being filled in, asked again whenever the choice or the plan
 * changes, and by `retry` after a call that failed. `draft` is null while the limit is not picked.
 */
export function useWanPreview(
  instanceId: string,
  plan: RouterAccessPlan | null,
  draft: WanDraft | null,
): WanPreview & { retry: () => void } {
  const t = useTranslations("sites");
  const [answer, setAnswer] = useState<WanAnswer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const asked = wanAsked(draft);

  useEffect(() => {
    if (plan === null || asked === null) return;
    let stale = false;
    const timer = setTimeout(() => {
      sessionService
        .previewWanLimit(instanceId, JSON.parse(asked) as RouterAccessWanLimit)
        .then((preview) => {
          if (!stale) setAnswer({ plan, asked, preview, error: null });
        })
        .catch((err: unknown) => {
          if (stale) return;
          setAnswer({ plan, asked, preview: null, error: answeredMessage(err, t("routerAccess.wan.previewFailed")) });
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [instanceId, plan, asked, attempt, t]);

  const retry = () => {
    setAnswer(null);
    setAttempt((count) => count + 1);
  };
  return { ...wanPreviewOf(plan, asked, answer), retry };
}

interface WanLimitFieldsProps {
  offer: RouterAccessWan;
  draft: WanDraft;
  /** Changes these fields of the draft and keeps the others as they are by then: adding an address changes two in turn. */
  onEdit: (fields: Partial<WanDraft>) => void;
  shown: WanPreview;
  /** Asks the router again after a call that failed. */
  onRetry: () => void;
  reasonText: (key: RouterAccessReasonKey) => string;
  disabled: boolean;
}

/** The WAN interface, the addresses that keep access, and the commands this choice sends. */
export function WanLimitFields({ offer, draft, onEdit, shown, onRetry, reasonText, disabled }: WanLimitFieldsProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const id = useId();
  // The add box's text as it was when the user last left the box.
  const [leftWith, setLeftWith] = useState("");
  const invalid = wanAddressProblem(draft, leftWith === draft.typed);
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
      <div onBlur={() => setLeftWith(draft.typed)}>
        <MultiValueInput
          id={`${id}-addresses`}
          label={t("routerAccess.wan.addresses")}
          values={draft.addresses}
          onChange={(addresses) => onEdit({ addresses })}
          draft={draft.typed}
          onDraftChange={(typed) => onEdit({ typed })}
          compareKey={canonicalAddress}
          disabled={disabled}
        />
      </div>
      <FormErrorLine message={invalid === null ? null : t("routerAccess.wan.addressInvalid", { value: invalid })} />
      <p className="text-sm text-muted-foreground">{t("routerAccess.wan.addressChange")}</p>
      {shown.loading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      <FormErrorLine message={shown.error ?? (preview?.reason ? failureText(preview, reasonText) : null)} />
      {(shown.error !== null || preview?.reason) && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} disabled={disabled}>
          {tc("retry")}
        </Button>
      )}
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
