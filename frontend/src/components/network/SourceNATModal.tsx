"use client";

import { NATRuleDialog } from "./NATRuleDialog";
import { natService, type NATCapabilities, type SourceNATRule } from "@/lib/api/nat";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";

interface SourceNATModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing?: SourceNATRule | null;
  /** The number a new rule gets; null when none is free. */
  ruleNumber: number | null;
  capabilities: NATCapabilities | null;
  groups: GroupsConfigResponse | null;
  onSuccess: () => void;
  fqdnSupported: boolean;
}

/** Create (no `existing`) or edit a source NAT rule. */
export function SourceNATModal({ open, onOpenChange, existing, ruleNumber, capabilities, groups, onSuccess, fqdnSupported }: SourceNATModalProps) {
  const original = existing ?? null;
  return (
    <NATRuleDialog
      kind="source"
      open={open}
      onOpenChange={onOpenChange}
      existing={original}
      ruleNumber={ruleNumber}
      capabilities={capabilities}
      groups={groups}
      fqdnSupported={fqdnSupported}
      save={(fields, number) => natService.saveSourceRule(original, number, fields, { fqdnSupported })}
      onSuccess={onSuccess}
    />
  );
}
