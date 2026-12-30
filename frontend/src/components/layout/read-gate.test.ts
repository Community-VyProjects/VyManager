import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// Every page that shows a router feature renders through ReadGate and decides nothing about access
// itself: no page keeps its own wait for the permissions, failed-read line or refusal.
const LOADING = "<AppLayout> <PageLoading /> </AppLayout>";
const LOADING_OR_FAILED = "<AppLayout> {loading ? <PageLoading /> : <PageLoadFailed message={error} onRetry={retry} />} </AppLayout>";

interface Gated {
  /** The directory under src/app. */
  dir: string;
  gate: string;
  screen: string;
  feature: string;
  /** The page's title in the menu (lib/navigation.ts): what the refusal names. */
  title: string;
  /** The screen also asks whether firewall groups are readable. */
  groups?: boolean;
  /** The statements of the effect that starts the screen's first load: nothing in front of them. */
  mount: string[];
  /** That effect's dependency list: it runs once per mount, not per render or per selection. */
  deps: string;
  /** The screen's helper through which the loader reads the config, when it does not call the service itself. */
  reads?: string;
  /** The condition of the screen's first-load view, and what it returns. */
  firstLoad: [string, string];
}

const GATED: Gated[] = [
  { dir: "firewall/groups", gate: "FirewallGroupsPage", screen: "FirewallGroupsScreen", feature: "FIREWALL_GROUPS", title: "Groups", mount: ["void loadData();"], deps: "[loadData]", reads: "applyConfig", firstLoad: ["loading", LOADING] },
  { dir: "network/nat", gate: "NATPageInner", screen: "NATScreen", feature: "NAT", title: "NAT", groups: true, mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/nat64", gate: "NAT64Page", screen: "NAT64Screen", feature: "NAT64", title: "NAT64", mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/nat66", gate: "NAT66PageInner", screen: "NAT66Screen", feature: "NAT66", title: "NAT66", groups: true, mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/vrf", gate: "VRFPage", screen: "VRFScreen", feature: "VRF", title: "VRF", mount: ["loadData();"], deps: "[loadData]", firstLoad: ["loading && !config", LOADING] },
  { dir: "pki", gate: "PKIPageInner", screen: "PKIScreen", feature: "PKI", title: "PKI", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["loading", LOADING] },
  { dir: "service/ipoe-server", gate: "IPoEPageInner", screen: "IPoEServerScreen", feature: "IPOE_SERVER", title: "IPoE Server", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["!config || !capabilities", LOADING_OR_FAILED] },
  { dir: "service/pppoe-server", gate: "PPPoEPageInner", screen: "PPPoEServerScreen", feature: "PPPOE", title: "PPPoE Server", mount: ["void loadData(false);", "void loadSessionLabels();"], deps: "[loadData, loadSessionLabels]", firstLoad: ["!config || !capabilities", LOADING_OR_FAILED] },
  { dir: "vpn/ipsec", gate: "IPSecPageInner", screen: "IPSecScreen", feature: "IPSEC", title: "IPsec", mount: ["void loadData(false);", "void loadStatus();"], deps: "[loadData, loadStatus]", firstLoad: ["!config || !capabilities", LOADING_OR_FAILED] },
  { dir: "vpn/l2tp", gate: "L2TPPageInner", screen: "L2TPScreen", feature: "L2TP", title: "L2TP", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["!config || !capabilities", LOADING_OR_FAILED] },
  { dir: "vpn/openvpn", gate: "OpenvpnPage", screen: "OpenvpnScreen", feature: "OPENVPN", title: "OpenVPN", mount: ["void loadData(false);"], deps: "[]", firstLoad: ["loading && !config", LOADING] },
  { dir: "vpn/wireguard", gate: "WireGuardPage", screen: "WireGuardScreen", feature: "WIREGUARD", title: "WireGuard", mount: ["fetchConfig();"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
];

const GATE = "src/components/layout/ReadGate.tsx";
const STATES = "src/components/layout/PageStates.tsx";
const TAB_LAYOUT = "src/app/routing/static-failover/layout.tsx";
const pathOf = (page: Gated) => join("src/app", page.dir, "page.tsx");
// Components that wait for the permissions for one control of theirs (a banner button, a dialog's list,
// the dashboard's edit controls: that page is outside the gate, so it says a failed read itself), and the
// search, which waits for them before it asks the router for what the user may read.
const WAITS_OUTSIDE_THE_GATE = ["src/app/page.tsx", "src/components/config/PendingChangesBanner.tsx", "src/components/dashboard/AddCardModal.tsx", "src/contexts/SearchContext.tsx"];
const NAVIGATION = "src/lib/navigation.ts";
const FEATURES = "src/lib/api/user-management.ts";
const TYPE_TABLE = "src/lib/interface-types.ts";

// The only page and layout files outside the gate, each with why it shows no router feature.
const EXEMPT: Record<string, string> = {
  "src/app/layout.tsx": "root layout: the shell of every route, signed in or not",
  "src/app/login/page.tsx": "sign-in: there is no session yet, so no permissions to read",
  "src/app/onboarding/layout.tsx": "first-run setup: reachable without an account",
  "src/app/onboarding/page.tsx": "first-run setup: reachable without an account",
  "src/app/sites/page.tsx": "site manager: picks the router to connect to; permissions are per connected router",
  "src/app/page.tsx": "dashboard: the menu shows it to every signed-in user, and it also renders with no router connected",
  "src/app/administration/page.tsx": "appliance administration: VyManager's own users, tokens and backup, decided by the account's role and not by a router feature",
  "src/app/firewall/chains/page.tsx": "redirect to /firewall/policies",
  "src/app/network/load-balancing/page.tsx": "redirect to /load-balancing/haproxy",
  "src/app/routing/static-failover/page.tsx": "renders nothing: the layout's gate sends the base path to the first readable tab",
};

// Placeholder pages with no menu entry of their own: the entry whose feature and name they go by.
const BORROWED_ENTRY: Record<string, string> = {
  "src/app/network/routes/page.tsx": "Static & Failover",
  "src/app/system/logs/page.tsx": "System",
  "src/app/system/services/page.tsx": "System",
  "src/app/system/users/page.tsx": "System",
};

// A page under a menu entry of several features that shows one of them alone.
const ONE_OF_GROUP: Record<string, string> = {
  "src/app/routing/static-failover/static-routes/page.tsx": "STATIC_ROUTES",
  "src/app/routing/static-failover/failover/page.tsx": "FAILOVER",
  "src/app/network/routes/page.tsx": "STATIC_ROUTES",
};

// The pages with a part that depends on another feature than the gate's, and the grant that part gets.
const OTHER_FEATURE_GRANTS: Record<string, Record<string, string>> = {
  "src/app/firewall/zones/page.tsx": { canEditRules: "canWrite(FeatureGroup.FIREWALL_POLICIES)" },
  "src/app/network/nat/page.tsx": { canReadGroups: "canRead(FeatureGroup.FIREWALL_GROUPS)" },
  "src/app/network/nat66/page.tsx": { canReadGroups: "canRead(FeatureGroup.FIREWALL_GROUPS)" },
};

// What each screen shows the gate's spinner while: the condition of its first-load view, by the screen's file.
const FIRST_LOAD_WHILE: Record<string, string> = {
  "src/app/console/page.tsx": "loading",
  "src/app/firewall/bridge/page.tsx": "loading && !config",
  "src/app/firewall/flowtables/page.tsx": "loading",
  "src/app/firewall/global-options/page.tsx": "!draft && loading",
  "src/app/firewall/groups/page.tsx": "loading",
  "src/app/firewall/policies/page.tsx": "unanswered",
  "src/app/firewall/zones/page.tsx": "loading",
  "src/app/monitoring/page.tsx": "loading",
  "src/app/network/interfaces/page.tsx": "!error && selectedType === null",
  "src/app/network/nat/page.tsx": "loading && !config",
  "src/app/network/nat64/page.tsx": "loading && !config",
  "src/app/network/nat66/page.tsx": "loading && !config",
  "src/app/network/vrf/page.tsx": "loading && !config",
  "src/app/pki/page.tsx": "loading",
  "src/app/policies/access-list/page.tsx": "loading",
  "src/app/policies/local-route/page.tsx": "loading",
  "src/app/policies/prefix-list/page.tsx": "loading",
  "src/app/policies/route-map/page.tsx": "loading",
  "src/app/policies/route/page.tsx": "loading",
  "src/app/routing/infrastructure/page.tsx": "waiting",
  "src/app/routing/static-failover/static-routes/page.tsx": "loading",
  "src/app/service/ipoe-server/page.tsx": "!config || !capabilities",
  "src/app/service/pppoe-server/page.tsx": "!config || !capabilities",
  "src/app/system/settings/page.tsx": "loading",
  "src/app/vpn/ipsec/page.tsx": "!config || !capabilities",
  "src/app/vpn/l2tp/page.tsx": "!config || !capabilities",
  "src/app/vpn/openvpn/page.tsx": "loading && !config",
  "src/app/vpn/wireguard/page.tsx": "loading && !config",
  "src/components/container/ContainerContent.tsx": "loading",
  "src/components/failover/FailoverContent.tsx": "loading",
  "src/components/high-availability/HighAvailabilityContent.tsx": "loading",
  "src/components/load-balancing/HAProxyBackendDetail.tsx": "loading",
  "src/components/load-balancing/HAProxyContent.tsx": "loading",
  "src/components/load-balancing/HAProxyServiceDetail.tsx": "loading",
  "src/components/load-balancing/WANContent.tsx": "loading",
  "src/components/policies/PolicyListContent.tsx": "loading",
  "src/components/qos/QoSContent.tsx": "loading",
  "src/components/service/broadcast-relay/BroadcastRelayContent.tsx": "loading",
  "src/components/service/config-sync/ConfigSyncContent.tsx": "loading",
  "src/components/service/conntrack-sync/ConntrackSyncContent.tsx": "loading",
  "src/components/service/console-server/ConsoleServerContent.tsx": "loading",
  "src/components/service/dhcp-relay/DHCPRelayContent.tsx": "loading",
  "src/components/service/dhcp-server/DHCPServerContent.tsx": "!config && !error",
  "src/components/service/dhcpv6-relay/DHCPv6RelayContent.tsx": "loading",
  "src/components/service/dhcpv6-server/DHCPv6ServerContent.tsx": "loading",
  "src/components/service/dns-dynamic/DNSDynamicContent.tsx": "loading",
  "src/components/service/dns-forwarding/DNSForwardingContent.tsx": "loading",
  "src/components/service/event-handler/EventHandlerContent.tsx": "loading",
  "src/components/service/https/HTTPSContent.tsx": "loading",
  "src/components/service/lldp/LLDPContent.tsx": "loading",
  "src/components/service/mdns/MdnsContent.tsx": "loading",
  "src/components/service/monitoring/ServiceMonitoringContent.tsx": "loading",
  "src/components/service/ndp-proxy/NdpProxyContent.tsx": "loading",
  "src/components/service/ntp/NTPContent.tsx": "loading",
  "src/components/service/router-advert/RouterAdvertContent.tsx": "loading",
  "src/components/service/salt-minion/SaltMinionContent.tsx": "loading",
  "src/components/service/sla/SLAContent.tsx": "loading",
  "src/components/service/snmp/SNMPContent.tsx": "loading",
  "src/components/service/ssh/SSHContent.tsx": "loading",
  "src/components/service/suricata/SuricataContent.tsx": "loading && !original",
  "src/components/service/tftp-server/TFTPServerContent.tsx": "loading",
  "src/components/service/webproxy/WebProxyContent.tsx": "loading",
};

// The gated pages whose screen has no first load to wait for, each with why. Every other gated page's
// screen shows the gate's own spinner until its first read has answered.
const NO_FIRST_LOAD: Record<string, string> = {
  "src/app/settings/page.tsx": "static: two buttons and their dialogs; the screen reads nothing",
  "src/app/network/routes/page.tsx": "placeholder: reads nothing",
  "src/app/system/logs/page.tsx": "placeholder: reads nothing",
  "src/app/system/services/page.tsx": "placeholder: reads nothing",
  "src/app/system/users/page.tsx": "placeholder: reads nothing",
  "src/app/routing/unicast-protocols/page.tsx": "frame of several sections: the screen reads nothing itself, and each protocol's pane loads under the frame already shown",
  "src/app/routing/multicast/page.tsx": "frame of several sections: the screen reads nothing itself, and each protocol's pane loads under the frame already shown",
  "src/app/routing/static-failover/layout.tsx": "frame of two tabs: the layout reads nothing itself, and each tab is a gated page with a first load of its own",
};

// The gated screens with no page-wide view of a failed first load, each with why. Every other gated
// screen with a first load shows the shared one when that load failed and left it nothing to show.
const NO_FAILED_LOAD: Record<string, string> = {
  "src/app/firewall/policies/page.tsx": "each family is read on its own under the family tabs: a failed one shows the pane's failed view, and the other families stay in reach",
  "src/app/routing/infrastructure/page.tsx": "its one read asks whether the router has traffic engineering: a failed one hides that entry, and each pane has a failed view of its own",
  "src/components/load-balancing/HAProxyBackendDetail.tsx": "a detail page keeps its way back to the list: the failed line and its retry stand under it",
  "src/components/load-balancing/HAProxyServiceDetail.tsx": "a detail page keeps its way back to the list: the failed line and its retry stand under it",
};

// What each shared view of a load is shown under, by the file that shows it: every condition on the
// way down to the view from its component, outermost first. A wider one would put the view in place
// of a page that has something to show. The gate's own use is pinned with the gate.
const SHOWN_WHILE: Record<"PageLoadFailed" | "PaneLoadFailed" | "PaneLoading", Record<string, string[]>> = {
  PageLoadFailed: {
    "src/app/console/page.tsx": ["loadError"],
    "src/app/firewall/bridge/page.tsx": ["!config || !capabilities"],
    "src/app/firewall/flowtables/page.tsx": ["!config"],
    "src/app/firewall/global-options/page.tsx": ["!draft || !capabilities"],
    "src/app/firewall/groups/page.tsx": ["loadError !== null"],
    "src/app/firewall/zones/page.tsx": ["error && !capabilities"],
    "src/app/monitoring/page.tsx": ["loadError"],
    "src/app/network/interfaces/page.tsx": ["error"],
    "src/app/network/nat/page.tsx": ["error && !config"],
    "src/app/network/nat64/page.tsx": ["error && !config"],
    "src/app/network/nat66/page.tsx": ["error && !config"],
    "src/app/network/vrf/page.tsx": ["error && !config"],
    "src/app/pki/page.tsx": ["!config || !capabilities"],
    "src/app/policies/access-list/page.tsx": ["loadError !== null"],
    "src/app/policies/local-route/page.tsx": ["loadError !== null"],
    "src/app/policies/prefix-list/page.tsx": ["loadError !== null"],
    "src/app/policies/route-map/page.tsx": ["loadError !== null"],
    "src/app/policies/route/page.tsx": ["loadError !== null"],
    "src/app/routing/static-failover/static-routes/page.tsx": ["error"],
    "src/app/service/ipoe-server/page.tsx": ["!config || !capabilities", "!(loading)"],
    "src/app/service/pppoe-server/page.tsx": ["!config || !capabilities", "!(loading)"],
    "src/app/system/settings/page.tsx": ["error && (!config || !capabilities)"],
    "src/app/vpn/ipsec/page.tsx": ["!config || !capabilities", "!(loading)"],
    "src/app/vpn/l2tp/page.tsx": ["!config || !capabilities", "!(loading)"],
    "src/app/vpn/openvpn/page.tsx": ["error && !config"],
    "src/app/vpn/wireguard/page.tsx": ["error && !config"],
    "src/components/container/ContainerContent.tsx": ["error && (!config || !capabilities)", "error !== SSH_KEY_NOT_CONFIGURED"],
    "src/components/failover/FailoverContent.tsx": ["error && !config"],
    "src/components/high-availability/HighAvailabilityContent.tsx": ["error && !config"],
    "src/components/load-balancing/HAProxyContent.tsx": ["error && !config"],
    "src/components/load-balancing/WANContent.tsx": ["error && !config"],
    "src/components/policies/PolicyListContent.tsx": ["loadError !== null"],
    "src/components/qos/QoSContent.tsx": ["!config || !capabilities"],
    "src/components/service/broadcast-relay/BroadcastRelayContent.tsx": ["!config || !ranges"],
    "src/components/service/config-sync/ConfigSyncContent.tsx": ["!config || !capabilities"],
    "src/components/service/conntrack-sync/ConntrackSyncContent.tsx": ["!config || !capabilities"],
    "src/components/service/console-server/ConsoleServerContent.tsx": ["!config || !capabilities"],
    "src/components/service/dhcp-relay/DHCPRelayContent.tsx": ["!config || !capabilities"],
    "src/components/service/dhcp-server/DHCPServerContent.tsx": ["!config || !capabilities"],
    "src/components/service/dhcpv6-relay/DHCPv6RelayContent.tsx": ["!config || !capabilities"],
    "src/components/service/dhcpv6-server/DHCPv6ServerContent.tsx": ["!config || !caps"],
    "src/components/service/dns-dynamic/DNSDynamicContent.tsx": ["!config || !capabilities"],
    "src/components/service/dns-forwarding/DNSForwardingContent.tsx": ["!config || !caps"],
    "src/components/service/event-handler/EventHandlerContent.tsx": ["!config"],
    "src/components/service/https/HTTPSContent.tsx": ["error && !config"],
    "src/components/service/lldp/LLDPContent.tsx": ["!config || !capabilities"],
    "src/components/service/mdns/MdnsContent.tsx": ["!config || !capabilities || !cacheEntriesRange"],
    "src/components/service/monitoring/ServiceMonitoringContent.tsx": ["error && !config"],
    "src/components/service/ndp-proxy/NdpProxyContent.tsx": ["!config || !capabilities"],
    "src/components/service/ntp/NTPContent.tsx": ["!config || !capabilities"],
    "src/components/service/router-advert/RouterAdvertContent.tsx": ["!config || !capabilities"],
    "src/components/service/salt-minion/SaltMinionContent.tsx": ["!config || !capabilities"],
    "src/components/service/sla/SLAContent.tsx": ["!config || !capabilities"],
    "src/components/service/snmp/SNMPContent.tsx": ["!config || !capabilities"],
    "src/components/service/ssh/SSHContent.tsx": ["!config || !capabilities || !ranges"],
    "src/components/service/suricata/SuricataContent.tsx": ["error && !original"],
    "src/components/service/tftp-server/TFTPServerContent.tsx": ["!config || !capabilities"],
    "src/components/service/webproxy/WebProxyContent.tsx": ["!config || !caps"],
  },
  PaneLoadFailed: {
    "src/app/firewall/policies/page.tsx": ["!(loaded)", "loadError"],
    "src/app/network/nat/page.tsx": ["!(selectedType === \"cgnat\")", "!(loading)", "error"],
    "src/app/network/nat66/page.tsx": ["!(loading)", "error"],
    "src/app/sites/page.tsx": ["shownSection === \"sites\" && selectedSite", "!(!instancesCurrent)", "instancesError"],
    "src/components/babel/BabelContent.tsx": ["error && !config"],
    "src/components/bfd/BfdContent.tsx": ["error && !config"],
    "src/components/bgp/BgpContent.tsx": ["error && !config"],
    "src/components/igmp-proxy/IgmpProxyContent.tsx": ["error && !config"],
    "src/components/isis/IsisContent.tsx": ["error && !config"],
    "src/components/mpls/MplsContent.tsx": ["!config || !capabilities"],
    "src/components/nhrp/NhrpContent.tsx": ["!config || !capabilities"],
    "src/components/openfabric/OpenfabricContent.tsx": ["!config || !capabilities"],
    "src/components/ospf/OspfContent.tsx": ["error && !config"],
    "src/components/ospfv3/Ospfv3Content.tsx": ["error && !config"],
    "src/components/pim/PimContent.tsx": ["error && !config"],
    "src/components/pim6/Pim6Content.tsx": ["error && !config"],
    "src/components/rip/RipContent.tsx": ["error && !config"],
    "src/components/ripng/RipngContent.tsx": ["error && !config"],
    "src/components/rpki/RpkiContent.tsx": ["error && !config"],
    "src/components/traffic-engineering/TrafficEngineeringContent.tsx": ["error && !config"],
  },
  PaneLoading: {
    "src/app/firewall/policies/page.tsx": ["!(loaded)", "!(loadError)"],
    "src/app/network/interfaces/page.tsx": ["loading"],
    "src/app/network/nat/page.tsx": ["!(selectedType === \"cgnat\")", "loading"],
    "src/app/network/nat66/page.tsx": ["loading"],
    "src/app/sites/page.tsx": ["shownSection === \"sites\" && selectedSite", "!instancesCurrent"],
    "src/components/babel/BabelContent.tsx": ["loading && !config"],
    "src/components/bfd/BfdContent.tsx": ["loading && !config"],
    "src/components/bgp/BgpContent.tsx": ["loading && !config"],
    "src/components/igmp-proxy/IgmpProxyContent.tsx": ["loading"],
    "src/components/isis/IsisContent.tsx": ["loading && !config"],
    "src/components/mpls/MplsContent.tsx": ["loading"],
    "src/components/nhrp/NhrpContent.tsx": ["loading"],
    "src/components/openfabric/OpenfabricContent.tsx": ["loading"],
    "src/components/ospf/OspfContent.tsx": ["loading && !config"],
    "src/components/ospfv3/Ospfv3Content.tsx": ["loading && !config"],
    "src/components/pim/PimContent.tsx": ["loading && !config"],
    "src/components/pim6/Pim6Content.tsx": ["loading && !config"],
    "src/components/rip/RipContent.tsx": ["loading && !config"],
    "src/components/ripng/RipngContent.tsx": ["loading && !config"],
    "src/components/rpki/RpkiContent.tsx": ["loading && !config"],
    "src/components/traffic-engineering/TrafficEngineeringContent.tsx": ["loading && !config"],
  },
};

// The view of a failed part: with the page-wide and pane-wide ones, the only wording of the offer to ask again.
const LINE = "src/components/ui/load-failed-line.tsx";

// The files that word that offer themselves, each with the call and why it is no view of a failed read.
const OWN_RETRY: Record<string, { call: string; reason: string }> = {
  "src/app/console/page.tsx": { call: 'tc("retry")', reason: "the connect button's label after a connection failed: it opens the terminal connection again, and no read is asked for" },
  "src/components/error/ErrorBoundary.tsx": { call: 't("error.tryAgain")', reason: "draws a crashed part of the page again: nothing was read" },
  "src/components/sites/RouterAccessPanel.tsx": { call: 'tc("retry")', reason: "the label of the panel's one go-on button in its footer, when the next step is to run a failed step or read again: the button is the same one that applies and continues" },
};

// Exemptions that are a redirect: they stay one, and render nothing.
const REDIRECTS = ["src/app/firewall/chains/page.tsx", "src/app/network/load-balancing/page.tsx", "src/app/routing/static-failover/page.tsx"];

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;

/** The parsed file; `diagnostics` is empty for text that is valid TSX. */
function parse(text: string) {
  const source = ts.createSourceFile("file.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const diagnostics = (source as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics;
  return { source, diagnostics };
}

const isJsx = (node: ts.Node): node is Jsx => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
/** Source text of a node (never its comments) with its layout's whitespace folded. */
const textOf = (node: ts.Node) => node.getText().replace(/\s+/g, " ");
const unwrapped = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? unwrapped(node.expression) : node);

/** The JSX elements under `node`, itself included, outermost first. */
function jsxElements(node: ts.Node): Jsx[] {
  const found: Jsx[] = [];
  const walk = (child: ts.Node) => {
    if (isJsx(child)) found.push(child);
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

const opening = (element: Jsx) => (ts.isJsxElement(element) ? element.openingElement : element);
const tagOf = (element: Jsx) => opening(element).tagName.getText();

/** The attributes of a JSX element as source text, by name; a spread is `...`. */
function attributesOf(element: Jsx): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const attribute of opening(element).attributes.properties) {
    if (!ts.isJsxAttribute(attribute)) {
      attributes["..."] = textOf(attribute);
      continue;
    }
    const value = attribute.initializer;
    attributes[attribute.name.getText()] = !value ? "" : ts.isJsxExpression(value) ? (value.expression ? textOf(value.expression) : "") : textOf(value);
  }
  return attributes;
}

/** What a JSX element holds, without whitespace and comments: elements, and expressions as source text. */
function contentOf(element: Jsx): (Jsx | string)[] {
  if (!ts.isJsxElement(element)) return [];
  const content: (Jsx | string)[] = [];
  for (const child of element.children) {
    if (isJsx(child)) content.push(child);
    else if (ts.isJsxExpression(child)) {
      if (child.expression) content.push(textOf(child.expression));
    } else if (child.getText().trim() !== "") content.push(child.getText().trim());
  }
  return content;
}

/** The names called under `node`, nested functions included. */
function callsOf(node: ts.Node): string[] {
  const names: string[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isCallExpression(child)) names.push(child.expression.getText());
    ts.forEachChild(child, walk);
  };
  walk(node);
  return names;
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const functionsOf = (source: ts.SourceFile) => source.statements.filter(ts.isFunctionDeclaration);
const importsOf = (source: ts.SourceFile) =>
  source.statements.filter(ts.isImportDeclaration).map((declaration) => (declaration.moduleSpecifier as ts.StringLiteral).text);
/** What a list of statements returns when it ends in a return; undefined otherwise. */
function returnedBy(statements: readonly ts.Statement[]): ts.Expression | undefined {
  const last = statements[statements.length - 1];
  return last && ts.isReturnStatement(last) && last.expression ? unwrapped(last.expression) : undefined;
}

/** Whether a statement can return from the function it sits in (a nested function's return is not its own). */
function returns(node: ts.Node): boolean {
  if (ts.isReturnStatement(node)) return true;
  if (ts.isFunctionLike(node)) return false;
  return !!ts.forEachChild(node, (child) => returns(child) || undefined);
}

/** The names a file imports, each with the module it comes from. */
function importedNames(source: ts.SourceFile): Record<string, string> {
  const names: Record<string, string> = {};
  for (const declaration of source.statements.filter(ts.isImportDeclaration)) {
    const from = (declaration.moduleSpecifier as ts.StringLiteral).text;
    const clause = declaration.importClause;
    if (clause?.name) names[clause.name.text] = from;
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names[bindings.name.text] = from;
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) names[element.name.text] = from;
  }
  return names;
}

/** The local names under which a file imports `usePermissions`, whatever the path is written as or the alias. */
function permissionHooks(source: ts.SourceFile): string[] {
  const locals: string[] = [];
  for (const declaration of source.statements.filter(ts.isImportDeclaration)) {
    if (!/(^|\/)usePermissions$/.test((declaration.moduleSpecifier as ts.StringLiteral).text)) continue;
    const clause = declaration.importClause;
    if (clause?.name) locals.push(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) locals.push(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) locals.push(element.name.text);
  }
  return locals;
}

/** The names a file declares at its top level. */
const declaredBy = (source: ts.SourceFile) =>
  source.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
      ? [statement.name?.text ?? ""]
      : ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.map((declaration) => declaration.name.getText())
        : [],
  );

/** Every name a file declares, in any scope: variables, parameters, functions and classes (imports aside). */
function declaredAnywhere(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const walk = (node: ts.Node) => {
    if ((ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node)) && ts.isIdentifier(node.name)) names.add(node.name.text);
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isFunctionExpression(node)) && node.name) names.add(node.name.text);
    ts.forEachChild(node, walk);
  };
  walk(source);
  return names;
}

