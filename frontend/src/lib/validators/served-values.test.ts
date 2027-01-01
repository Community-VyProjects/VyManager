import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The values an enumerated CLI leaf takes live on the backend mapper and reach a picker through the
// capabilities. This reads every source file of the project and fails on a picker whose items are
// written in the frontend: an item with a literal value, a list prop, or a `.map` that draws items,
// over a literal array or a constant that holds one.
//
// It follows constants, `keywordOptions` and `listedNames` (the helpers that build items), and what a
// file passes to the plain parameters of its own functions. It does not see:
// - a list another function builds, one passed through a prop of another name, or one that is
//   destructured (from a constant, or in a parameter) or nested deeper than one level in a constant;
// - an item value computed in the callback, other than `o.id`, `o[0]` or a destructured name;
// - the flags of Checkbox and Button rows drawn from pairs, or from objects without a `value`: each is
//   a node of its own with its own op;
// - a checkbox that sets one keyword (`set as-path exclude all`): a toggle, not a list.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** Why a written list is right. */
const NODE = "each item is a CLI node of its own, set by its own op, or the absence of those nodes: no leaf takes it as a value";
const FORM = "the form's own choice of which fields to show; not sent to the router";
const APP = "VyManager's own data, not router configuration";
const REQUEST = "an argument of a VyManager route, not a CLI leaf";

