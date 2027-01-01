"use client";

import { useTranslations } from "next-intl";

import { KeywordValueField } from "@/components/interfaces/KeywordValueField";
import { keywordOptions } from "@/lib/keyword-options";
import { CLAMP_MSS_TO_PMTU } from "@/lib/validators/adjust-mss";
import type { NumberRange } from "@/lib/validators/number-range";

interface AdjustMssFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
  /** The bounds and keywords the type's capabilities serve; undefined until they load. */
  range: NumberRange | undefined;
  keywords: readonly string[] | undefined;
  disabled?: boolean;
}

/** `ip adjust-mss` / `ipv6 adjust-mss` on every interface dialog: unset, `clamp-mss-to-pmtu`, or a number. */
export function AdjustMssField({
  id,
  value,
  onChange,
  compact,
  range,
  keywords = [],
  disabled,
}: AdjustMssFieldProps) {
  const t = useTranslations("interfaces");
  const tc = useTranslations("common");
  return (
    <KeywordValueField
      id={id}
      label={t("adjustMss.label")}
      keywords={keywordOptions(keywords, { [CLAMP_MSS_TO_PMTU]: t("adjustMss.clamp") })}
      labels={{ none: tc("none"), custom: t("adjustMss.custom") }}
      placeholder={range && tc("rangePlaceholder", range)}
      value={value}
      onChange={onChange}
      compact={compact}
      inputMode="numeric"
      disabled={disabled}
    />
  );
}