/** Whether any of these names is used as an identifier under `node`. */
function mentions(node: ts.Node, names: string[]): boolean {
  if (ts.isIdentifier(node) && names.includes(node.text)) return true;
  return !!ts.forEachChild(node, (child) => mentions(child, names) || undefined);
}

/** The statements of the first function under `node` (a loader, wrapped in useCallback or not). */
function bodyOf(node: ts.Node): ts.Statement[] {
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isBlock(node.body)) return [...node.body.statements];
  return ts.forEachChild(node, (child) => {
    const found = bodyOf(child);
    return found.length > 0 ? found : undefined;
  }) ?? [];
}

/**
 * Whether the function can be left before it reaches its read: every block from the body down to
 * the read is walked, and any statement ahead of the read that can return counts. Undefined when
 * nothing reads.
 */
function leavesBeforeRead(statements: readonly ts.Statement[], reads: (node: ts.Node) => boolean): boolean | undefined {
  for (const statement of statements) {
    if (!reads(statement)) {
      if (returns(statement)) return true;
      continue;
    }
    if (ts.isBlock(statement)) return leavesBeforeRead(statement.statements, reads);
    if (ts.isTryStatement(statement) && reads(statement.tryBlock)) return leavesBeforeRead(statement.tryBlock.statements, reads);
    if (ts.isIterationStatement(statement, false) && reads(statement.statement)) {
      return leavesBeforeRead(ts.isBlock(statement.statement) ? statement.statement.statements : [statement.statement], reads);
    }
    if (ts.isIfStatement(statement) && !reads(statement.expression)) {
      const inThen = reads(statement.thenStatement);
      const holds = inThen ? statement.thenStatement : statement.elseStatement;
      const other = inThen ? statement.elseStatement : statement.thenStatement;
      if (!holds || (other && returns(other))) return true;
      return leavesBeforeRead(ts.isBlock(holds) ? holds.statements : [holds], reads);
    }
    // The statement is the read itself.
    return false;
  }
  return undefined;
}

