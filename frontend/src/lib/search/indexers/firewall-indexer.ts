import { apiClient } from "@/lib/api/client";
import { FeatureGroup } from "@/lib/api/user-management";
import { firewallService, type FirewallConfigResponse, type FirewallFamily } from "@/lib/api/firewall-family";
import { nodeValue } from "@/lib/api/firewall-rule-save-ops";
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import { allFirewallGroups, isDynamicGroup } from "@/lib/api/firewall-groups-save-ops";
import type { GroupType } from "@/lib/api/types/firewall-groups";
import { firewallZonesService } from "@/lib/api/firewall-zones";
import { bridgeFirewallService } from "@/lib/api/firewall-bridge";
import { Shield } from "lucide-react";
import { buildHref, buildLocalized, createSearchResult, safeIndex } from "../utils";
import type { SearchIndexer, SearchResult } from "../types";
import type { SearchI18n } from "../i18n";

const FEATURE = "Firewall";

function indexFamilyRules(
  family: FirewallFamily,
  config: FirewallConfigResponse,
  i18n: SearchI18n
): SearchResult[] {
  const results: SearchResult[] = [];
  const firewall = i18n.nav(FEATURE);
  const familyLabel = family === "ipv4" ? "IPv4" : "IPv6";
  // Base chain names are VyOS keywords and stay English
  for (const chain of config.base_chains) {
    const key = chain.name;
    const words = key.replace("_", " ");
    const label = words[0].toUpperCase() + words.slice(1);
    chain.rules.forEach((rule) => {
      const title = nodeValue(rule.nodes, "description") || i18n.t("rule", { number: String(rule.rule_number) });
      const action = nodeValue(rule.nodes, "action") || i18n.t("firewall.actionFallback");
      results.push(
        createSearchResult({
          id: `fw-${family}-${key}-${rule.rule_number}`,
          title,
          subtitle: `${firewall} · ${familyLabel} · ${label}`,
          description: `${i18n.t("firewall.chainRuleDescription", { chain: label, action })}${nodeValue(rule.nodes, "protocol") ? ` · ${nodeValue(rule.nodes, "protocol")}` : ""}`,
          kind: "firewall-rule",
          feature: FEATURE,
          subcategory: `${i18n.nav("Policies")} · ${familyLabel} · ${label}`,
          href: buildHref("/firewall/policies", { section: family, chain: key }),
          icon: Shield,
          keywords: [label, family, "policy", String(rule.rule_number), nodeValue(rule.nodes, "action")],
          data: { chain: key, rule },
        })
      );
    });
  }

  const customChain = i18n.label("Custom Chain");
  const customChains = i18n.label("Custom Chains");
  for (const chain of config.custom_chains) {
    results.push(
      createSearchResult({
        id: `fw-${family}-custom-chain-${chain.name}`,
        title: chain.name,
        subtitle: `${firewall} · ${familyLabel} · ${customChain}`,
        description:
          chain.description ||
          i18n.t("firewall.customChainDescription", { count: String(chain.rules.length) }),
        kind: "firewall-chain",
        feature: FEATURE,
        subcategory: `${i18n.nav("Policies")} · ${familyLabel} · ${customChains}`,
        href: buildHref("/firewall/policies", { section: family, chain: chain.name, custom: "1" }),
        icon: Shield,
        keywords: [i18n.label("custom chain"), family, chain.default_action ?? ""],
        data: chain,
      })
    );

    chain.rules.forEach((rule) => {
      const title = nodeValue(rule.nodes, "description") || i18n.t("rule", { number: String(rule.rule_number) });
      results.push(
        createSearchResult({
          id: `fw-${family}-custom-rule-${chain.name}-${rule.rule_number}`,
          title,
          subtitle: `${firewall} · ${familyLabel} · ${customChain} · ${chain.name}`,
          description: i18n.t("firewall.customRuleDescription", {
            chain: chain.name,
            action: nodeValue(rule.nodes, "action") || i18n.t("firewall.actionFallback"),
          }),
          kind: "firewall-rule",
          feature: FEATURE,
          subcategory: `${i18n.nav("Policies")} · ${familyLabel} · ${customChains} · ${chain.name}`,
          href: buildHref("/firewall/policies", { section: family, chain: chain.name, custom: "1" }),
          icon: Shield,
          keywords: [i18n.label("custom chain"), family, chain.name, String(rule.rule_number)],
          data: { chain: chain.name, rule },
        })
      );
    });
  }

  return results;
}

/** English labels, translated through `searchIndex.labels`. */
const GROUP_LABELS: Record<GroupType, string> = {
  "address-group": "Address Group",
  "ipv6-address-group": "IPv6 Address Group",
  "network-group": "Network Group",
  "ipv6-network-group": "IPv6 Network Group",
  "port-group": "Port Group",
  "interface-group": "Interface Group",
  "mac-group": "MAC Group",
  "domain-group": "Domain Group",
  "remote-group": "Remote Group",
  "dynamic-address-group": "Dynamic Address Group",
  "dynamic-ipv6-address-group": "Dynamic IPv6 Address Group",
};