/** The pickers that write their items, by file and list: the values, after the name of the constant that holds them. */
const WRITTEN: Record<string, string> = {
  "app/monitoring/page.tsx any": REQUEST,
  "app/onboarding/page.tsx 1.4|1.5|https|http": APP,
  "app/service/pppoe-server/page.tsx all|yes|no": APP,
  "components/authentication/GrantEditor.tsx ADMIN|OPERATOR|VIEWER": APP,
  "components/authentication/RoleMappingManager.tsx VIEWER|ADMIN": APP,
  "components/authentication/TargetSelector.tsx instance|site": APP,
  "components/babel/BabelDistributeListInterfaceModal.tsx ipv4|ipv6": NODE,
  "components/bgp/BgpContent.tsx BGP_BESTPATH_FLAGS(as_path_confed|as_path_ignore|as_path_multipath_relax|compare_routerid|peer_type_multipath_relax)": NODE,
  "components/bgp/BgpContent.tsx BGP_PARAMETER_FLAGS(log_neighbor_changes|always_compare_med|deterministic_med|ebgp_requires_policy|graceful_shutdown|no_client_to_client_reflection|no_fast_external_failover|allow_martian_nexthop|disable_ebgp_connected_route_check|fast_convergence|network_import_check|reject_as_sets|route_reflector_allow_outbound_policy|suppress_fib_pending|no_suppress_duplicates|no_ipv6_auto_ra|no_hard_administrative_reset|shutdown)": NODE,
  "components/bgp/BgpNeighborModal.tsx INTERFACE_MODES(standard|v6only)": NODE,
  "components/bgp/BgpNeighborModal.tsx address|interface": FORM,
  "components/bgp/BgpNeighborModal.tsx enforce_first_as|strict_capability_match": NODE,
  "components/bgp/BgpPeerFields.tsx BGP_LOCAL_AS_MODES(plain|no-prepend|replace-as)": NODE,
  "components/bgp/BgpPeerFields.tsx BGP_UPDATE_SOURCE_KINDS(interface|address)": FORM,
  "components/bug-report/BugReportModal.tsx CATEGORIES(bug|crash|ui|performance|other)": APP,
  "components/container/AppsTab.tsx ALL_CATEGORIES(APP_CATALOG(DNS|Network Monitoring|Proxy|VPN))": APP,
  "components/container/AttachmentMacSelect.tsx CUSTOM(custom)": FORM,
  "components/container/ContainerModal.tsx CUSTOM(custom)": FORM,
  "components/dashboard/RouterSetupWizard.tsx WAN_MODES(dhcp|static|pppoe)": REQUEST,
  "components/dashboard/RouterSetupWizard.tsx simple|zones": REQUEST,
  "components/firewall/BridgeRuleModal.tsx FRAGMENT_MATCHES(match-frag|match-non-frag)": NODE,
  "components/interfaces/KeywordValueField.tsx CUSTOM_ITEM(custom)": FORM,
  "components/interfaces/MacsecModal.tsx mka|static": NODE,
  "components/interfaces/PseudoEthernetModal.tsx LEVELS(vif|vif-s|vif-c)": NODE,
  "components/interfaces/VirtualEthernetModal.tsx LEVELS(vif|vif-s|vif-c)": NODE,
  "components/interfaces/WirelessSecurityFields.tsx KINDS(wpa|wep)": NODE,
  "components/isis/IsisAdvancedCards.tsx SID_KINDS(index|absolute)": NODE,
  "components/isis/IsisContent.tsx ipv4|ipv6": NODE,
  "components/isis/IsisDefaultInfoModal.tsx ISIS_FAMILIES(ipv4|ipv6)": NODE,
  "components/isis/IsisFrrCard.tsx ISIS_SPLIT_LEVELS(level-1|level-2)": NODE,
  "components/isis/IsisRedistributeModal.tsx ISIS_FAMILIES(ipv4|ipv6)": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx EXPECT_KINDS(status|string)": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx PROXY_VERSIONS(v1|v2)": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx SSL_KINDS(no-verify|ca-certificate)": NODE,
  "components/load-balancing/HAProxyRuleModal.tsx ACTIONS(target|redirect)": FORM,
  "components/load-balancing/WANRuleModal.tsx WAN_ADDRESS_MATCHES(address|address_group|network_group|domain_group)": NODE,
  "components/load-balancing/WANRuleModal.tsx WAN_PORT_MATCHES(port|port_group)": NODE,
  "components/monitoring/FilterBuilderModal.tsx AND|OR": APP,
  "components/monitoring/FilterBuilderModal.tsx ATTRIBUTES(protocol|src_host|dst_host|host|src_port|dst_port|port)": APP,
  "components/monitoring/FilterBuilderModal.tsx PROTOCOLS(tcp|udp|icmp|icmp6|arp)": APP,
  "components/mpls/MplsLdpFiltersSection.tsx MPLS_FAMILIES(ipv4|ipv6)": NODE,
  "components/mpls/MplsLdpGeneralSection.tsx LDP_PARAMETER_FLAGS(cisco_interop_tlv|ordered_control|transport_prefer_ipv4)": NODE,
  "components/mpls/MplsLdpTargetedModal.tsx MPLS_FAMILIES(ipv4|ipv6)": NODE,
  "components/network/NAT64PoolDialog.tsx PROTOCOLS(tcp|udp|icmp)": NODE,
  "components/network/NAT66RuleDialog.tsx address": FORM,
  "components/network/NATRuleDialog.tsx address|group|fqdn|input|name": FORM,
  "components/openfabric/OpenfabricFormFields.tsx PASSWORD_TYPES(md5|plaintext)": NODE,
  "components/openvpn/OpenvpnSecurityFields.tsx SECURITY_KINDS(psk|tls)": FORM,
  "components/openvpn/OpenvpnSecurityFields.tsx TLS_KEY_MODES(auth|crypt)": NODE,
  "components/organizations/OrgManagement.tsx ORG_ROLES(OWNER|ADMIN|MEMBER)": APP,
  "components/ospf/OspfInterfaceModal.tsx passive|disable": NODE,
  "components/ospf/OspfRedistributeModal.tsx table": NODE,
  "components/ospfv3/Ospfv3AreaModal.tsx advertise|not-advertise": NODE,
  "components/pki/PkiFields.tsx KEY_SIZES(2048|3072|4096|256|384|521)": REQUEST,
  "components/pki/PkiFields.tsx rsa|ec": REQUEST,
  "components/policies/RouteMapRuleFields.tsx address": FORM,
  "components/policies/RouteMapRuleFields.tsx number": FORM,
  "components/policies/RouteRuleModal.tsx address|network|domain": NODE,
  "components/policies/RouteRuleModal.tsx custom": FORM,
  "components/qos/QoSMatchRuleEditor.tsx QOS_MATCH_SECTIONS(general|ether|ip|ipv6)": FORM,
  "components/rip/RipInterfaceModal.tsx md5|plaintext|disable|poison-reverse": NODE,
  "components/ripng/RipngInterfaceModal.tsx disable|poison-reverse": NODE,
  "components/service/dhcp-server/DHCPServerContent.tsx all": APP,
  "components/service/dhcp-server/DHCPServerModal.tsx new|existing": FORM,
  "components/service/dhcpv6-server/DHCPv6ServerAddressRangeModal.tsx start|prefix": NODE,
  "components/service/dhcpv6-server/DHCPv6ServerContent.tsx ALL(all)": APP,
  "components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx mac|duid": NODE,
  "components/service/dns-dynamic/DNSDynamicEntryModal.tsx interface|web": NODE,
  "components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx RECORD_TYPES(a|aaaa|cname|mx|txt|ns|ptr|naptr|spf|srv)": NODE,
  "components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx lookupA|lookupSrv|protocolSpecific|resolveUri": NODE,
  "components/service/dns-forwarding/DNSForwardingZoneCacheModal.tsx url|axfr": NODE,
  "components/service/pppoe-server/PPPoEStatsChart.tsx rate|pps|traffic": APP,
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx METRIC_OPTIONS(rx_bytes|tx_bytes|rxRate|txRate)": APP,
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx info|warning|danger|true|false|>|>=|<|<=": APP,
  "components/service/snmp/SNMPv3CredentialFields.tsx SECRET_MODES(plaintext|encrypted)": NODE,
  "components/session/BackupRestoreModal.tsx merge|replace": REQUEST,
  "components/sites/InstanceModal.tsx 1.4|1.5|https|http": APP,
  "components/system/PoweroffModal.tsx now|at|in": REQUEST,
  "components/system/RebootModal.tsx now|at|in": REQUEST,
  "components/system/settings/ConntrackPanel.tsx tcp|udp": NODE,
  "components/tokens/CreateTokenDialog.tsx ACCESS_MODES(all|sites|instances)": APP,
  "components/tokens/CreateTokenDialog.tsx TOKEN_EXPIRY_DAYS(0|30|90|365)": APP,
  "components/vrf/ProtocolRouteMapModal.tsx FAMILY_LABEL(ip|ipv6)": NODE,
  "components/vrf/VrfSettingsTab.tsx ip|ipv6": NODE,
};