/** The members of the FeatureGroup enum. */
function featureGroups(): Set<string> {
  const { source } = parse(readFileSync(FEATURES, "utf8"));
  const declaration = source.statements.filter(ts.isEnumDeclaration).find((candidate) => candidate.name.text === "FeatureGroup");
  return new Set(declaration?.members.map((member) => member.name.getText()) ?? []);
}

/** The menu's entries that are pages: title, href and the feature the menu asks for. */
function menuEntries(text = readFileSync(NAVIGATION, "utf8")): { title: string; href: string; permission?: string }[] {
  const { source, diagnostics } = parse(text);
  assert.deepEqual(diagnostics, []);
  const entries: { title: string; href: string; permission?: string }[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const property = (name: string) =>
        node.properties.filter(ts.isPropertyAssignment).find((candidate) => candidate.name.getText() === name)?.initializer;
      const [id, title, href, permission] = [property("id"), property("title"), property("href"), property("requiredPermission")];
      // A section of a page carries an id; an entry is a page of its own.
      if (!id && title && href && ts.isStringLiteral(title) && ts.isStringLiteral(href)) {
        entries.push({ title: title.text, href: href.text, permission: permission?.getText().replace(/^FeatureGroup\./, "") });
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return entries;
}

/**
 * The exempt pages whose menu entry asks for a feature: the menu would hide, for want of a router
 * feature, a page that shows none and that no gate guards. Empty when none does. A redirect renders
 * nothing: its entry's feature is that of the gated page or layout it lands on.
 */
function exemptEntriesWithFeature(menu: ReturnType<typeof menuEntries>): string[] {
  return Object.keys(EXEMPT).filter((path) => {
    // A menu entry is a page; a layout is no entry's own.
    if (REDIRECTS.includes(path) || !/(^|\/)page\.tsx$/.test(path)) return false;
    const route = `/${path.replace(/^src\/app\//, "").replace(/\/?page\.tsx$/, "")}`;
    return menu.some((entry) => entry.href === route && entry.permission !== undefined);
  });
}

/**
 * The FeatureGroup members an expression names: a member, a list of members, a top-level constant
 * that is one of those, or `<constant list of objects>.map((item) => item.<key>)`. Undefined for
 * anything else.
 */
function featuresNamed(expression: ts.Expression, source: ts.SourceFile): string[] | undefined {
  const constant = (name: string) =>
    source.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => declaration.name.getText() === name)?.initializer;
  const bare = (node: ts.Expression): ts.Expression =>
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
  const node = bare(expression);
  if (ts.isPropertyAccessExpression(node) && node.expression.getText() === "FeatureGroup") return [node.name.text];
  // The shared list of a menu entry of several features.
  if (ts.isElementAccessExpression(node) && node.expression.getText() === "PAGE_FEATURES") {
    const [key] = featuresNamed(node.argumentExpression, source) ?? [];
    return importedNames(source).PAGE_FEATURES === "@/lib/page-features" ? menuGroups()[key] : undefined;
  }
  if (ts.isArrayLiteralExpression(node)) {
    const members = node.elements.map((element) => featuresNamed(element, source));
    return members.every((member) => member?.length === 1) ? members.flatMap((member) => member ?? []) : undefined;
  }
  if (ts.isIdentifier(node)) {
    const initializer = constant(node.text);
    return initializer ? featuresNamed(initializer, source) : undefined;
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "map" && node.arguments.length === 1) {
    const [pick] = node.arguments;
    const list = ts.isIdentifier(node.expression.expression) ? constant(node.expression.expression.text) : undefined;
    const items = list && bare(list);
    if (!items || !ts.isArrayLiteralExpression(items) || !ts.isArrowFunction(pick) || pick.parameters.length !== 1 || ts.isBlock(pick.body)) return undefined;
    const picked = bare(pick.body);
    if (!ts.isPropertyAccessExpression(picked) || picked.expression.getText() !== pick.parameters[0].name.getText()) return undefined;
    const members = items.elements.map((item) => {
      const value = ts.isObjectLiteralExpression(item)
        ? item.properties.filter(ts.isPropertyAssignment).find((property) => property.name.getText() === picked.name.text)?.initializer
        : undefined;
      return value ? featuresNamed(value, source) : undefined;
    });
    return members.every((member) => member?.length === 1) ? members.flatMap((member) => member ?? []) : undefined;
  }
  return undefined;
}

/** The menu entries of several features, each with the features that open its page: read from the list the menu filters by. */
function menuGroups(): Record<string, string[]> {
  const { source } = parse(readFileSync("src/lib/page-features.ts", "utf8"));
  const declared = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => declaration.name.getText() === "PAGE_FEATURES")?.initializer;
  const bare = (node: ts.Expression): ts.Expression =>
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
  const literal = declared && bare(declared);
  assert.ok(literal && ts.isObjectLiteralExpression(literal), "PAGE_FEATURES is an object literal");
  const groups: Record<string, string[]> = {};
  for (const property of literal.properties) {
    assert.ok(ts.isPropertyAssignment(property) && ts.isComputedPropertyName(property.name), "each entry is keyed by a FeatureGroup member");
    const [key] = featuresNamed(property.name.expression, source) ?? [];
    const members = featuresNamed(property.initializer, source);
    assert.ok(key && members && members.length > 1, "each entry lists several features");
    groups[key] = members;
  }
  return groups;
}

/** The Interfaces screen's table: each interface type with the features whose read permission shows it. */
function interfaceTypeFeatures(text: string): Record<string, string[]> {
  const { source, diagnostics } = parse(text);
  assert.deepEqual(diagnostics, []);
  const declared = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => declaration.name.getText() === "INTERFACE_TYPE_FEATURES")?.initializer;
  const bare = (node: ts.Expression): ts.Expression =>
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
  const literal = declared && bare(declared);
  assert.ok(literal && ts.isObjectLiteralExpression(literal), "INTERFACE_TYPE_FEATURES is an object literal");
  const types: Record<string, string[]> = {};
  for (const property of literal.properties) {
    assert.ok(ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)), "each entry is keyed by an interface type");
    const members = featuresNamed(property.initializer, source);
    assert.ok(members && members.length > 0, `${property.name.text} lists its features`);
    types[property.name.text] = members;
  }
  return types;
}

/** The function a node sits in. */
function enclosingFunction(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) if (ts.isFunctionLike(parent)) return parent as ts.FunctionLikeDeclaration;
  return undefined;
}

/**
 * Why a page or layout file does not render through the read gate; empty when it does: one gate,
 * the shared one, opened by the feature(s) the menu shows the page for and named by its menu title,
 * rendered by a function that holds nothing else, in a file that reads no permissions itself.
 */
function pageProblems(path: string, text: string, menu: ReturnType<typeof menuEntries>, known: Set<string>): string[] {
  const problems: string[] = [];
  const { source } = parse(text);
  const imported = importedNames(source);
  const declared = declaredAnywhere(source);
  if (imported.ReadGate !== "@/components/layout/ReadGate" || imported.useNavTitle !== "@/i18n/nav-title") problems.push("shared gate");
  if (["ReadGate", "useNavTitle", "PageDenied"].some((name) => declared.has(name))) problems.push("shared gate");
  if (permissionHooks(source).length > 0 || importsOf(source).some((from) => /(^|\/)permissions-state$/.test(from))) problems.push("permission import");
  if (callsOf(source).some((call) => call === "usePermissions" || call === "readAccess")) problems.push("own permission read");
  const gates = jsxElements(source).filter((element) => tagOf(element) === "ReadGate");
  if (gates.length !== 1) return [...problems, "one gate"];
  const [gate] = gates;
  const attributes = attributesOf(gate);
  if (!same(Object.keys(attributes).sort(), ["feature", "page"])) return [...problems, "gate attributes"];

  // The gate's function holds nothing of its own: the menu's translator (and the route's parameter), then the gate.
  const holder = enclosingFunction(gate);
  const statements = holder?.body && ts.isBlock(holder.body) ? holder.body.statements : undefined;
  if (!statements || returnedBy(statements) !== gate) return [...problems, "gate function"];
  const before = statements.slice(0, -1).map(textOf);
  if (!same(before, ["const navTitle = useNavTitle();"]) && !same(before, ["const { name } = use(params);", "const navTitle = useNavTitle();"])) problems.push("gate function");

  // Its child is the page as a plain element, or one function of what the gate answered with.
  const children = ts.isJsxElement(gate) ? gate.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "") : [];
  const [child] = children;
  const render = child && ts.isJsxExpression(child) ? child.expression : undefined;
  if (children.length !== 1 || !(isJsx(child) || (render && ts.isArrowFunction(render) && render.parameters.length === 1))) problems.push("gate child");
  // A render function hands the gate's grants on as they are: a write grant is never made from a read check, nor the other way round.
  if (render && ts.isArrowFunction(render) && render.parameters.length === 1) {
    const parameter = render.parameters[0].name;
    const taken = ts.isObjectBindingPattern(parameter) ? parameter.elements.map((element) => textOf(element)) : [];
    const screen = ts.isBlock(render.body) ? undefined : unwrapped(render.body);
    const handed = screen && isJsx(screen) ? Object.entries(attributesOf(screen)) : undefined;
    // A grant for a part of the page that depends on another feature is the one named for that page.
    const asGranted = ([name, value]: [string, string]) =>
      ["hasWrite", "canRead", "canWrite"].includes(name) ? value === name && taken.includes(name) : OTHER_FEATURE_GRANTS[path]?.[name] === value && taken.includes(value.split("(")[0]);
    if (!taken.every((name) => ["hasWrite", "canRead", "canWrite"].includes(name)) || !handed || handed.length === 0 || !handed.every(asGranted)) problems.push("screen grants");
  }

  // The name is the menu's title of this page, translated by the menu's translator.
  const named = /^navTitle\("([^"]+)"\)$/.exec(attributes.page)?.[1];
  const route = `/${path.replace(/^src\/app\//, "").replace(/\/?(page|layout)\.tsx$/, "")}`;
  const entry = menu.find((candidate) =>
    candidate.title === named && (BORROWED_ENTRY[path] === named || route === candidate.href || route.startsWith(`${candidate.href}/`)),
  );
  if (!entry) return [...problems, "page name"];

  // The feature is the one the menu shows that entry for; of a menu entry of several, all of them, or the one this page shows.
  const expression = opening(gate).attributes.properties.filter(ts.isJsxAttribute).find((attribute) => attribute.name.getText() === "feature")?.initializer;
  const features = expression && ts.isJsxExpression(expression) && expression.expression ? featuresNamed(expression.expression, source) : undefined;
  const group = entry.permission ? menuGroups()[entry.permission] : undefined;
  const expected = !entry.permission ? [] : path in ONE_OF_GROUP ? [ONE_OF_GROUP[path]] : (group ?? [entry.permission]);
  if (!features || features.some((feature) => !known.has(feature)) || !same([...features].sort(), [...expected].sort())) problems.push("feature");
  if (path in ONE_OF_GROUP && !group?.includes(ONE_OF_GROUP[path])) problems.push("feature");
  // A page of several features hands on the per-feature checks, never one write grant for all of them:
  // its render function does not name `hasWrite` anywhere, parameter or body.
  if (features && features.length > 1 && render && mentions(render, ["hasWrite"])) problems.push("gate child");
  return problems;
}

