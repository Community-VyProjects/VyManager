"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { keywordValueMode, type KeywordValueMode } from "@/lib/keyword-value-mode";

interface KeywordValueFieldProps {
  id: string;
  label: string;
  /** The leaf's keyword the middle item sets. */
  keyword: string;
  /** Item labels: unset, the keyword, a typed value (also the value input's aria-label). */
  labels: Record<KeywordValueMode, string>;
  /** Placeholder of the value input. */
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
  /** Extra classes of the value input (`font-mono` for a hex value). */
  inputClassName?: string;
  /** `numeric` when the typed value is a number. */
  inputMode?: "numeric";
}

/**
 * A leaf that takes one keyword or a typed value: unset, the keyword, or custom. The dialogs that
 * render it remount per open, so the custom flag is seeded from the loaded value once.
 */
export function KeywordValueField({
  id,
  label,
  keyword,
  labels,
  placeholder,
  value,
  onChange,
  compact,
  inputClassName,
  inputMode,
}: KeywordValueFieldProps) {
  // "Custom" with a still-empty value would read back as "none" without this.
  const [custom, setCustom] = useState(() => keywordValueMode(value, keyword) === "custom");
  const mode: KeywordValueMode = custom ? "custom" : keywordValueMode(value, keyword);
  const size = compact ? "h-8 text-sm" : "";
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className={compact ? "text-xs" : undefined}>{label}</Label>
      <Select
        value={mode}
        onValueChange={(v) => {
          setCustom(v === "custom");
          onChange(v === "keyword" ? keyword : "");
        }}
      >
        <SelectTrigger id={id} className={size || undefined}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{labels.none}</SelectItem>
          <SelectItem value="keyword">{labels.keyword}</SelectItem>
          <SelectItem value="custom">{labels.custom}</SelectItem>
        </SelectContent>
      </Select>
      {mode === "custom" && (
        <Input
          id={`${id}Value`}
          aria-label={labels.custom}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={[size, inputClassName].filter(Boolean).join(" ") || undefined}
          inputMode={inputMode}
        />
      )}
    </div>
  );
}
