"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { FirewallFamily, RuleNodes } from "@/lib/api/firewall-family";
import { groupTypeOf, hasNode, nodeValue, type RuleSide } from "@/lib/api/firewall-rule-save-ops";
import type { FirewallGroup } from "@/lib/api/types/firewall-groups";
import { cn } from "@/lib/utils";
import { splitNegation } from "@/lib/validators/firewall-values";

const INVERTED = "bg-orange-500/10 text-orange-500 border-orange-500/20";
const PORT = "bg-blue-500/10 text-blue-500 border-blue-500/20";
const GEOIP = "bg-purple-500/10 text-purple-500 border-purple-500/20";

const ADDRESS_LEAVES = ["address", "address-mask", "mac-address", "mac-address-mask", "fqdn"];
const ADDRESS_GROUPS = [
  "address-group",
  "network-group",
  "domain-group",
  "mac-group",
  "remote-group",
  "dynamic-address-group",
];

interface RuleMatchProps {
  nodes: RuleNodes;
  side: RuleSide;
  family: FirewallFamily;
  groups: readonly FirewallGroup[];
}

function Listed({ badge, className, title, items, empty }: {
  badge: ReactNode;
  className?: string;
  title: string;
  items: readonly string[];
  empty: string;
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" tabIndex={0} className={cn("w-fit gap-1 text-xs cursor-help", className)}>
            {badge}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          <div className="max-w-xs">
            <p className="font-semibold text-xs mb-2">{title}</p>
            {items.length > 0 ? (
              <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                {items.map((item) => (
                  <code key={item} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">
                    {item}
                  </code>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{empty}</p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function GroupBadge({ name, leaf, family, groups, className, empty }: {
  name: string;
  leaf: string;
  family: FirewallFamily;
  groups: readonly FirewallGroup[];
  className?: string;
  empty: string;
}) {
  const t = useTranslations("firewallPolicies");
  const { negated, value } = splitNegation(name);
  // Two types can share a name, so the leaf's own type picks the group.
  const members = groups.find((group) => group.type === groupTypeOf(leaf, family) && group.name === value)?.members ?? [];
  return (
    <Listed
      badge={name}
      className={negated ? INVERTED : className}
      title={negated ? t("rule.not", { name: value }) : value}
      items={members}
      empty={empty}
    />
  );
}

/** What a rule matches as its source or destination, ports aside. */
export function RuleAddressMatch({ nodes, side, family, groups }: RuleMatchProps) {
  const t = useTranslations("firewallPolicies");
  const tc = useTranslations("common");
  const leaves = ADDRESS_LEAVES.filter((leaf) => hasNode(nodes, `${side} ${leaf}`));
  const listed = ADDRESS_GROUPS.filter((leaf) => hasNode(nodes, `${side} group ${leaf}`));
  const countries = (nodes[`${side} geoip country-code`] ?? []).map((code) => code.toUpperCase());
  const asns = nodes[`${side} geoip asn`] ?? [];
  const inverted = hasNode(nodes, `${side} geoip inverse-match`);
  const places = [...countries, ...asns.map((asn) => `AS${asn}`)];
  if (leaves.length + listed.length + places.length === 0) {
    return <span className="text-sm text-muted-foreground">{tc("shown.any")}</span>;
  }
  return (
    <div className="flex flex-col gap-1">
      {leaves.map((leaf) => (
        <code key={leaf} className="w-fit text-xs bg-muted/50 px-2 py-1 rounded font-mono">
          {nodeValue(nodes, `${side} ${leaf}`)}
        </code>
      ))}
      {listed.map((leaf) => (
        <GroupBadge
          key={leaf}
          name={nodeValue(nodes, `${side} group ${leaf}`)}
          leaf={leaf}
          family={family}
          groups={groups}
          empty={t("rule.noMembers")}
        />
      ))}
      {places.length > 0 && (
        <Listed
          badge={
            <>
              <Globe className="h-3 w-3" />
              {inverted && "!"}
              {places.length === 1 ? places[0] : t("rule.geoip", { count: places.length })}
            </>
          }
          className={inverted ? INVERTED : GEOIP}
          title={inverted ? t("rule.geoipExcluded") : t("rule.geoipMatched")}
          items={places}
          empty=""
        />
      )}
    </div>
  );
}

export function RulePortMatch({ nodes, side, family, groups }: RuleMatchProps) {
  const t = useTranslations("firewallPolicies");
  const tc = useTranslations("common");
  const port = nodeValue(nodes, `${side} port`);
  const group = nodeValue(nodes, `${side} group port-group`);
  if (port) return <code className={cn("text-xs px-2 py-1 rounded font-mono", PORT)}>{port}</code>;
  if (!group) return <span className="text-sm text-muted-foreground">{tc("shown.any")}</span>;
  return (
    <GroupBadge
      name={group}
      leaf="port-group"
      family={family}
      groups={groups}
      className={PORT}
      empty={t("rule.noPorts")}
    />
  );
}

const ACTION_STYLES: Record<string, string> = {
  accept: "bg-green-500/10 text-green-500 border-green-500/20",
  drop: "bg-red-500/10 text-red-500 border-red-500/20",
  reject: "bg-orange-500/10 text-orange-500 border-orange-500/20",
  jump: PORT,
};

/** A rule or default action, with the chain it jumps to. */
export function ActionBadge({ action, target }: { action: string; target?: string }) {
  if (!action) return <span className="text-sm text-muted-foreground">-</span>;
  return (
    <Badge variant="outline" className={cn("w-fit gap-1 text-xs", ACTION_STYLES[action])}>
      <span className="uppercase">{action}</span>
      {target && <span className="font-mono">{`→ ${target}`}</span>}
    </Badge>
  );
}