/** Every source file under a directory, tests aside. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Why this page text does not mount its screen through the gate; empty when it does. */
function gateProblems(text: string, page: Gated): string[] {
  const problems: string[] = [];
  const { source } = parse(text);
  const functions = functionsOf(source);
  const gate = functions.find((declaration) => declaration.name?.text === page.gate);
  if (!gate?.body) return ["no gate function"];

  // The gate function decides nothing itself: the menu's translator, then the gate.
  const statements = gate.body.statements;
  if (statements.length !== 2) return ["gate statements"];
  if (textOf(statements[0]) !== "const navTitle = useNavTitle();") problems.push("translator");
  const returned = returnedBy(statements);
  if (!returned || !ts.isJsxElement(returned) || tagOf(returned) !== "ReadGate") return [...problems, "return"];
  if (!same(attributesOf(returned), { feature: `FeatureGroup.${page.feature}`, page: `navTitle("${page.title}")` })) problems.push("gate attributes");

  // Its one child is a function of what the gate answered with, and it renders the screen alone.
  const children = returned.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
  const render = children.length === 1 && ts.isJsxExpression(children[0]) ? children[0].expression : undefined;
  if (!render || !ts.isArrowFunction(render)) return [...problems, "render function"];
  const parameter = page.groups ? "{ hasWrite, canRead }" : "{ hasWrite }";
  if (render.parameters.length !== 1 || textOf(render.parameters[0]) !== parameter) problems.push("render parameter");
  const body = ts.isBlock(render.body) ? undefined : unwrapped(render.body);
  if (!body || !isJsx(body) || tagOf(body) !== page.screen) return [...problems, "render body"];
  const grants: Record<string, string> = { hasWrite: "hasWrite" };
  if (page.groups) grants.canReadGroups = "canRead(FeatureGroup.FIREWALL_GROUPS)";
  if (!same(attributesOf(body), grants)) problems.push("screen grants");
  if (contentOf(body).length !== 0) problems.push("screen content");

  // Nothing else mounts the screen or a gate, and the default export is the gate or only wraps it.
  const all = jsxElements(source);
  if (all.filter((element) => tagOf(element) === page.screen).length !== 1) problems.push("screen mounted elsewhere");
  if (all.filter((element) => tagOf(element) === "ReadGate").length !== 1) problems.push("more than one gate");
  const exported = functions.find((declaration) =>
    declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
  );
  if (exported !== gate) {
    const wrapped = exported?.body?.statements.length === 1 ? returnedBy(exported.body.statements) : undefined;
    if (!wrapped || textOf(wrapped) !== `<Suspense> <${page.gate} /> </Suspense>`) problems.push("default export");
  }

  // The gate and the views are the shared ones, not something of the same name made in the file.
  const imported = importedNames(source);
  const views = page.firstLoad[1] === LOADING_OR_FAILED ? ["PageLoading", "PageLoadFailed"] : ["PageLoading"];
  if (imported.ReadGate !== "@/components/layout/ReadGate" || imported.useNavTitle !== "@/i18n/nav-title" || views.some((view) => imported[view] !== "@/components/layout/PageStates")) problems.push("shared gate");
  const declared = declaredAnywhere(source);
  if (["ReadGate", "PageLoading", "PageLoadFailed", "PageDenied", "useNavTitle"].some((name) => declared.has(name))) problems.push("shared gate");

  // The file asks for no permissions of its own.
  if (permissionHooks(source).length > 0 || importsOf(source).some((from) => /(^|\/)permissions-state$/.test(from))) problems.push("permission import");
  if (callsOf(source).some((call) => call === "usePermissions" || call === "readAccess")) problems.push("own permission read");

  // The screen starts its first load when it mounts, with nothing in front of the load.
  const screen = functions.find((declaration) => declaration.name?.text === page.screen);
  if (!screen?.body) return [...problems, "no screen function"];
  const effects = screen.body.statements.flatMap((statement) => {
    const call = ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) ? statement.expression : undefined;
    const run = call && call.expression.getText() === "useEffect" ? call.arguments[0] : undefined;
    const deps = call && call.arguments.length === 2 ? textOf(call.arguments[1]) : "none";
    return run && ts.isArrowFunction(run) && ts.isBlock(run.body) ? [[run.body.statements.map(textOf), deps]] : [];
  });
  if (!effects.some((effect) => same(effect, [page.mount, page.deps]))) problems.push("first load");
  const screenDeclarations = screen.body.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations]);
  let readsConfig = false;
  for (const call of page.mount) {
    const loader = screenDeclarations.find((declaration) => declaration.name.getText() === /(\w+)\(/.exec(call)?.[1]);
    // A load a reader would be kept out of is no first load: the loader never asks for the write grant.
    if (!loader?.initializer || mentions(loader.initializer, ["hasWrite"])) {
      problems.push("first load");
      continue;
    }
    // Nor can it return before it has asked for the feature's own config: nothing it can leave through comes first,
    // in any block on the way down to the read. The read is the service call itself, or the screen's own helper that makes it.
    const ownConfig = (node: ts.Node) =>
      callsOf(node).some((name) =>
        page.reads ? name === page.reads : /Service\.getConfig$/.test(name) && name !== "firewallGroupsService.getConfig",
      );
    const left = leavesBeforeRead(bodyOf(loader.initializer), ownConfig);
    if (left === undefined) continue;
    readsConfig = true;
    if (left) problems.push("first load");
  }
  if (!readsConfig) problems.push("first load");
  if (page.reads) {
    // That helper is the config read: the service call, with nothing it can return through in front.
    const helper = screenDeclarations.find((declaration) => declaration.name.getText() === page.reads)?.initializer;
    const left = helper ? leavesBeforeRead(bodyOf(helper), (node) => callsOf(node).some((name) => /Service\.getConfig$/.test(name))) : undefined;
    if (!helper || mentions(helper, ["hasWrite"]) || left !== false) problems.push("first load");
  }

  // The first thing it can return is its first-load view: the gate's own spinner, before anything else shows.
  const firstReturn = screen.body.statements.find((statement) => returns(statement));
  const then = firstReturn && ts.isIfStatement(firstReturn) && ts.isBlock(firstReturn.thenStatement) ? firstReturn.thenStatement.statements : undefined;
  const shown = then && then.length === 1 ? returnedBy(then) : undefined;
  if (!screen.body.statements.some((statement) => textOf(statement) === "const [loading, setLoading] = useState(true);")) problems.push("first-load view");
  if (!firstReturn || !ts.isIfStatement(firstReturn) || firstReturn.elseStatement || !shown) problems.push("first-load view");
  else if (!same([textOf(firstReturn.expression), textOf(shown)], page.firstLoad)) problems.push("first-load view");

  // The screen takes its grants as handed: its own props, never a value of the same name made inside it.
  const props = page.groups ? "{ hasWrite, canReadGroups }: { hasWrite: boolean; canReadGroups: boolean }" : "{ hasWrite }: { hasWrite: boolean }";
  if (screen.parameters.length !== 1 || textOf(screen.parameters[0]) !== props) problems.push("screen props");
  const redeclared = (node: ts.Node): boolean =>
    ((ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node)) && ["hasWrite", "canReadGroups"].includes(node.name.getText())) ||
    !!ts.forEachChild(node, (child) => redeclared(child) || undefined);
  if (redeclared(screen.body)) problems.push("screen props");
  const assigned = (node: ts.Node): boolean =>
    (ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      ["hasWrite", "canReadGroups"].includes(node.left.getText())) ||
    !!ts.forEachChild(node, (child) => assigned(child) || undefined);
  if (assigned(screen.body)) problems.push("screen props");

  // A screen of another feature that reads firewall groups does so only with the grant for them. The kinds of a
  // pick-list read that are not written in the call are taken for the groups.
  const readsGroups = (call: ts.CallExpression) => {
    const callee = call.expression.getText();
    if (callee === "firewallGroupsService.getConfig") return true;
    if (callee !== "readPickLists" && callee !== "usePickLists") return false;
    const [kinds] = call.arguments;
    return !kinds || !ts.isArrayLiteralExpression(kinds) || /"firewallGroups"/.test(kinds.getText());
  };
  const unguarded = (node: ts.Node): boolean => {
    if (ts.isCallExpression(node) && readsGroups(node)) {
      for (let child: ts.Node = node, parent = node.parent; parent && parent !== screen; child = parent, parent = parent.parent) {
        if (ts.isConditionalExpression(parent) && textOf(parent.condition) === "canReadGroups" && parent.whenTrue === child) return false;
        if (ts.isBlock(parent)) {
          const before = parent.statements.slice(0, parent.statements.indexOf(child as ts.Statement)).map(textOf);
          if (before.includes("if (!canReadGroups) return;")) return false;
        }
      }
      return true;
    }
    return !!ts.forEachChild(node, (child) => unguarded(child) || undefined);
  };
  if (page.feature !== "FIREWALL_GROUPS" && unguarded(screen.body)) problems.push("groups read");
  if (page.groups && !/readPickLists\(\["firewallGroups"\], /.test(screen.body.getText())) problems.push("groups read");
  return problems;
}

/** What a JSX element holds besides whitespace, as nodes: elements, and the expressions in braces. */
function nodesIn(element: Jsx): ts.Node[] {
  if (!ts.isJsxElement(element)) return [];
  return element.children.flatMap((child): ts.Node[] =>
    isJsx(child) ? [child] : ts.isJsxExpression(child) ? (child.expression ? [unwrapped(child.expression)] : []) : child.getText().trim() === "" ? [] : [child],
  );
}

/** The screen a gated page mounts through its gate, and the file that declares it: the page itself, or the import followed. */
function mountedScreen(path: string, text: string): { name: string; file: string } | undefined {
  const { source } = parse(text);
  const gates = jsxElements(source).filter((element) => tagOf(element) === "ReadGate");
  if (gates.length !== 1) return undefined;
  const [child, ...others] = nodesIn(gates[0]);
  if (!child || others.length > 0) return undefined;
  // The gate's child is the screen, or a function of the grants that returns it.
  let screen: ts.Node = ts.isArrowFunction(child) && !ts.isBlock(child.body) ? unwrapped(child.body) : child;
  // A Suspense boundary around the screen is no screen.
  while (isJsx(screen) && tagOf(screen) === "Suspense" && nodesIn(screen).length === 1) [screen] = nodesIn(screen);
  if (!isJsx(screen)) return undefined;
  const name = tagOf(screen);
  if (functionsOf(source).some((declaration) => declaration.name?.text === name)) return { name, file: path };
  const from = importedNames(source)[name];
  return from?.startsWith("@/") ? { name, file: `${from.replace(/^@\//, "src/")}.tsx` } : undefined;
}

/** The statement of a screen that shows its first-load view, and the spinner element in it: the first thing the screen can return. */
function firstLoadView(source: ts.SourceFile, name: string): { statement: ts.IfStatement; spinner: Jsx | undefined } | undefined {
  const screen = functionsOf(source).find((declaration) => declaration.name?.text === name);
  const first = screen?.body?.statements.find((statement) => returns(statement));
  if (!first || !ts.isIfStatement(first) || first.elseStatement) return undefined;
  const then = ts.isBlock(first.thenStatement) ? first.thenStatement.statements : [first.thenStatement];
  let shown: ts.Node | undefined = then.length === 1 ? returnedBy(then) : undefined;
  // The view sits in the layout the screen already has, alone or as what a still-loading screen shows.
  if (shown && isJsx(shown) && tagOf(shown) === "AppLayout" && same(attributesOf(shown), {}) && nodesIn(shown).length === 1) [shown] = nodesIn(shown);
  if (shown && ts.isConditionalExpression(shown)) shown = unwrapped(shown.whenTrue);
  return { statement: first, spinner: shown && isJsx(shown) && textOf(shown) === "<PageLoading />" ? shown : undefined };
}

/** What a node is shown under: every condition on the way down to it from its component, outermost first. */
function shownUnder(node: ts.Node): string[] {
  const conditions: string[] = [];
  let child = node;
  for (let parent = node.parent; parent && !ts.isFunctionDeclaration(parent); child = parent, parent = parent.parent) {
    if (ts.isIfStatement(parent) && child !== parent.expression) conditions.unshift(child === parent.thenStatement ? textOf(parent.expression) : `!(${textOf(parent.expression)})`);
    else if (ts.isConditionalExpression(parent) && child !== parent.condition) conditions.unshift(child === parent.whenTrue ? textOf(parent.condition) : `!(${textOf(parent.condition)})`);
    else if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && child === parent.right) conditions.unshift(textOf(parent.left));
  }
  return conditions;
}

/**
 * The calls in a file that read a catalog text offering to ask again: a translator called with a key
 * whose last part is `retry` or `tryAgain`, written out or picked by a condition. Not followed: a
 * key built at run time, and an offer worded another way (an icon alone, a "refresh").
 */
function retryCalls(source: ts.SourceFile): string[] {
  const calls: string[] = [];
  /** The keys an argument can be: itself, or either side of a condition. */
  const keysOf = (key: ts.Expression): string[] => {
    const inner = unwrapped(key);
    if (ts.isConditionalExpression(inner)) return [...keysOf(inner.whenTrue), ...keysOf(inner.whenFalse)];
    return ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner) ? [inner.text] : [];
  };
  const walk = (node: ts.Node) => {
    const key = ts.isCallExpression(node) ? node.arguments[0] : undefined;
    if (key && keysOf(key).some((text) => /(^|\.)(retry|tryAgain)$/.test(text))) calls.push(textOf(node));
    ts.forEachChild(node, walk);
  };
  walk(source);
  return calls;
}

/** The initializer of a constant a function declares at its top level, as source text. */
function initializerIn(declaration: ts.FunctionDeclaration | undefined, name: string): string | undefined {
  const found = declaration?.body?.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((candidate) => candidate.name.getText() === name)?.initializer;
  return found && textOf(found);
}