/** Elements that are one choice of a picker. */
const ITEMS = new Set(["SelectItem", "RadioGroupItem", "DropdownMenuRadioItem", "CommandItem", "option", "Checkbox", "Button"]);
/** Items whose `value` is the picked value. */
const VALUE_ITEMS = new Set(["SelectItem", "RadioGroupItem", "DropdownMenuRadioItem", "CommandItem", "option"]);
/** Props that take the list of a picker. */
const LISTS = new Set(["names", "keywords", "suggestions", "options", "extraOptions"]);
/** Props whose every entry is a CLI keyword: `none` is a value there, not the empty item. */
const KEYWORD_LISTS = new Set(["keywords", "suggestions", "extraOptions"]);
/** Helpers that build items from the list in their first argument. */
const BUILDS = new Set(["keywordOptions", "listedNames"]);
/** Array methods that keep the items of the array they are called on. */
const KEEPS = new Set(["filter", "slice", "concat", "sort", "toSorted"]);

interface Source {
  file: string;
  root: ts.SourceFile;
}

function parse(file: string, text: string): Source {
  return { file, root: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) };
}

function each(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => each(child, visit));
}

function bare(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)
    ? bare(node.expression)
    : node;
}

type Constants = Map<string, ts.Expression[]>;

/** The initializers of a file's `const`s, by name: two functions may each have their own. */
function constants({ root }: Source): Constants {
  const found: Constants = new Map();
  each(root, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && node.parent.flags & ts.NodeFlags.Const) {
      found.set(node.name.text, [...(found.get(node.name.text) ?? []), node.initializer]);
    }
  });
  return found;
}

