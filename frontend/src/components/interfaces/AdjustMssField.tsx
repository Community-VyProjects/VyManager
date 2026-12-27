"use client";

import { useTranslations } from "next-intl";

import { KeywordValueField } from "@/components/interfaces/KeywordValueField";
import { ADJUST_MSS_RANGE, CLAMP_MSS_TO_PMTU } from "@/lib/validators/adjust-mss";

interface AdjustMssFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
}

/** `ip adjust-mss` / `ipv6 adjust-mss` on every interface dialog: unset, `clamp-mss-to-pmtu`, or a number. */
export function AdjustMssField({ id, value, onChange, compact }: AdjustMssFieldProps) {
  const t = useTranslations("interfaces");
  const tc = useTranslations("common");
  return (
    <KeywordValueField
      id={id}
      label={t("adjustMss.label")}
      keyword={CLAMP_MSS_TO_PMTU}
      labels={{ none: tc("none"), keyword: t("adjustMss.clamp"), custom: t("adjustMss.custom") }}
      placeholder={tc("rangePlaceholder", { min: ADJUST_MSS_RANGE.min, max: ADJUST_MSS_RANGE.max })}
      value={value}
      onChange={onChange}
      compact={compact}
      inputMode="numeric"
    />
  );
}