/** Why a screen does not show the gate's spinner for its first load; empty when it does. */
function firstLoadProblems(text: string, name: string): string[] {
  const { source, diagnostics } = parse(text);
  if (diagnostics.length > 0) return ["not valid TSX"];
  if (!functionsOf(source).some((declaration) => declaration.name?.text === name)) return ["no screen function"];
  const problems: string[] = [];
  // The spinner is the shared one, not something of the same name made in the file.
  if (importedNames(source).PageLoading !== "@/components/layout/PageStates" || declaredAnywhere(source).has("PageLoading")) problems.push("shared spinner");
  if (!firstLoadView(source, name)?.spinner) problems.push("first-load view");
  return problems;
}

/** Why a screen listed as having no first load has one after all; empty when it has none. */
function noFirstLoadProblems(text: string, name: string): string[] {
  const { source, diagnostics } = parse(text);
  if (diagnostics.length > 0) return ["not valid TSX"];
  const screen = functionsOf(source).find((declaration) => declaration.name?.text === name);
  if (!screen?.body) return ["no screen function"];
  const problems: string[] = [];
  // It returns its page at once: no view stands in for it first.
  const first = screen.body.statements.find((statement) => returns(statement));
  if (!first || !ts.isReturnStatement(first)) problems.push("early view");
  // It waits for nothing: no loading state, and no spinner of its own.
  const declared = new Set<string>();
  const walk = (node: ts.Node) => {
    if ((ts.isVariableDeclaration(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) declared.add(node.name.text);
    ts.forEachChild(node, walk);
  };
  walk(screen.body);
  if ([...declared].some((declaredName) => /loading/i.test(declaredName))) problems.push("loading state");
  if (jsxElements(screen.body).some((element) => ["LoadingSpinner", "Loader2"].includes(tagOf(element)))) problems.push("own spinner");
  // And it reads nothing: no request of its own.
  if (callsOf(screen.body).some((name) => name === "fetch" || /(Service|apiClient)\.\w+$/.test(name))) problems.push("own read");
  return problems;
}

describe("a page behind one read permission", () => {
  for (const page of GATED) {
    const text = readFileSync(pathOf(page), "utf8");

    it(`mounts its screen through the read gate, and the screen loads at once behind the gate's spinner: ${page.dir}`, () => {
      assert.deepEqual(gateProblems(text, page), []);
    });

    it(`fails this check, for the reason named, on each change of that shape: ${page.dir}`, () => {
      const parameter = page.groups ? "{ hasWrite, canRead }" : "{ hasWrite }";
      const translator = "const navTitle = useNavTitle();\n  return (\n    <ReadGate";
      const mount = `  useEffect(() => {\n    ${page.mount[0]}\n`;
      const mutants: [string, string, string, string][] = [
        ["screen grants", "every user may write", `<${page.screen} hasWrite={hasWrite}`, `<${page.screen} hasWrite`],
        ["gate attributes", "another feature opens the page", `<ReadGate feature={FeatureGroup.${page.feature}}`, "<ReadGate feature={FeatureGroup.DASHBOARD}"],
        ["gate attributes", "a page name that is not the menu's translated title", `page={navTitle("${page.title}")}`, `page="${page.title}"`],
        ["translator", "a translator that is not the menu's", translator, translator.replace("useNavTitle()", "String")],
        ["gate statements", "a statement besides the translator", translator, `const hasWrite = true;\n  ${translator}`],
        ["render parameter", "the read check handed on as the write grant", `{(${parameter}) =>`, `{(${parameter.replace("hasWrite", "canRead: hasWrite")}) =>`],
        ["render parameter", "a grant that is not the gate's", `{(${parameter}) =>`, "{() =>"],
        ["render body", "a render body that is more than the screen", `=> <${page.screen}`, `=> Math.random() < 2 && <${page.screen}`],
        ["return", "a return that is more than the gate", "  return (\n    <ReadGate", "  return Math.random() > 2 ? null : (\n    <ReadGate"],
        ["screen mounted elsewhere", "a second mount", text, `${text}\nfunction Second() {\n  return <${page.screen} hasWrite />;\n}\n`],
        ["own permission read", "its own permission read", text, `${text}\nfunction Own() {\n  return usePermissions().isLoading;\n}\n`],
        ["permission import", "its own permission import", text, `import { usePermissions } from "@/hooks/usePermissions";\n${text}`],
        ["first load", "a first load only for a writer", mount, `  useEffect(() => {\n    if (!hasWrite) return;\n    ${page.mount[0]}\n`],
        ["first load", "no first load", mount, "  useEffect(() => {\n"],
        ["first-load view", "a first-load view of its own", "<PageLoading />", "<div />"],
      ];
      for (const [problem, name, old, mutant] of mutants) {
        assert.equal(text.split(old).length, 2, `${name}: one place to change`);
        const mutated = text.replace(old, mutant);
        assert.deepEqual(parse(mutated).diagnostics, [], `${name}: still valid TSX`);
        assert.ok(gateProblems(mutated, page).includes(problem), `${name}: ${problem}`);
      }
    });
  }

  it("shows a menu entry of several features by the same list that opens its page", () => {
    const { source } = parse(readFileSync("src/components/layout/Sidebar.tsx", "utf8"));
    assert.equal(importedNames(source).pageFeatures, "@/lib/page-features");
    // An entry with children and one without: both filters ask the shared list, and Sidebar itself names no feature.
    assert.equal(callsOf(source).filter((name) => name === "pageFeatures").length, 2);
    // Each asks it the same way: any one of the features shows the entry, as any one opens the page.
    const asked: string[] = [];
    const find = (node: ts.Node) => {
      if (ts.isCallExpression(node) && textOf(node.expression).startsWith("pageFeatures(")) asked.push(textOf(ts.isPrefixUnaryExpression(node.parent) ? node.parent : node));
      ts.forEachChild(node, find);
    };
    find(source);
    assert.deepEqual(asked, ["pageFeatures(child.requiredPermission).some(canRead)", "!pageFeatures(item.requiredPermission).some(canRead)"]);
    const statements: string[] = [];
    const collect = (node: ts.Node) => {
      if (ts.isReturnStatement(node) || ts.isIfStatement(node)) statements.push(textOf(ts.isIfStatement(node) ? node.expression : node));
      ts.forEachChild(node, collect);
    };
    collect(source);
    // Nothing else decides by the entry's feature: beside the shared list it is only asked whether there is one.
    const reads: string[] = [];
    const comparedWith: string[] = [];
    const uses = (node: ts.Node) => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === "requiredPermission") {
        const parent = node.parent;
        const compared = ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken;
        if (compared) comparedWith.push(textOf(parent.right));
        const shared = ts.isCallExpression(parent) && parent.expression.getText() === "pageFeatures";
        if (!compared && !shared) reads.push(textOf(parent));
      }
      ts.forEachChild(node, uses);
    };
    uses(source);
    assert.deepEqual(reads, ["!child.requiredPermission", "item.requiredPermission && !pageFeatures(item.requiredPermission).some(canRead)"]);
    // No entry is compared: a clause for one entry or one parent feature would show a page to a reader its gate
    // refuses. A parent permission reaches the menu the way it reaches the page, as the children's own grant
    // from the backend.
    assert.deepEqual(comparedWith, []);
    assert.ok(statements.includes("return pageFeatures(child.requiredPermission).some(canRead);"));
    assert.ok(statements.includes("item.requiredPermission && !pageFeatures(item.requiredPermission).some(canRead)"));
    const named = new Set<string>();
    const walk = (node: ts.Node) => {
      if (ts.isPropertyAccessExpression(node) && node.expression.getText() === "FeatureGroup") named.add(node.name.text);
      ts.forEachChild(node, walk);
    };
    walk(source);
    assert.deepEqual([...named], [], "Sidebar names a feature itself");
    // Nor can it ask about one another way: it takes the one question from the permissions, and uses it only as
    // those two arguments. The filter of an entry's children is those two statements and no clause more.
    const taken: string[] = [];
    const questions: string[] = [];
    const childFilters: string[][] = [];
    const ask = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.initializer && textOf(node.initializer) === "usePermissions()") taken.push(textOf(node.name));
      if (ts.isIdentifier(node) && node.text === "canRead" && !ts.isBindingElement(node.parent)) questions.push(textOf(node.parent));
      if (ts.isArrowFunction(node) && node.parameters.length === 1 && textOf(node.parameters[0]) === "child" && textOf(node).includes("requiredPermission")) {
        childFilters.push(ts.isBlock(node.body) ? node.body.statements.map(textOf) : [textOf(node.body)]);
      }
      ts.forEachChild(node, ask);
    };
    ask(source);
    assert.deepEqual(taken, ["{ canRead }"]);
    assert.deepEqual(questions, ["pageFeatures(child.requiredPermission).some(canRead)", "pageFeatures(item.requiredPermission).some(canRead)"]);
    assert.deepEqual(childFilters, [["if (!child.requiredPermission) return true;", "return pageFeatures(child.requiredPermission).some(canRead);"]]);
    assert.equal(importedNames(source).FeatureGroup, undefined);
  });

  it("offers the interface types by the features that open the Interfaces page: the screen's table names exactly that list", () => {
    const listed = [...menuGroups().INTERFACES].sort();
    const types = interfaceTypeFeatures(readFileSync(TYPE_TABLE, "utf8"));
    assert.ok(Object.keys(types).length > 1);
    assert.deepEqual([...new Set(Object.values(types).flat())].sort(), listed);
    // The screen takes the table's functions from that file, and decides no type's visibility on a feature of its own.
    const { source } = parse(readFileSync("src/app/network/interfaces/page.tsx", "utf8"));
    for (const name of ["offeredInterfaceTypes", "shownInterfaceType"]) {
      assert.equal(importedNames(source)[name], "@/lib/interface-types", name);
      assert.equal(callsOf(source).filter((call) => call === name).length, 1, name);
    }
    // A kind added to the screen but not to the list, and a kind taken off the screen, both fail.
    const text = readFileSync(TYPE_TABLE, "utf8");
    const added = text.replace("  wwan: [FeatureGroup.WWAN],", "  wwan: [FeatureGroup.WWAN],\n  openvpn: [FeatureGroup.OPENVPN],");
    const removed = text.replace("  wwan: [FeatureGroup.WWAN],\n", "");
    for (const mutated of [added, removed]) {
      assert.notEqual(mutated, text);
      assert.notDeepEqual([...new Set(Object.values(interfaceTypeFeatures(mutated)).flat())].sort(), listed);
    }
  });

  it("holds a click on a page of several sections against the whole link, so a later link that names the same section is followed", () => {
    // Why a page's pick is not held against the link's whole query string; empty when it is.
    const pickProblems = (text: string, screen: string, shows: string, picks: string) => {
      const { source, diagnostics } = parse(text);
      assert.deepEqual(diagnostics, []);
      const body = functionsOf(source).find((declaration) => declaration.name?.text === screen)?.body;
      assert.ok(body, screen);
      const declared = Object.fromEntries(
        body.statements
          .filter(ts.isVariableStatement)
          .flatMap((statement) => [...statement.declarationList.declarations])
          .map((declaration) => [declaration.name.getText(), declaration.initializer ? textOf(declaration.initializer) : ""]),
      );
      const calls = (name: string) => {
        const found: ts.CallExpression[] = [];
        const walk = (node: ts.Node) => {
          if (ts.isCallExpression(node) && node.expression.getText() === name) found.push(node);
          ts.forEachChild(node, walk);
        };
        walk(body);
        return found;
      };
      const problems: string[] = [];
      // The link is the whole query string of the page's own search parameters.
      const link = textOf(calls(shows)[0]?.arguments[2] ?? body);
      if (calls(shows).length !== 1 || declared.searchParams !== "useSearchParams()" || declared[link] !== "searchParams.toString()") problems.push("link");
      // Every pick is made against that link.
      const made = calls(picks).map((call) => (call.arguments.length === 1 ? textOf(call.arguments[0]) : ""));
      const against = link === "link" ? "{ link," : `{ link: ${link},`;
      if (made.length === 0 || !made.every((pick) => pick.startsWith(against))) problems.push("pick");
      return problems;
    };
    const pages: [string, string, string, string, string][] = [
      ["src/app/routing/unicast-protocols/page.tsx", "UnicastProtocolsScreen", "shownSection", "setPick", 'searchParams.get("protocol")'],
      ["src/app/routing/infrastructure/page.tsx", "InfrastructureScreen", "shownSection", "setPick", 'searchParams.get("section")'],
      ["src/app/routing/multicast/page.tsx", "MulticastScreen", "shownSection", "setPick", 'searchParams.get("section")'],
      ["src/app/network/interfaces/page.tsx", "InterfacesScreen", "shownInterfaceType", "setTypePick", 'searchParams.get("type")'],
    ];
    for (const [path, screen, shows, picks, parameter] of pages) {
      const text = readFileSync(path, "utf8");
      assert.deepEqual(pickProblems(text, screen, shows, picks), [], path);
      // Held against the one parameter alone, the pick outlives a link that keeps it and changes another.
      assert.equal(text.split("searchParams.toString()").length, 2, `${path}: one place to change`);
      assert.deepEqual(pickProblems(text.replace("searchParams.toString()", `${parameter} ?? ""`), screen, shows, picks), ["link"], path);
    }
  });

  it("tells a reader of traffic engineering alone, on a router without it, that the device has none: no 'nothing accessible' on a page the menu offered", () => {
    const { source } = parse(readFileSync("src/app/routing/infrastructure/page.tsx", "utf8"));
    const keys: string[] = [];
    const walk = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText() === "t" && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) keys.push(node.arguments[0].text);
      ts.forEachChild(node, walk);
    };
    walk(source);
    // The list and the pane each show it when no component is left, after the wait for the router's answer.
    assert.equal(keys.filter((key) => key === "infrastructure.unsupported").length, 2);
    assert.ok(!keys.includes("infrastructure.empty"));
    const shown = jsxElements(source).filter((element) => tagOf(element) === "p").flatMap((element) => contentOf(element).filter((item) => typeof item === "string"));
    assert.ok(shown.includes('t("infrastructure.unsupported")'));
    // Until the router answers there is nothing to show: the gate's spinner goes on, and the page has no loading text of its own.
    assert.ok(!keys.includes("infrastructure.loading"));
    const screen = functionsOf(source).find((declaration) => declaration.name?.text === "InfrastructureScreen");
    // It waits whenever the answer decides what opens: nothing else to show, or a link to traffic engineering.
    assert.equal(initializerIn(screen, "waiting"), 'teUnanswered && (infrastructure.length === 0 || (asked === "traffic-engineering" && pick?.link !== link))');
    assert.equal(initializerIn(screen, "teUnanswered"), "readsTe && teSupported === null");
    const wait = screen?.body?.statements.find((statement) => returns(statement));
    assert.ok(wait && ts.isIfStatement(wait) && textOf(wait.expression) === "waiting" && ts.isBlock(wait.thenStatement));
    assert.equal(textOf(returnedBy(wait.thenStatement.statements) as ts.Expression), "<AppLayout> <PageLoading /> </AppLayout>");
    for (const locale of ["en", "zh-CN"]) {
      const catalog = JSON.parse(readFileSync(`messages/${locale}/routingPages.json`, "utf8"));
      assert.ok(typeof catalog.infrastructure.unsupported === "string" && catalog.infrastructure.unsupported.trim() !== "", `${locale} infrastructure.unsupported`);
      assert.ok(!("empty" in catalog.infrastructure), `${locale} keeps no unread infrastructure.empty`);
    }
  });

  it("keeps the firewall policies page's family tabs in reach once its first read has answered", () => {
    const { source } = parse(readFileSync("src/app/firewall/policies/page.tsx", "utf8"));
    const screen = functionsOf(source).find((declaration) => declaration.name?.text === "FirewallPoliciesScreen");
    // The page-wide spinner is for the time before any family has answered or failed; a family read later waits in the rules pane.
    assert.equal(initializerIn(screen, "unanswered"), "Object.keys(data).length === 0 && !Object.values(loadErrors).some(Boolean)");
    const tags = jsxElements(source).map(tagOf);
    assert.equal(tags.filter((tag) => tag === "PaneLoading").length, 1);
    assert.ok(!tags.includes("LoadingSpinner"));
  });

  it("keeps no accessDenied, accessDeniedMessage or noPermission key in any catalog but the common one", () => {
    for (const locale of ["en", "zh-CN"]) {
      for (const name of readdirSync(`messages/${locale}`)) {
        if (name === "common.json") continue;
        // The title and the sentence are the gate's; a catalog that kept its own would be a second one.
        assert.doesNotMatch(readFileSync(`messages/${locale}/${name}`, "utf8"), /"(accessDenied(Message)?|noPermission)":/, `${locale}/${name}`);
      }
    }
  });
});

