"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CLAMP_MSS_TO_PMTU, adjustMssMode, type AdjustMssMode } from "@/lib/validators/adjust-mss";

interface AdjustMssFieldProps {
  id: string;
  label: string;
  /** Item labels: unset, the clamp keyword, a typed number (also the number input's aria-label). */
  labels: Record<AdjustMssMode, string>;
  /** Placeholder of the number input (the range). */
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
  disabled?: boolean;
}

/**
 * `ip adjust-mss` / `ipv6 adjust-mss`: unset, `clamp-mss-to-pmtu`, or a number. The dialogs that
 * render it remount per open, so the custom flag is seeded from the loaded value once.
 */
export function AdjustMssField({ id, label, labels, placeholder, value, onChange, compact, disabled }: AdjustMssFieldProps) {
  // "Custom" with a still-empty value would read back as "none" without this.
  const [custom, setCustom] = useState(() => adjustMssMode(value) === "custom");
  const mode: AdjustMssMode = custom ? "custom" : adjustMssMode(value);
  const size = compact ? "h-8 text-sm" : undefined;
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className={compact ? "text-xs" : undefined}>{label}</Label>
      <Select
        value={mode}
        disabled={disabled}
        onValueChange={(v) => {
          setCustom(v === "custom");
          onChange(v === "keyword" ? CLAMP_MSS_TO_PMTU : "");
        }}
      >
        <SelectTrigger id={id} className={size}><SelectValue /></SelectTrigger>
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
          className={size}
          inputMode="numeric"
          disabled={disabled}
        />
      )}
    </div>
  );
}