const CONSTANT = /^[A-Z][A-Z0-9_]*$/;

interface Walk {
  /** What an identifier stands for: a constant's initializer, or all a file passes for a parameter. */
  resolve: (name: ts.Identifier) => ts.Expression[];
  /** Every entry is a CLI keyword, `none` too. */
  keywords: boolean;
  /** The property (or the index of a pair) that holds the value of an item. */
  key: string;
  seen: readonly ts.Node[];
}

/** What `read` finds in the expressions an identifier stands for, inside its name when it is a constant. */
function held(node: ts.Identifier, walk: Walk, read: (expression: ts.Expression, walk: Walk) => string[]): string[] {
  const found = walk.resolve(node)
    .filter((expression) => !walk.seen.includes(expression))
    .flatMap((expression) => read(expression, { ...walk, seen: [...walk.seen, expression] }));
  return found.length && CONSTANT.test(node.text) ? [`${node.text}(${found.join("|")})`] : found;
}

/** The written values of one item: a string that is no sentinel, a number, the key of an object or a pair, or a constant that holds one of them. */
function choices(node: ts.Expression, walk: Walk): string[] {
  const inside = (child: ts.Expression) => choices(child, walk);
  const value = bare(node);
  if (ts.isConditionalExpression(value)) return [...inside(value.whenTrue), ...inside(value.whenFalse)];
  if (ts.isBinaryExpression(value) && /^(\?\?|\|\|)$/.test(value.operatorToken.getText())) return [...inside(value.left), ...inside(value.right)];
  if (ts.isIdentifier(value)) return held(value, walk, choices);
  if (ts.isNumericLiteral(value)) return [value.text];
  if (ts.isStringLiteralLike(value)) {
    const sentinel = /^__\w+__$/.test(value.text) || (!walk.keywords && value.text === "none");
    return value.text && !sentinel ? [value.text] : [];
  }
  if (ts.isArrayLiteralExpression(value)) return value.elements.filter((_, index) => String(index) === walk.key).flatMap(inside);
  if (!ts.isObjectLiteralExpression(value)) return [];
  const property = value.properties.find((p) => p.name?.getText() === walk.key);
  return property && ts.isPropertyAssignment(property) ? inside(property.initializer) : [];
}

/** The property or index of an entry that `value` reads in a callback: `o.id`, `o[0]`, `{ id }` or `[id]`. */
function entryKey(callback: ts.Expression, value: ts.Expression | undefined): string {
  const entry = ts.isArrowFunction(callback) || ts.isFunctionExpression(callback) ? callback.parameters[0]?.name : undefined;
  if (!value || !entry) return "value";
  const read = bare(value);
  if (ts.isIdentifier(entry)) {
    if (ts.isPropertyAccessExpression(read) && read.expression.getText() === entry.text) return read.name.text;
    return ts.isElementAccessExpression(read) && read.expression.getText() === entry.text ? read.argumentExpression.getText() : "value";
  }
  const at = entry.elements.findIndex((element) => ts.isBindingElement(element) && element.name.getText() === read.getText());
  const element = entry.elements[at];
  if (!element || !ts.isBindingElement(element)) return "value";
  return ts.isArrayBindingPattern(entry) ? String(at) : (element.propertyName ?? element.name).getText();
}

/** The `value` of a drawn item. */
function itemValue(item: ts.JsxOpeningLikeElement): ts.Expression | undefined {
  const attribute = item.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "value");
  const initializer = attribute && ts.isJsxAttribute(attribute) ? attribute.initializer : undefined;
  return initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
}