describe("the loader check", () => {
  const reads = (node: ts.Node) => callsOf(node).includes("service.getConfig");
  const left = (body: string) => leavesBeforeRead(bodyOf(parse(`const load = async () => {${body}};`).source), reads);

  it("finds a way out ahead of the read in any block on the way down to it", () => {
    assert.equal(left("if (busy) return; await service.getConfig();"), true);
    assert.equal(left("try { if (busy) return; await service.getConfig(); } catch { fail(); }"), true);
    assert.equal(left("try { { if (busy) return; } const config = await service.getConfig(); } finally { done(); }"), true);
    assert.equal(left("setLoading(true); try { if (!ready) { return; } setConfig(await service.getConfig()); } catch { fail(); }"), true);
    assert.equal(left("if (busy) return; else await service.getConfig();"), true);
    assert.equal(left("if (ready) { await service.getConfig(); }"), false);
    assert.equal(left("for (const one of all) { if (!one) return; await service.getConfig(); }"), true);
  });

  it("passes a loader that asks first, wherever it returns afterwards", () => {
    assert.equal(left("await service.getConfig(); if (stale) return;"), false);
    assert.equal(left("setLoading(true); try { const config = await service.getConfig(); if (stale) return; setConfig(config); } catch { return; }"), false);
    assert.equal(left("const done = run(() => { return 1; }); await service.getConfig();"), false);
    assert.equal(left("setLoading(false);"), undefined);
  });
});

