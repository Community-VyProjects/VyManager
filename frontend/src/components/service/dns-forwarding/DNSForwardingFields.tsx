"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DNSForwardingRange } from "@/lib/api/dns-forwarding";
import type { DNSForwardingProblem } from "@/lib/api/dns-forwarding-save-ops";

/** The translated text of a save-check problem. */
export function useProblemText(): (problem: DNSForwardingProblem) => string {
  const t = useTranslations("dnsForwarding");
  return (problem) =>
    t(`problems.${problem.key}`, {
      name: "",
      value: "",
      min: 0,
      max: 0,
      ...problem.values,
      label: problem.label ? t(`labels.${problem.label}`) : "",
    });
}

/** A numeric leaf as text (`inputMode="numeric"`), its placeholder the served range. */
export function NumberField({
  id,
  label,
  value,
  onChange,
  range,
  disabled = false,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  range: DNSForwardingRange | undefined;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("dnsForwarding");
  return (
    <div className={className ?? "space-y-2"}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={range ? t("range", { min: range.min, max: range.max }) : undefined}
        disabled={disabled}
        className="font-mono"
      />
    </div>
  );
}