/** The value a `.map` callback makes of an entry: what it returns, or the `key` of the object it returns. */
function projected(callback: ts.Expression | undefined, key: string): ts.Expression | undefined {
  if (!callback || !ts.isArrowFunction(callback) || ts.isBlock(callback.body)) return undefined;
  const body = bare(callback.body);
  if (!ts.isObjectLiteralExpression(body)) return body;
  const property = body.properties.find((p) => p.name?.getText() === key);
  return property && ts.isPropertyAssignment(property) ? property.initializer : undefined;
}

/** The written lists an expression takes its items from: the values, inside the name of the constant that holds them. */
function writtenLists(expression: ts.Expression, walk: Walk): string[] {
  const inside = (node: ts.Expression) => writtenLists(node, walk);
  /** What `read` finds in a table, written in place or held by a constant. */
  const table = (node: ts.Expression, read: (properties: readonly ts.ObjectLiteralElementLike[]) => string[]): string[] => {
    const object = bare(node);
    if (ts.isIdentifier(object)) return held(object, walk, (found) => table(found, read));
    const found = ts.isObjectLiteralExpression(object) ? read(object.properties).join("|") : "";
    return found ? [found] : [];
  };
  const keys = (properties: readonly ts.ObjectLiteralElementLike[]) =>
    properties.flatMap((p) => (p.name ? [ts.isStringLiteralLike(p.name) ? p.name.text : p.name.getText()] : []));
  const values = (properties: readonly ts.ObjectLiteralElementLike[]) =>
    properties.flatMap((p) => (ts.isPropertyAssignment(p) ? [...choices(p.initializer, walk), ...inside(p.initializer)] : []));
  const node = bare(expression);
  if (ts.isArrayLiteralExpression(node)) {
    const items = node.elements.flatMap((element) => choices(element, walk));
    return [...(items.length ? [[...new Set(items)].join("|")] : []), ...node.elements.flatMap((e) => (ts.isSpreadElement(e) ? inside(e.expression) : []))];
  }
  if (ts.isIdentifier(node)) return held(node, walk, writtenLists);
  if (ts.isElementAccessExpression(node)) return table(node.expression, values);
  if (ts.isPropertyAccessExpression(node)) return table(node.expression, (properties) => values(properties.filter((p) => p.name?.getText() === node.name.text)));
  if (ts.isConditionalExpression(node)) return [...inside(node.whenTrue), ...inside(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...inside(node.left), ...inside(node.right)];
  if (ts.isNewExpression(node)) return node.expression.getText() === "Set" ? (node.arguments ?? []).flatMap(inside) : [];
  if (!ts.isCallExpression(node)) return [];
  if (ts.isIdentifier(node.expression)) {
    const builder = node.expression.text;
    return BUILDS.has(builder) ? writtenLists(node.arguments[0], { ...walk, keywords: walk.keywords || builder === "keywordOptions" }) : [];
  }
  if (ts.isPropertyAccessExpression(node.expression)) {
    const { expression: receiver, name } = node.expression;
    if (receiver.getText() === "Object" && /^(keys|entries)$/.test(name.text)) return table(node.arguments[0], keys);
    if (receiver.getText() === "Object" && name.text === "values") return table(node.arguments[0], values);
    if (receiver.getText() === "Array" && name.text === "from") return inside(node.arguments[0]);
    if (/^(map|flatMap)$/.test(name.text)) {
      return writtenLists(receiver, { ...walk, key: entryKey(node.arguments[0], projected(node.arguments[0], walk.key)) });
    }
    if (KEEPS.has(name.text)) return [...inside(receiver), ...(name.text === "concat" ? node.arguments.flatMap(inside) : [])];
  }
  return [];
}

/** What an identifier stands for in a file: what its callers pass when it is a parameter, else the constant. */
function resolver({ root }: Source, constant: (name: string) => ts.Expression[]): Walk["resolve"] {
  const calls = new Map<string, ts.CallExpression[]>();
  each(root, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) calls.set(node.expression.text, [...(calls.get(node.expression.text) ?? []), node]);
  });
  return (node) => {
    for (let scope: ts.Node | undefined = node.parent; scope; scope = scope.parent) {
      if (!ts.isFunctionLike(scope)) continue;
      const at = scope.parameters.findIndex((parameter) => parameter.name.getText() === node.text);
      if (at < 0) continue;
      // `const pick = (names) => ...`, `const pick = useCallback((names) => ...)` or `function pick(names)`.
      const holder = ts.isCallExpression(scope.parent) && /^(React\.)?useCallback$/.test(scope.parent.expression.getText()) ? scope.parent.parent : scope.parent;
      const name = ts.isVariableDeclaration(holder) ? holder.name : scope.name;
      const initial = scope.parameters[at].initializer;
      const given = ((name && calls.get(name.getText())) ?? []).flatMap((call) => call.arguments.slice(at, at + 1));
      return initial ? [...given, initial] : given;
    }
    return constant(node.text);
  };
}