function indexGroups(
  config: Awaited<ReturnType<typeof firewallGroupsService.getConfig>>,
  i18n: SearchI18n
): SearchResult[] {
  return allFirewallGroups(config).map((group) => {
    const label = i18n.label(GROUP_LABELS[group.type]);
    // Firewall rules fill a dynamic group on the router, so the config has no members to count.
    const fallback = isDynamicGroup(group.type)
      ? label
      : i18n.t("firewall.groupDescription", { group: label, count: String(group.members.length) });
    return createSearchResult({
      id: `fw-group-${group.type}-${group.name}`,
      title: group.name,
      subtitle: `${i18n.nav(FEATURE)} · ${label}`,
      description: group.description || fallback,
      kind: "firewall-group",
      feature: FEATURE,
      subcategory: `${i18n.nav("Groups")} · ${label}`,
      href: "/firewall/groups",
      icon: Shield,
      keywords: [label, group.type, ...group.members],
      data: group,
    });
  });
}

function indexZones(
  config: Awaited<ReturnType<typeof firewallZonesService.getConfig>>,
  i18n: SearchI18n
): SearchResult[] {
  return config.zones.map((zone) => {
    const members = [...zone.interfaces, ...zone.vrfs];
    return createSearchResult({
      id: `fw-zone-${zone.name}`,
      title: zone.name,
      subtitle: `${i18n.nav(FEATURE)} · ${i18n.label("Zone")}`,
      description:
        zone.description ||
        i18n.t("firewall.zoneDescription", { count: String(members.length) }),
      kind: "firewall-zone",
      feature: FEATURE,
      subcategory: i18n.nav("Zones"),
      href: "/firewall/zones",
      icon: Shield,
      keywords: [i18n.label("zone"), zone.default_action ?? "", ...members],
      data: zone,
    });
  });
}

function indexBridge(
  config: Awaited<ReturnType<typeof bridgeFirewallService.getConfig>>,
  i18n: SearchI18n
): SearchResult[] {
  const firewall = i18n.nav(FEATURE);
  const bridge = i18n.nav("Bridge");
  const allChains = [...config.chains, ...config.custom_chains];
  return allChains.flatMap((chain) => {
    const isCustom = config.custom_chains.some((c) => c.name === chain.name);
    return [
      createSearchResult({
        id: `fw-bridge-chain-${chain.name}`,
        title: chain.name,
        subtitle: `${firewall} · ${bridge} · ${i18n.label(isCustom ? "Custom Chain" : "Chain")}`,
        description:
          chain.description ||
          i18n.t("firewall.bridgeChainDescription", { count: String(chain.rule_count) }),
        kind: "bridge-chain",
        feature: FEATURE,
        subcategory: bridge,
        href: "/firewall/bridge",
        icon: Shield,
        keywords: [i18n.label("bridge"), chain.name],
        data: chain,
      }),
      ...chain.rules.map((rule) =>
        createSearchResult({
          id: `fw-bridge-rule-${chain.name}-${rule.rule_number}`,
          title: rule.description || i18n.t("rule", { number: String(rule.rule_number) }),
          subtitle: `${bridge} · ${chain.name}`,
          description: i18n.t("firewall.bridgeRuleDescription", { action: rule.action ?? "" }),
          kind: "firewall-rule",
          feature: FEATURE,
          subcategory: `${bridge} · ${chain.name}`,
          href: "/firewall/bridge",
          icon: Shield,
          data: { chain: chain.name, rule },
        })
      ),
    ];
  });
}

export const firewallIndexer: SearchIndexer = {
  id: "firewall",
  index: async (i18n, canRead) => {
    const family = (which: FirewallFamily) =>
      safeIndex(`firewall-${which}`, canRead(FeatureGroup.FIREWALL_POLICIES), async () => {
        const config = await apiClient.whenFree(() => firewallService(which).getConfig());
        return buildLocalized(i18n, (l) => indexFamilyRules(which, config, l));
      });
    const [ipv4, ipv6, groups, zones, bridge] = await Promise.all([
      family("ipv4"),
      family("ipv6"),
      safeIndex("firewall-groups", canRead(FeatureGroup.FIREWALL_GROUPS), async () => {
        const config = await apiClient.whenFree(() => firewallGroupsService.getConfig());
        return buildLocalized(i18n, (l) => indexGroups(config, l));
      }),
      safeIndex("firewall-zones", canRead(FeatureGroup.FIREWALL_ZONES), async () => {
        const config = await apiClient.whenFree(() => firewallZonesService.getConfig());
        return buildLocalized(i18n, (l) => indexZones(config, l));
      }),
      safeIndex("firewall-bridge", canRead(FeatureGroup.FIREWALL_BRIDGE), async () => {
        const config = await apiClient.whenFree(() => bridgeFirewallService.getConfig());
        return buildLocalized(i18n, (l) => indexBridge(config, l));
      }),
    ]);

    return [...ipv4, ...ipv6, ...groups, ...zones, ...bridge];
  },
};
