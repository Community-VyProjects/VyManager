"use client";

import { NATRuleDialog } from "./NATRuleDialog";
import { natService, type NATCapabilities, type DestinationNATRule } from "@/lib/api/nat";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";

interface DestinationNATModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing?: DestinationNATRule | null;
  /** The number a new rule gets; null when none is free. */
  ruleNumber: number | null;
  capabilities: NATCapabilities | null;
  groups: GroupsConfigResponse | null;
  onSuccess: () => void;
  fqdnSupported: boolean;
}

/** Create (no `existing`) or edit a destination NAT rule. */
export function DestinationNATModal({ open, onOpenChange, existing, ruleNumber, capabilities, groups, onSuccess, fqdnSupported }: DestinationNATModalProps) {
  const original = existing ?? null;
  return (
    <NATRuleDialog
      kind="destination"
      open={open}
      onOpenChange={onOpenChange}
      existing={original}
      ruleNumber={ruleNumber}
      capabilities={capabilities}
      groups={groups}
      fqdnSupported={fqdnSupported}
      save={(fields, number) => natService.saveDestinationRule(original, number, fields, { fqdnSupported })}
      onSuccess={onSuccess}
    />
  );
}