/** `<file> <list>` for every written list a picker of the file offers. */
function writtenPickers(source: Source, shared: Constants): string[] {
  const own = constants(source);
  const found = new Set<string>();
  const literals: string[] = [];
  const walk: Walk = { resolve: resolver(source, (name) => own.get(name) ?? shared.get(name) ?? []), keywords: false, key: "value", seen: [] };
  const add = (expression: ts.Expression, over: Partial<Walk>) => writtenLists(expression, { ...walk, ...over }).forEach((list) => found.add(list));
  each(source.root, (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || !attribute.initializer) continue;
        const name = attribute.name.getText();
        const value = ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
        if (!value || ts.isJsxElement(value) || ts.isJsxSelfClosingElement(value) || ts.isJsxFragment(value)) continue;
        if ((VALUE_ITEMS.has(tag) && name === "value") || name === "noneOption") literals.push(...choices(value, walk));
        else if (LISTS.has(name)) add(value, { keywords: KEYWORD_LISTS.has(name) });
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(map|flatMap)$/.test(node.expression.name.text)) {
      const drawn = new Set<string>();
      node.arguments.forEach((argument) => each(argument, (child) => {
        if ((ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) && ITEMS.has(child.tagName.getText())) {
          drawn.add(VALUE_ITEMS.has(child.tagName.getText()) ? entryKey(argument, itemValue(child)) : "value");
        }
      }));
      const list = node.expression.expression;
      drawn.forEach((key) => add(list, { key }));
    }
  });
  const written = [...new Set(literals)];
  if (written.length) found.add(written.join("|"));
  return [...found].map((list) => `${source.file} ${list}`);
}

function sources(): Source[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$|-test-fixtures\.ts$/.test(file))
    .sort()
    .map((file) => parse(file, readFileSync(join(SRC, file), "utf8")));
}

/** The upper-case constants of every file, for a list imported from another one. */
function sharedConstants(files: readonly Source[]): Constants {
  const found: Constants = new Map();
  for (const [name, values] of files.flatMap((source) => [...constants(source)])) {
    if (CONSTANT.test(name)) found.set(name, [...(found.get(name) ?? []), ...values]);
  }
  return found;
}