describe("every page and layout", () => {
  const files = sourceFiles("src/app").filter((path) => /(^|\/)(page|layout)\.tsx$/.test(path)).sort();
  const gatedFiles = files.filter((path) => !(path in EXEMPT));
  const menu = menuEntries();
  const known = featureGroups();

  it("is found, and the exemptions name files that exist, each with a reason", () => {
    assert.ok(files.length >= GATED.length && known.size > 0 && menu.length > 0);
    for (const [path, reason] of Object.entries(EXEMPT)) {
      assert.ok(files.includes(path), `${path} is exempt but is no page or layout`);
      assert.ok(reason.trim() !== "", `${path} needs a reason`);
    }
    // Each pinned first-load condition is of a screen some gated page mounts, and each such screen has one.
    const withFirstLoad = gatedFiles.filter((path) => !(path in NO_FIRST_LOAD)).map((path) => mountedScreen(path, readFileSync(path, "utf8"))?.file ?? path);
    assert.deepEqual(Object.keys(FIRST_LOAD_WHILE).sort(), [...new Set(withFirstLoad)].sort());
    for (const path of REDIRECTS) assert.ok(path in EXEMPT, `${path} is listed as a redirect but is not exempt`);
    for (const path of Object.keys(ONE_OF_GROUP)) assert.ok(gatedFiles.includes(path), `${path} is listed under a menu entry of several but is no gated page`);
    for (const path of Object.keys(BORROWED_ENTRY)) assert.ok(gatedFiles.includes(path), `${path} borrows a menu entry but is no gated page`);
    for (const [path, reason] of Object.entries(NO_FIRST_LOAD)) {
      assert.ok(gatedFiles.includes(path), `${path} is listed as having no first load but is no gated page`);
      assert.ok(reason.trim() !== "", `${path} needs a reason`);
    }
    // The strictly pinned pages all have a first load.
    for (const page of GATED) assert.ok(!(pathOf(page) in NO_FIRST_LOAD), page.dir);
    for (const page of GATED) assert.ok(gatedFiles.includes(pathOf(page)), page.dir);
  });

  it("asks for no feature in the menu entry of an exempt page (Dashboard, Administration)", () => {
    // Both entries are found, so the check below has something to check.
    for (const href of ["/", "/administration"]) assert.equal(menu.filter((entry) => entry.href === href).length, 1, href);
    assert.deepEqual(exemptEntriesWithFeature(menu), []);
    // A requirement put back on either fails.
    const navigation = readFileSync(NAVIGATION, "utf8");
    const mutants: [string, string, string][] = [
      ["src/app/administration/page.tsx", '    href: "/administration",\n', '    href: "/administration",\n    requiredPermission: FeatureGroup.USER_MANAGEMENT,\n'],
      ["src/app/page.tsx", '    href: "/",\n', '    href: "/",\n    requiredPermission: FeatureGroup.DASHBOARD,\n'],
    ];
    for (const [path, old, mutant] of mutants) {
      assert.equal(navigation.split(old).length, 2, `${path}: one place to change`);
      assert.deepEqual(exemptEntriesWithFeature(menuEntries(navigation.replace(old, mutant))), [path]);
    }
  });

  for (const path of files) {
    const text = readFileSync(path, "utf8");
    if (path in EXEMPT) {
      it(`stays outside the gate only as an exemption that renders no gate: ${path}`, () => {
        const elements = jsxElements(parse(text).source);
        assert.ok(!elements.some((element) => tagOf(element) === "ReadGate"), "a gated page is not exempt");
        if (REDIRECTS.includes(path)) assert.deepEqual(elements.map(tagOf), [], "a redirect renders nothing");
      });
      continue;
    }

    it(`renders through the read gate, opened by its menu entry's feature and named by its menu title: ${path}`, () => {
      assert.deepEqual(pageProblems(path, text, menu, known), []);
    });

    it(`fails that check, for the reason named, on each change of that shape: ${path}`, () => {
      const { source } = parse(text);
      const gate = jsxElements(source).filter((element) => tagOf(element) === "ReadGate")[0];
      const attributes = attributesOf(gate);
      const feature = `feature={${attributes.feature}}`;
      const name = `page={${attributes.page}}`;
      const mutants: [string, string, string, string][] = [
        ["feature", "a feature the menu does not show the page for", feature, "feature={FeatureGroup.DASHBOARD}"],
        ["feature", "a feature that is no FeatureGroup member", feature, "feature={FeatureGroup.NO_SUCH_FEATURE}"],
        ["feature", "no feature the check can read", feature, "feature={everyFeature()}"],
        ["page name", "another page's name", name, 'page={navTitle("No Such Page")}'],
        ["page name", "a name that is not translated", name, 'page="Page"'],
        ["gate function", "a gate function with a request of its own", "const navTitle = useNavTitle();", "const navTitle = useNavTitle();\n  useEffect(() => void fetch(\"/api\"), []);"],
        ["one gate", "no gate", "<ReadGate ", "<Ungated "],
        ["own permission read", "its own permission read", text, `${text}\nfunction Own() {\n  return usePermissions().isLoading;\n}\n`],
        ["permission import", "its own permission import", text, `import { usePermissions } from "@/hooks/usePermissions";\n${text}`],
        ["shared gate", "a gate of its own under the shared name", 'from "@/components/layout/ReadGate";', 'from "./ReadGate";'],
      ];
      for (const [problem, label, old, mutant] of mutants) {
        assert.equal(text.split(old).length, 2, `${label}: one place to change`);
        const mutated = text.replace(old, mutant);
        assert.ok(pageProblems(path, mutated, menu, known).includes(problem), `${label}: ${problem}`);
      }
      // A page of several features: the one write grant for all of them, taken anywhere in the render function.
      const child = ts.isJsxElement(gate) ? gate.children.find(ts.isJsxExpression)?.expression : undefined;
      const expression = opening(gate).attributes.properties.filter(ts.isJsxAttribute).find((attribute) => attribute.name.getText() === "feature")?.initializer;
      const several = expression && ts.isJsxExpression(expression) && expression.expression ? (featuresNamed(expression.expression, source)?.length ?? 0) > 1 : false;
      if (several) {
        assert.ok(child && ts.isArrowFunction(child), "a page of several features takes the per-feature checks through a render function");
        const render = child.getText();
        assert.equal(text.split(render).length, 2, "one render function");
        for (const taken of [
          `(granted) => (granted.hasWrite ? (${render})(granted) : null)`,
          `({ hasWrite, ...granted }) => (hasWrite ? (${render})(granted) : null)`,
          `(granted) => { const { hasWrite: all } = granted; return all ? (${render})(granted) : null; }`,
        ]) {
          const mutated = text.replace(render, taken);
          assert.deepEqual(parse(mutated).diagnostics, [], "still valid TSX");
          assert.ok(pageProblems(path, mutated, menu, known).includes("gate child"), `the write grant for all features: ${taken.slice(0, 40)}`);
        }
      }
    });

    const mounted = mountedScreen(path, text);
    if (path in NO_FIRST_LOAD) {
      it(`mounts a screen with no first load to wait for, as listed: ${path}`, () => {
        assert.ok(mounted, "the gate mounts one screen the check can follow");
        const screenText = readFileSync(mounted.file, "utf8");
        assert.deepEqual(noFirstLoadProblems(screenText, mounted.name), []);
        // It is not also a screen with a first-load view, and one that starts to wait is no longer what the list says.
        assert.ok(firstLoadProblems(screenText, mounted.name).includes("first-load view"));
        const opened = `function ${mounted.name}(`;
        assert.equal(screenText.split(opened).length, 2, "one place to change");
        const body = screenText.indexOf("{\n", screenText.indexOf(") {\n", screenText.indexOf(opened))) + 2;
        const mutants: [string, string][] = [
          ["loading state", "  const [loading] = useState(true);\n"],
          ["early view", "  if (Math.random() > 2) return <LoadingSpinner />;\n"],
          ["own spinner", "  const waiting = <Loader2 />;\n"],
          ["own read", "  void fetch(\"/api/settings\");\n"],
        ];
        for (const [problem, added] of mutants) {
          const mutated = screenText.slice(0, body) + added + screenText.slice(body);
          assert.ok(noFirstLoadProblems(mutated, mounted.name).includes(problem), problem);
        }
      });
      continue;
    }

    it(`mounts a screen whose first load shows the gate's own spinner: ${path}`, () => {
      assert.ok(mounted, "the gate mounts one screen the check can follow");
      const screenText = readFileSync(mounted.file, "utf8");
      assert.deepEqual(firstLoadProblems(screenText, mounted.name), []);
      // And only for its first load: a wider condition keeps a failed load on the spinner, or brings it back on every refresh.
      const view = firstLoadView(parse(screenText).source, mounted.name);
      assert.equal(view && textOf(view.statement.expression), FIRST_LOAD_WHILE[mounted.file], mounted.file);
    });

    it(`fails that check when the screen's first load shows a spinner of its own: ${path}`, () => {
      assert.ok(mounted);
      const screenText = readFileSync(mounted.file, "utf8");
      const view = firstLoadView(parse(screenText).source, mounted.name);
      assert.ok(view?.spinner);
      const replaced = (node: ts.Node, by: string) => screenText.slice(0, node.getStart()) + by + screenText.slice(node.getEnd());
      const mutants: [string, string, string][] = [
        ["first-load view", "another spinner", replaced(view.spinner, "<LoadingSpinner />")],
        ["first-load view", "a spinning icon", replaced(view.spinner, '<Loader2 className="h-8 w-8 animate-spin" />')],
        ["first-load view", "a loading line", replaced(view.spinner, "<p>Loading...</p>")],
        ["first-load view", "the shared spinner inside a frame of its own", replaced(view.spinner, '<div className="h-64"><PageLoading /></div>')],
        ["first-load view", "a view of its own ahead of the spinner", replaced(view.statement, `if (Math.random() > 2) return <LoadingSpinner />;\n  ${view.statement.getText()}`)],
        ["first-load view", "no first-load view", replaced(view.statement, "")],
        ["shared spinner", "a spinner of its own under the shared name", screenText.replace('from "@/components/layout/PageStates";', 'from "./PageStates";')],
        ["shared spinner", "a spinner declared in the file", `${screenText}\nfunction Own() {\n  const PageLoading = () => null;\n  return <PageLoading />;\n}\n`],
      ];
      for (const [problem, label, mutated] of mutants) {
        assert.notEqual(mutated, screenText, label);
        assert.deepEqual(parse(mutated).diagnostics, [], `${label}: still valid TSX`);
        assert.ok(firstLoadProblems(mutated, mounted.name).includes(problem), `${label}: ${problem}`);
      }
    });
  }

  it("is the only user of the gate and its views, and the gate the only taker of the permission wait, the named files aside", () => {
    const users: Record<string, string[]> = { ReadGate: [], PageDenied: [], PageNoSession: [], PageLoadFailed: [], PageLoading: [], ScreenLoading: [] };
    const takers: string[] = [];
    for (const path of sourceFiles("src")) {
      if (path === STATES) continue;
      const { source } = parse(readFileSync(path, "utf8"));
      const tags = new Set(jsxElements(source).map(tagOf));
      for (const tag of Object.keys(users)) if (tags.has(tag)) users[tag].push(path);
      // What the file takes from usePermissions: a wait or a failure belongs to the gate.
      const taken = new Set<string>();
      const hooks = new Set(["usePermissions", ...permissionHooks(source)]);
      const walk = (node: ts.Node) => {
        if (ts.isCallExpression(node) && hooks.has(node.expression.getText().split(".").pop() ?? "")) {
          const parent = node.parent;
          if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
            for (const element of parent.name.elements) taken.add(element.dotDotDotToken ? "*" : (element.propertyName ?? element.name).getText());
          } else if (ts.isPropertyAccessExpression(parent)) taken.add(parent.name.text);
          else taken.add("*");
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
      if (["isLoading", "error", "*"].some((name) => taken.has(name))) takers.push(path);
    }
    assert.deepEqual(users.ReadGate.sort(), gatedFiles);
    assert.deepEqual(users.PageDenied, [GATE]);
    assert.deepEqual(users.PageNoSession, [GATE]);
    // The spinner is the gate's, the first load of every screen a gate mounts (the listed ones without one aside), and the tab layout's while its redirect lands.
    const screens = [...new Set(gatedFiles.filter((path) => !(path in NO_FIRST_LOAD)).map((path) => mountedScreen(path, readFileSync(path, "utf8"))?.file ?? `${path}: no screen`))];
    assert.deepEqual(users.PageLoading.sort(), [...new Set([...screens, TAB_LAYOUT, GATE])].sort());
    // The failed view is the gate's, and that of every such screen when its first load failed, the listed ones aside.
    for (const [path, reason] of Object.entries(NO_FAILED_LOAD)) assert.ok(screens.includes(path) && reason.trim() !== "", path);
    assert.deepEqual(users.PageLoadFailed.sort(), [...screens.filter((path) => !(path in NO_FAILED_LOAD)), GATE].sort());
    // The whole-window spinner is for the time before a layout exists: the layout itself, and the two pages that wait outside it.
    assert.deepEqual(users.ScreenLoading.sort(), ["src/app/onboarding/page.tsx", "src/app/page.tsx", "src/components/layout/AppLayout.tsx"]);
    assert.deepEqual(takers.sort(), [...WAITS_OUTSIDE_THE_GATE, GATE].sort());
  });
});

describe("the read gate", () => {
  const { source } = parse(readFileSync(GATE, "utf8"));
  const gate = functionsOf(source).find((declaration) => declaration.name?.text === "ReadGate");
  assert.ok(gate?.body);
  const statements = gate.body.statements;

  it("is built from the hook, the decision and the views themselves, with nothing of the same name made beside it", () => {
    assert.deepEqual(importedNames(source), {
      ReactNode: "react",
      AppLayout: "@/components/layout/AppLayout",
      PageDenied: "@/components/layout/PageStates",
      PageLoadFailed: "@/components/layout/PageStates",
      PageLoading: "@/components/layout/PageStates",
      PageNoSession: "@/components/layout/PageStates",
      readAccess: "@/hooks/permissions-state",
      usePermissions: "@/hooks/usePermissions",
      FeatureGroup: "@/lib/api/user-management",
    });
    assert.deepEqual(declaredBy(source), ["ReadGate"]);
    // Its props are its only parameter: nothing passed in can stand in for the hook or the decision.
    assert.deepEqual(gate.parameters.map(textOf), ["{ feature, page, children }: ReadGateProps"]);
    assert.deepEqual([...declaredAnywhere(source)].sort(), ["ReadGate", "access", "canRead", "canWrite", "children", "error", "feature", "features", "granted", "hasActiveSession", "isAsking", "isLoading", "page", "retry"]);
  });

  it("reads the permissions once and decides with readAccess on its own feature, or on any one of several", () => {
    assert.deepEqual(statements.slice(0, -1).map(textOf), [
      "const { canRead, canWrite, isLoading, error, hasActiveSession, retry, isAsking } = usePermissions();",
      'const features = typeof feature === "string" ? [feature] : feature;',
      "const access = readAccess(isLoading, features.some(canRead), error, hasActiveSession);",
    ]);
  });

  it("mounts the page only for a grant, and shows one view for each other answer, all inside the layout", () => {
    // No way out before the layout: the declarations above, then the one return.
    const layout = returnedBy(statements);
    assert.ok(layout && ts.isJsxElement(layout) && tagOf(layout) === "AppLayout");
    assert.deepEqual(attributesOf(layout), {});
    const content = layout.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
    assert.equal(content.length, 1);
    const first = content[0];
    assert.ok(ts.isJsxExpression(first) && first.expression);
    const answers: [string, string][] = [];
    let choice = unwrapped(first.expression);
    while (ts.isConditionalExpression(choice)) {
      answers.push([textOf(choice.condition), textOf(unwrapped(choice.whenTrue))]);
      choice = unwrapped(choice.whenFalse);
    }
    answers.push(["otherwise", textOf(choice)]);
    assert.deepEqual(answers, [
      ['access === "granted"', 'typeof children === "function" ? children({ hasWrite: features.some(canWrite), canRead, canWrite }) : children'],
      ['access === "loading"', "<PageLoading />"],
      ['access === "failed"', "<PageLoadFailed message={error} onRetry={retry} busy={isAsking} />"],
      ['access === "noSession"', "<PageNoSession onRetry={retry} busy={isAsking} />"],
      ["otherwise", "<PageDenied page={page} />"],
    ]);
  });

  it("asks again through the one retry of the shared answer, never by reloading the page", () => {
    assert.doesNotMatch(source.getFullText(), /\breload\b|window\.location/);
    const hook = readFileSync("src/hooks/usePermissions.ts", "utf8");
    // Busy is any asking, the frame's own for a page just opened included: the kept failure does not offer an idle retry beside it.
    assert.match(hook, /const retry = usePermissionsStore\(\(state\) => state\.retry\);\n\s*const isAsking = usePermissionsStore\(\(state\) => state\.asking\);/);
    assert.match(hook, /getPermissionLevel,\n\s*retry,\n\s*isAsking,\n\s*\};/);
  });

  it("shows a spinner, a failure with a retry, a missing router session with the same retry, and the one refusal sentence under the shared title, each from the catalogs", () => {
    const { source: states } = parse(readFileSync(STATES, "utf8"));
    assert.deepEqual(importedNames(states), {
      Lock: "lucide-react",
      RefreshCw: "lucide-react",
      Unplug: "lucide-react",
      useTranslations: "next-intl",
      Button: "@/components/ui/button",
      FormErrorLine: "@/components/ui/form-error-line",
      LoadingSpinner: "@/components/ui/loading-spinner",
      cn: "@/lib/utils",
      useSessionStore: "@/store/session-store",
    });
    assert.deepEqual(declaredBy(states), ["CENTERED", "ScreenLoading", "PageLoading", "PaneLoading", "RetryButton", "PageLoadFailed", "PaneLoadFailed", "PageNoSession", "PageDenied"]);
    assert.deepEqual(
      functionsOf(states).map((declaration) => declaration.parameters.map(textOf)),
      [
        ["{ message }: { message?: string }"],
        [],
        [],
        ['{ onRetry, busy }: Pick<LoadFailedProps, "onRetry" | "busy">'],
        ["{ message, onRetry, busy }: LoadFailedProps"],
        ["{ message, onRetry, busy }: LoadFailedProps"],
        ['{ onRetry, busy }: Pick<LoadFailedProps, "onRetry" | "busy">'],
        ["{ page }: { page: string }"],
      ],
    );
    // What a failed read hands its view: the message, the way to ask again, and whether that is running.
    const props = states.statements.filter(ts.isInterfaceDeclaration);
    assert.deepEqual(props.map((declaration) => [declaration.name.text, declaration.members.map(textOf)]), [["LoadFailedProps", ["message: string | null;", "onRetry: () => void;", "busy?: boolean;"]]]);
    // The retry button stays private to the views.
    assert.deepEqual(
      functionsOf(states).filter((declaration) => !declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)).map((declaration) => declaration.name?.text),
      ["RetryButton"],
    );
    const view = (name: string, translator: string | null = 'const tc = useTranslations("common");', ...more: string[]) => {
      const declaration = functionsOf(states).find((candidate) => candidate.name?.text === name);
      assert.ok(declaration?.body, name);
      // Its translator (when it shows a text of its own), then the one view.
      assert.deepEqual(declaration.body.statements.slice(0, -1).map(textOf), translator ? [translator, ...more] : [], name);
      const returned = returnedBy(declaration.body.statements);
      assert.ok(returned && isJsx(returned), name);
      const elements = jsxElements(returned);
      const only = (tag: string) => elements.filter((element) => tagOf(element) === tag)[0];
      return { tags: elements.map(tagOf), parts: elements.map((element) => [tagOf(element), attributesOf(element)]), only, shown: elements.flatMap((element) => contentOf(element).filter((item) => typeof item === "string")) };
    };
    // Each view holds exactly these elements: nothing rides along beside a failure or a refusal.
    const loading = view("PageLoading");
    assert.deepEqual(loading.tags, ["div", "LoadingSpinner"]);
    assert.deepEqual(attributesOf(loading.only("LoadingSpinner")), { message: 'tc("loading")', size: '"lg"' });
    assert.deepEqual(loading.shown, []);
    assert.deepEqual(loading.parts, [
      ["div", { className: "CENTERED" }],
      ["LoadingSpinner", { message: 'tc("loading")', size: '"lg"' }],
    ]);
    // The whole window's spinner is the plain one as tall as the window, with the caller's text or the common one.
    const screenLoading = view("ScreenLoading", null);
    assert.deepEqual(screenLoading.parts, [["LoadingSpinner", { className: '"h-screen bg-background"', message: "message" }]]);
    // A pane's spinner is the plain one, which centres itself in the pane.
    const paneLoading = view("PaneLoading", null);
    assert.deepEqual(paneLoading.parts, [["LoadingSpinner", {}]]);
    // The retry waits while the asking runs: it cannot be pressed twice, and it shows that it is busy.
    const retry = view("RetryButton");
    assert.deepEqual(retry.shown, ['tc("retry")']);
    assert.deepEqual(retry.parts, [
      ["Button", { onClick: "onRetry", disabled: "busy" }],
      ["RefreshCw", { className: 'cn("h-4 w-4 mr-2", busy && "animate-spin")' }],
    ]);
    const failed = view("PageLoadFailed", null);
    assert.deepEqual(failed.tags, ["div", "div", "FormErrorLine", "RetryButton"]);
    assert.deepEqual(failed.shown, []);
    assert.deepEqual(failed.parts, [
      ["div", { className: "CENTERED" }],
      ["div", { className: '"flex flex-col items-center gap-4"' }],
      ["FormErrorLine", { message: "message" }],
      ["RetryButton", { onRetry: "onRetry", busy: "busy" }],
    ]);
    // A pane's failed view is the same message and retry, centred in the pane instead of the page.
    const paneFailed = view("PaneLoadFailed", null);
    assert.deepEqual(paneFailed.shown, []);
    assert.deepEqual(paneFailed.parts, [
      ["div", { className: '"flex flex-col items-center justify-center h-full gap-4"' }],
      ["FormErrorLine", { message: "message" }],
      ["RetryButton", { onRetry: "onRetry", busy: "busy" }],
    ]);
    // No router session: the title and sentence the app already has for it (an appliance's one router did not answer;
    // elsewhere none was picked), and the retry; no refusal title or sentence beside it.
    const noSession = view("PageNoSession", 'const ts = useTranslations("sharedMisc");', "const appliance = useSessionStore((state) => state.appliance);");
    assert.deepEqual(noSession.shown, ['ts("noInstance.title")', 'appliance ? ts("noInstance.unreachable") : ts("noInstance.message")']);
    assert.deepEqual(noSession.parts, [
      ["div", { className: "CENTERED" }],
      ["div", { className: '"text-center space-y-4"' }],
      ["Unplug", { className: '"h-12 w-12 text-muted-foreground mx-auto"' }],
      ["p", { className: '"text-lg font-medium"' }],
      ["p", { className: '"text-sm text-muted-foreground"' }],
      ["RetryButton", { onRetry: "onRetry", busy: "busy" }],
    ]);
    const denied = view("PageDenied");
    assert.deepEqual(denied.tags, ["div", "div", "Lock", "p", "p"]);
    assert.deepEqual(denied.shown, ['tc("accessDenied")', 'tc("noReadPermission", { page })']);
    assert.deepEqual(denied.parts, [
      ["div", { className: "CENTERED" }],
      ["div", { className: '"text-center space-y-4"' }],
      ["Lock", { className: '"h-12 w-12 text-muted-foreground mx-auto"' }],
      ["p", { className: '"text-lg font-medium"' }],
      ["p", { className: '"text-sm text-muted-foreground"' }],
    ]);
    const centered = states.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => declaration.name.getText() === "CENTERED");
    assert.equal(centered?.initializer && textOf(centered.initializer), '"flex items-center justify-center h-[calc(100vh-200px)]"');
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["accessDenied", "noReadPermission", "loading", "retry"]) assert.ok(typeof common[key] === "string" && common[key].trim() !== "", `${locale} ${key}`);
      // The one refusal sentence names the page it is shown for.
      assert.ok(common.noReadPermission.includes("{page}"), `${locale} noReadPermission`);
      const shared = JSON.parse(readFileSync(`messages/${locale}/sharedMisc.json`, "utf8"));
      // Exactly the three the view reads: a fourth would be a string nothing shows.
      assert.deepEqual(Object.keys(shared.noInstance ?? {}), ["title", "message", "unreachable"], `${locale} noInstance`);
      for (const text of Object.values(shared.noInstance)) assert.ok(typeof text === "string" && text.trim() !== "", `${locale} noInstance`);
    }
  });
});

