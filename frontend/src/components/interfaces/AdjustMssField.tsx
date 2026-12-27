"use client";

import { useTranslations } from "next-intl";

import { KeywordValueField } from "@/components/interfaces/KeywordValueField";
import { ADJUST_MSS_RANGE, CLAMP_MSS_TO_PMTU } from "@/lib/validators/adjust-mss";
import type { NumberRange } from "@/lib/validators/number-range";

interface AdjustMssFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
  /** The bounds and keywords the type's capabilities serve; the shared ones for a type that serves none. */
  range?: NumberRange;
  keywords?: readonly string[];
  disabled?: boolean;
}

/** `ip adjust-mss` / `ipv6 adjust-mss` on every interface dialog: unset, `clamp-mss-to-pmtu`, or a number. */
export function AdjustMssField({
  id,
  value,
  onChange,
  compact,
  range = ADJUST_MSS_RANGE,
  keywords = [CLAMP_MSS_TO_PMTU],
  disabled,
}: AdjustMssFieldProps) {
  const t = useTranslations("interfaces");
  const tc = useTranslations("common");
  return (
    <KeywordValueField
      id={id}
      label={t("adjustMss.label")}
      keywords={keywords.map((k) => ({ value: k, label: k === CLAMP_MSS_TO_PMTU ? t("adjustMss.clamp") : k }))}
      labels={{ none: tc("none"), custom: t("adjustMss.custom") }}
      placeholder={tc("rangePlaceholder", { min: range.min, max: range.max })}
      value={value}
      onChange={onChange}
      compact={compact}
      inputMode="numeric"
      disabled={disabled}
    />
  );
}