describe("the values of an enumerated leaf", () => {
  const files = sources();
  const shared = sharedConstants(files);

  it("come from the capabilities, never from a list written in the frontend", () => {
    assert.ok(files.length > 500, String(files.length));
    assert.deepEqual(files.flatMap((source) => writtenPickers(source, shared)).sort(), Object.keys(WRITTEN).sort());
  });

  it("are seen by the scan in every form they were written in", () => {
    const lib = parse("lib.ts", 'export const MODES = ["a", "b"] as const; export const SIZES: Sizes = { rsa: ["1", "2"] };');
    const lists = (text: string) => writtenPickers(parse("a.tsx", text), sharedConstants([lib])).map((found) => found.replace("a.tsx ", ""));
    const item = "<SelectItem key={v} value={v}>{v}</SelectItem>";
    assert.deepEqual(lists(`const V = ["1", "2"]; const e = <Select>{V.map((v) => ${item})}</Select>;`), ["V(1|2)"]);
    assert.deepEqual(lists(`const e = MODES.map((v) => (${item}));`), ["MODES(a|b)"]);
    assert.deepEqual(lists(`const e = SIZES[type].map((v) => ${item});`), ["SIZES(1|2)"]);
    assert.deepEqual(lists(`const e = [...names, "x"].map((v) => ${item});`), ["x"]);
    assert.deepEqual(lists(`const e = (["none", ...MODES] as const).filter(Boolean).map((v) => ${item});`), ["MODES(a|b)"]);
    assert.deepEqual(lists(`function M() { const shown = caps?.values.mode ?? ["x", "y"]; return shown.map((v) => ${item}); }`), ["x|y"]);
    assert.deepEqual(lists(`const L = { a: 1, b: 2 }; const e = Object.keys(L).map((v) => ${item});`), ["L(a|b)"]);
    assert.deepEqual(lists("const D = [\"Mon\"]; const e = D.map((d) => <Button onClick={() => pick(d)}>{d}</Button>);"), ["D(Mon)"]);
    assert.deepEqual(lists('const e = <><SelectItem value="a">A</SelectItem><SelectItem value={"b"}>B</SelectItem></>;'), ["a|b"]);
    assert.deepEqual(lists("const e = <NamedListSelect names={[...MODES]} />;"), ["MODES(a|b)"]);
    assert.deepEqual(lists("const K = 'dhcp'; const e = <KeywordValueField keywords={[{ value: K, label: K }]} />;"), ["K(dhcp)"]);
    assert.deepEqual(lists('const e = <KeywordValueField keywords={[{ value: "dhcp", label: t("x") }]} />;'), ["dhcp"]);
    assert.deepEqual(lists('const K = "disable"; const e = <datalist><option value={K} /></datalist>;'), ["K(disable)"]);
    assert.deepEqual(lists('const N = "none"; const e = <KeywordValueField keywords={[{ value: N, label: t("x") }]} />;'), ["N(none)"]);
    assert.deepEqual(lists('const e = <KeywordValueField keywords={keywordOptions(["dhcp"])} />;'), ["dhcp"]);
    assert.deepEqual(lists(`const e = listedNames(["static", "auto"], form.mode).map((v) => ${item});`), ["static|auto"]);
    assert.deepEqual(lists('const e = <InterfaceSelect noneOption={has ? undefined : { label: t("x"), value: "default" }} />;'), ["default"]);
    assert.deepEqual(lists('const none = { label: t("x"), value: "default" }; const e = <InterfaceSelect noneOption={has ? undefined : none} />;'), ["default"]);
    assert.deepEqual(lists('const all = { label: t("x"), value: "all" }; const e = <VrfSelect extraOptions={[all]} />;'), ["all"]);
    assert.deepEqual(lists('const e = <NamedListSelect suggestions={["none"]} />;'), ["none"]);
    assert.deepEqual(lists(`const e = keywordOptions(["none"]).map((v) => ${item});`), ["none"]);
    assert.deepEqual(lists('const e = <SelectItem value={mode ?? "a"}>A</SelectItem>;'), ["a"]);
    assert.deepEqual(lists(`const e = [1, 2].map((v) => ${item});`), ["1|2"]);
    assert.deepEqual(lists(`const e = SIZES.rsa.map((v) => ${item});`), ["SIZES(1|2)"]);
    assert.deepEqual(lists(`const e = (SIZES as Sizes)[type].map((v) => ${item});`), ["SIZES(1|2)"]);
    assert.deepEqual(lists(`const L = { a: 1, b: 2 }; const e = Object.keys(L as Table).map((v) => ${item});`), ["L(a|b)"]);
    assert.deepEqual(lists(`const draw = (id: string, items: readonly string[]) => items.map((v) => ${item}); const e = draw("x", MODES);`), ["MODES(a|b)"]);
    // A list passed to a function of the same file, in the forms the modals use.
    const pick = "(names: readonly string[]) => <NamedListSelect names={names} />";
    assert.deepEqual(lists(`const pick = ${pick}; const e = pick(["a", "b"]);`), ["a|b"]);
    assert.deepEqual(lists(`const pick = useCallback(${pick}, []); const e = pick(MODES);`), ["MODES(a|b)"]);
    assert.deepEqual(lists(`const pick = ${pick}; const field = (values: string[]) => pick(values ?? []); const e = field(["a"]);`), ["a"]);
    assert.deepEqual(lists(`function check(values = ["a"]) { const offered = [...values, ...extra].filter(Boolean); return offered.map((v) => ${item}); }`), ["a"]);
    assert.deepEqual(lists(`const pick = ${pick}; const names = caps.values.names; const e = pick(names);`), []);
    // Entries that hold the value under another key.
    assert.deepEqual(lists(`const e = [["a", t("x")], ["b", t("y")]].map(([v, l]) => ${item});`), ["a|b"]);
    assert.deepEqual(lists('const e = [{ id: "a", label: "A" }].map((o) => <SelectItem value={o.id}>{o.label}</SelectItem>);'), ["a"]);
    assert.deepEqual(lists('const e = [{ id: "a", label: "A" }].map(({ id: v, label }) => <SelectItem value={v}>{label}</SelectItem>);'), ["a"]);
    assert.deepEqual(lists('const e = [["a", 1]].map((p) => <SelectItem value={p[0]}>{p[1]}</SelectItem>);'), ["a"]);
    assert.deepEqual(lists('const e = <NamedListSelect names={[{ id: "a" }].map((o) => o.id)} />;'), ["a"]);
    assert.deepEqual(lists('const e = <NamedListSelect names={[["a", 1]].map(([v]) => v)} />;'), ["a"]);
    assert.deepEqual(lists('const e = <Combobox options={[{ id: "a" }].map((o) => ({ value: o.id, label: o.id }))} />;'), ["a"]);
    assert.deepEqual(lists('const e = <NamedListSelect names={[...new Set(["a", ...stored])]} />;'), ["a"]);
    assert.deepEqual(lists('const e = <NamedListSelect names={Array.from(new Set(["a"]))} />;'), ["a"]);
    assert.deepEqual(lists(`function A() { const o = ["a"]; return <NamedListSelect names={o} />; } function B() { const o = caps.x; return o.map((v) => ${item}); }`), ["a"]);
    assert.deepEqual(lists('const e = <NamedListSelect names={Object.values({ a: "1", b: "2" })} />;'), ["1|2"]);
    assert.deepEqual(lists(`const e = Object.entries({ a: 1, b: 2 }).map(([v]) => ${item});`), ["a|b"]);
    assert.deepEqual(lists('const e = <VrfSelect extraOptions={[{ label: tc("default"), value: "default" }]} />;'), ["default"]);
    assert.deepEqual(lists('const e = <InterfaceSelect noneOption={{ label: "any", value: "any" }} />;'), ["any"]);
    assert.deepEqual(lists('const e = <InterfaceSelect noneOption={{ label: tc("none"), value: "" }} />;'), []);
    assert.deepEqual(lists("const e = <KeywordValueField keywords={keywordOptions(caps.values.k, { none: t(\"x\") })} />;"), []);
    // Served lists, the empty item and text drawn from a written list are fine.
    assert.deepEqual(lists(`const e = caps.values.mode.map((v) => ${item});`), []);
    assert.deepEqual(lists("const e = <NamedListSelect names={caps?.values.mode || []} labels={{ a: t(\"a\") }} />;"), []);
    assert.deepEqual(lists("const e = <SelectItem value={NONE_SENTINEL}>{none}</SelectItem>;"), []);
    assert.deepEqual(lists("const e = MODES.map((v) => <p key={v}>{v}</p>);"), []);
  });
});
