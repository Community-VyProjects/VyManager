"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckboxGroup } from "@/components/ui/checkbox-group";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { withNegation } from "@/components/firewall/firewall-rule-form";
import { usePickLists } from "@/hooks/usePickLists";
import { allFirewallGroups } from "@/lib/api/firewall-groups-save-ops";
import { groupNames } from "@/lib/api/firewall-rule-save-ops";
import type { ConntrackRuleValues } from "@/lib/api/system-save-ops";
import { splitNegation } from "@/lib/validators/firewall-values";
import { toggledTcpFlags } from "./log-flow-form";

const PICKS = ["firewallGroups"] as const;
const SIDES = [
  { side: "source", field: "sourceGroups" },
  { side: "destination", field: "destinationGroups" },
] as const;

type IgnoreMatch = Pick<ConntrackRuleValues, "sourceGroups" | "destinationGroups" | "tcpFlags">;

interface Props {
  family: string;
  draft: IgnoreMatch;
  /** The groups the rule was loaded with; null for a new rule. */
  loaded: IgnoreMatch | null;
  onChange: (next: Partial<IgnoreMatch>) => void;
  /** Group leaves a rule of each family can match by (capabilities `conntrack.ignore_groups`). */
  ignoreGroups: Record<string, string[]>;
  tcpFlags: string[];
}

/** The firewall groups and TCP flags a conntrack ignore rule matches. */
export function ConntrackIgnoreMatchFields({ family, draft, loaded, onChange, ignoreGroups, tcpFlags }: Props) {
  const t = useTranslations("systemConntrack");
  const tr = useTranslations("firewallRuleModal");
  const { lists: { firewallGroups }, error: groupsError } = usePickLists(PICKS);
  const groups = firewallGroups ? allFirewallGroups(firewallGroups) : [];
  const listed = ignoreGroups[family] ?? [];
  const labels: Record<string, string> = {
    "address-group": tr("nodes.side_group_address-group"),
    "network-group": tr("nodes.side_group_network-group"),
    "domain-group": tr("nodes.side_group_domain-group"),
    "port-group": tr("nodes.side_group_port-group"),
    "mac-group": tr("nodes.side_group_mac-group"),
  };

  return (
    <>
      <FormErrorLine message={groupsError} />
      <div className="grid grid-cols-2 gap-3">
        {SIDES.map(({ side, field }) => {
          const values = draft[field];
          // A stored leaf the family does not match by stays shown, only to be removed.
          const stored = Object.keys(loaded?.[field] ?? {}).filter((group) => !listed.includes(group));
          return (
            <div key={side} role="group" aria-labelledby={`ct-rule-${side}-groups`} className="space-y-3">
              <p id={`ct-rule-${side}-groups`} className="text-xs font-semibold">{t(side)}</p>
              {[...listed, ...stored].map((group) => {
                const id = `ct-rule-${side}-${group}`;
                const matchable = listed.includes(group);
                const { negated, value } = splitNegation(values[group] ?? "");
                const set = (name: string) => onChange({ [field]: { ...values, [group]: name } });
                return (
                  <div key={group} className="space-y-1">
                    <Label htmlFor={id} className="text-xs">{labels[group] ?? group}</Label>
                    <NamedListSelect
                      id={id}
                      value={value}
                      names={matchable ? groupNames(groups, group, family === "ipv6" ? "ipv6" : "ipv4") : []}
                      onValueChange={(name) => set(name && withNegation(name, negated))}
                    />
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`${id}-invert`}
                        aria-label={tr("form.invertField", { field: `${t(side)} ${labels[group] ?? group}` })}
                        checked={negated}
                        disabled={!value || !matchable}
                        onCheckedChange={(checked) => set(withNegation(value, checked === true))}
                      />
                      <Label htmlFor={`${id}-invert`} className="text-xs font-normal text-muted-foreground">{tr("form.invert")}</Label>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="space-y-2">
        <p id="ct-rule-tcp-flags" className="text-xs font-medium">{tr("nodes.tcp_flags")}</p>
        <CheckboxGroup
          labelledBy="ct-rule-tcp-flags"
          idPrefix="ct-rule-tcp-flag"
          options={tcpFlags.flatMap((flag) => [flag, `not ${flag}`])}
          selected={draft.tcpFlags}
          onChange={(next) => onChange({ tcpFlags: toggledTcpFlags(draft.tcpFlags, next) })}
        />
      </div>
    </>
  );
}