describe("a failed read", () => {
  const files = sourceFiles("src").filter((path) => path.endsWith(".tsx"));
  const parsed = Object.fromEntries(files.map((path) => [path, parse(readFileSync(path, "utf8")).source]));

  it("is offered again only by the shared views, the named files aside", () => {
    const own: Record<string, string[]> = {};
    for (const path of files) {
      const calls = retryCalls(parsed[path]);
      if (calls.length > 0) own[path] = calls;
    }
    // The views word the offer once each, from the common catalog.
    assert.deepEqual(own[STATES], ['tc("retry")']);
    assert.deepEqual(own[LINE], ['tc("retry")']);
    delete own[STATES];
    delete own[LINE];
    assert.deepEqual(own, Object.fromEntries(Object.entries(OWN_RETRY).map(([path, { call }]) => [path, [call]])));
    for (const [path, { reason }] of Object.entries(OWN_RETRY)) assert.ok(reason.trim() !== "", `${path} needs a reason`);
    // No catalog but the common one keeps a retry text of its own, the crash boundary's aside.
    for (const locale of ["en", "zh-CN"]) {
      for (const name of readdirSync(`messages/${locale}`)) {
        const keys = [...readFileSync(`messages/${locale}/${name}`, "utf8").matchAll(/"(retry|tryAgain)":/g)].map((match) => match[1]);
        assert.deepEqual(keys, name === "common.json" ? ["retry"] : name === "sharedMisc.json" ? ["tryAgain"] : [], `${locale}/${name}`);
      }
    }
  });

  it("finds an offer under any translator and key path, and nothing else", () => {
    const found = (text: string) => retryCalls(parse(text).source);
    assert.deepEqual(found('const a = <Button>{tc("retry")}</Button>;'), ['tc("retry")']);
    assert.deepEqual(found('const a = <Button>{t("page.tryAgain")}</Button>;'), ['t("page.tryAgain")']);
    assert.deepEqual(found("const a = ok ? common(`retry`) : null;"), ["common(`retry`)"]);
    assert.deepEqual(found('const label = failed ? tc("retry") : t("connect");'), ['tc("retry")']);
    // The key picked inside the call, either side, bracketed or nested.
    assert.deepEqual(found('const a = tc(busy ? "loading" : "retry");'), ['tc(busy ? "loading" : "retry")']);
    assert.deepEqual(found('const a = t(done ? "page.tryAgain" : (busy ? "page.wait" : "page.go"));'), ['t(done ? "page.tryAgain" : (busy ? "page.wait" : "page.go"))']);
    assert.deepEqual(found('const a = tc(busy ? "loading" : "refresh");'), []);
    // Another word that holds one of the two, a field's name, and a retry that is no text.
    assert.deepEqual(found('const a = t("labels.retryInterval"); const b = t("modal.healthRetry"); const c = t("errors.loginCancelledRetry"); retry(); const d = tc("refresh");'), []);
  });

  for (const view of ["PageLoadFailed", "PaneLoadFailed", "PaneLoading"] as const) {
    it(`shows ${view} only where it is listed, each under the conditions listed`, () => {
      const shown: Record<string, string[]> = {};
      for (const path of files) {
        if (path === STATES || path === GATE) continue;
        const elements = jsxElements(parsed[path]).filter((element) => tagOf(element) === view);
        if (elements.length === 0) continue;
        // The view is the shared one, shown once, with nothing of the same name made in the file.
        assert.equal(importedNames(parsed[path])[view], "@/components/layout/PageStates", path);
        assert.ok(!declaredAnywhere(parsed[path]).has(view), path);
        assert.equal(elements.length, 1, path);
        shown[path] = shownUnder(elements[0]);
      }
      assert.deepEqual(shown, SHOWN_WHILE[view]);
    });
  }

  it("stands for the page only after the page's spinner: nothing else leaves the screen ahead of the failed view", () => {
    for (const path of Object.keys(SHOWN_WHILE.PageLoadFailed)) {
      const elements = jsxElements(parsed[path]);
      let screen: ts.Node | undefined = elements.find((element) => tagOf(element) === "PageLoadFailed");
      while (screen && !ts.isFunctionDeclaration(screen)) screen = screen.parent;
      assert.ok(screen && ts.isFunctionDeclaration(screen) && screen.body, path);
      // The failed view is the first or second way out, and the one ahead of it is the spinner: a way
      // out of another kind ahead of it would leave a failed first load blank.
      const ways = screen.body.statements.filter((statement) => returns(statement)).slice(0, 2);
      const holds = (statement: ts.Statement, tag: string) => jsxElements(statement).some((element) => tagOf(element) === tag);
      const at = ways.findIndex((statement) => holds(statement, "PageLoadFailed"));
      assert.ok(at >= 0, path);
      assert.ok(holds(ways[0], "PageLoading"), path);
    }
  });

  it("asks again on the two detail pages listed as keeping their way back, under that way back", () => {
    for (const [path, missing] of [
      ["src/components/load-balancing/HAProxyBackendDetail.tsx", "!backend"],
      ["src/components/load-balancing/HAProxyServiceDetail.tsx", "!service"],
    ]) {
      assert.ok(path in NO_FAILED_LOAD, path);
      const lines = jsxElements(parsed[path]).filter((element) => tagOf(element) === "LoadFailedLine");
      assert.equal(lines.length, 1, path);
      assert.deepEqual(attributesOf(lines[0]), { message: "error", onRetry: "() => void handleRefresh()", busy: "refreshing" }, path);
      assert.deepEqual(shownUnder(lines[0]), [missing, "error"], path);
    }
  });

  it("runs the first load again on the two pages whose load lives in their mount effect", () => {
    for (const path of ["src/app/console/page.tsx", "src/app/monitoring/page.tsx"]) {
      const text = readFileSync(path, "utf8");
      // The retry counts up, and the count is what the effect that loads depends on.
      assert.deepEqual(attributesOf(jsxElements(parsed[path]).filter((element) => tagOf(element) === "PageLoadFailed")[0]), { message: "loadError", onRetry: "() => setAttempt((count) => count + 1)" }, path);
      assert.match(text, /const \[attempt, setAttempt\] = useState\(0\);/, path);
      assert.match(text, /const load = async \(\) => \{\s*try \{\s*setLoading\(true\);\s*setLoadError\(null\);[\s\S]*?\n    load\(\);\n    return \(\) => \{\n      stale = true;\n    \};\n[^\n]*\n  \}, \[attempt\]\);/, path);
      assert.equal(text.match(/\battempt\b/g)?.length, 2, path);
    }
  });

  it("is told the same way in every pane of a frame: the pane's spinner first, then the pane's failed view", () => {
    // A frame is a page that mounts more than one content component: each of them is a pane of it.
    const panes = new Set<string>();
    for (const path of files.filter((file) => /^src\/app\/.*\/page\.tsx$/.test(file))) {
      const imported = importedNames(parsed[path]);
      const mounted = new Set(jsxElements(parsed[path]).map(tagOf).filter((tag) => /Content$/.test(tag) && imported[tag]?.startsWith("@/components/") && !/^@\/components\/(layout|ui)\//.test(imported[tag])));
      if (mounted.size > 1) for (const tag of mounted) panes.add(`${imported[tag].replace(/^@\//, "src/")}.tsx`);
    }
    assert.ok(panes.size > 0);
    for (const path of panes) {
      assert.ok(path in SHOWN_WHILE.PaneLoading && path in SHOWN_WHILE.PaneLoadFailed, path);
      // Neither the page-wide views, which are as tall as the page, nor a spinner of its own.
      const elements = jsxElements(parsed[path]);
      for (const tag of ["PageLoading", "PageLoadFailed", "LoadingSpinner"]) assert.ok(!elements.some((element) => tagOf(element) === tag), `${path}: ${tag}`);
      // The first two ways out of the pane are the spinner, then the failed view: a failed view ahead of the spinner would flash before the first answer.
      const spinner = elements.find((element) => tagOf(element) === "PaneLoading");
      let pane: ts.Node | undefined = spinner;
      while (pane && !ts.isFunctionDeclaration(pane)) pane = pane.parent;
      assert.ok(pane && ts.isFunctionDeclaration(pane) && pane.body, path);
      const ways = pane.body.statements.filter((statement) => returns(statement)).slice(0, 2);
      assert.deepEqual(
        ways.map((statement) => ts.isIfStatement(statement) && !statement.elseStatement && jsxElements(statement).map(tagOf)),
        [["PaneLoading"], ["PaneLoadFailed"]],
        path,
      );
    }
  });

  it("keeps the line of a failed part to the message and the retry beside it", () => {
    const source = parsed[LINE];
    assert.deepEqual(declaredBy(source), ["LoadFailedLine"]);
    const [line] = functionsOf(source);
    assert.deepEqual(line.parameters.map(textOf), ["{ message, onRetry, busy, disabled }: LoadFailedLineProps"]);
    const props = source.statements.filter(ts.isInterfaceDeclaration);
    assert.deepEqual(props.map((declaration) => [declaration.name.text, declaration.members.map(textOf)]), [["LoadFailedLineProps", ["message: string | null;", "onRetry: () => void;", "busy?: boolean;", "disabled?: boolean;"]]]);
    // Nothing without a message, and nothing else decides whether it renders.
    assert.deepEqual(line.body?.statements.slice(0, -1).map(textOf), ['const tc = useTranslations("common");', "if (!message) return null;"]);
    const returned = returnedBy(line.body?.statements ?? []);
    assert.ok(returned && isJsx(returned));
    assert.deepEqual(jsxElements(returned).map((element) => [tagOf(element), attributesOf(element)]), [
      ["div", { className: '"flex items-center justify-between gap-3"' }],
      ["div", { className: '"min-w-0 flex-1"' }],
      ["FormErrorLine", { message: "message" }],
      ["Button", { type: '"button"', variant: '"ghost"', size: '"sm"', onClick: "onRetry", disabled: "busy || disabled" }],
      ["RefreshCw", { className: 'cn("h-4 w-4", busy && "animate-spin")' }],
    ]);
    // Every user takes it from the one file.
    const users = files.filter((path) => path !== LINE && jsxElements(parsed[path]).some((element) => tagOf(element) === "LoadFailedLine"));
    assert.ok(users.length > 0);
    for (const path of users) {
      assert.equal(importedNames(parsed[path]).LoadFailedLine, "@/components/ui/load-failed-line", path);
      assert.ok(!declaredAnywhere(parsed[path]).has("LoadFailedLine"), path);
    }
  });
});

describe("the pages whose every action needs write", () => {
  for (const [path, screen, control] of [
    ["console", "ConsoleScreen", "<ConsoleTerminal"],
    ["monitoring", "MonitoringScreen", "onClick={handleStartClick}"],
  ]) {
    it(`offers nothing to run on a read grant: ${path}`, () => {
      const page = readFileSync(`src/app/${path}/page.tsx`, "utf8");
      assert.ok(page.includes(`{({ hasWrite }) => <${screen} hasWrite={hasWrite} />}`));
      const body = page.indexOf(") : hasWrite && (");
      assert.ok(body > 0 && page.indexOf(control) > body, "the controls sit in the branch write opens");
      assert.equal(page.split(control).length, 2, "and nowhere else");
    });
  }

  it("keeps the console's connect button behind write too", () => {
    const page = readFileSync("src/app/console/page.tsx", "utf8");
    assert.match(page, /\{hasWrite && sshStatus\?\.configured && \(\s*wsStatus === "disconnected"/);
  });
});

describe("the settings page's power actions", () => {
  it("are offered only with POWER write", () => {
    const page = readFileSync("src/app/settings/page.tsx", "utf8");
    assert.match(page, /\{\(\{ hasWrite \}\) => <SettingsScreen hasWrite=\{hasWrite\} \/>\}/);
    for (const name of ["Reboot", "Poweroff"]) {
      assert.match(page, new RegExp(`\\{hasWrite && \\(\\s*<CardContent>\\s*<Button[^>]*?onClick=\\{\\(\\) => set${name}ModalOpen\\(true\\)\\}`), name);
    }
  });
});
