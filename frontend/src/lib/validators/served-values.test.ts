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
// It does not see a list a function builds, or one passed through a prop of another
// name. A checkbox that sets one keyword (`set as-path exclude all`) is a toggle, not a list.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** Why a written list is right. */
const NODE = "each item is a CLI node of its own, set by its own op: no leaf takes it as a value";
const FORM = "the form's own choice of which fields to show; not sent to the router";
const APP = "VyManager's own data, not router configuration";
const REQUEST = "an argument of a VyManager route, not a CLI leaf";

/** The pickers that write their items, by file and list (the constant, or the literal values). */
const WRITTEN: Record<string, string> = {
  "app/monitoring/page.tsx any": REQUEST,
  "app/onboarding/page.tsx 1.4|1.5|https|http": APP,
  "app/service/pppoe-server/page.tsx all|yes|no": APP,
  "components/authentication/GrantEditor.tsx ADMIN|OPERATOR|VIEWER": APP,
  "components/authentication/RoleMappingManager.tsx VIEWER|ADMIN": APP,
  "components/authentication/TargetSelector.tsx instance|site": APP,
  "components/babel/BabelDistributeListInterfaceModal.tsx ipv4|ipv6": NODE,
  "components/bgp/BgpContent.tsx BGP_BESTPATH_FLAGS": NODE,
  "components/bgp/BgpContent.tsx BGP_PARAMETER_FLAGS": NODE,
  "components/bgp/BgpNeighborModal.tsx INTERFACE_MODES": NODE,
  "components/bgp/BgpNeighborModal.tsx address|interface": FORM,
  "components/bgp/BgpNeighborModal.tsx enforce_first_as|strict_capability_match": NODE,
  "components/bgp/BgpPeerFields.tsx BGP_LOCAL_AS_MODES": NODE,
  "components/bgp/BgpPeerFields.tsx BGP_UPDATE_SOURCE_KINDS": FORM,
  "components/bug-report/BugReportModal.tsx CATEGORIES": APP,
  "components/container/AttachmentMacSelect.tsx CUSTOM": FORM,
  "components/container/ContainerModal.tsx CUSTOM": FORM,
  "components/dashboard/RouterSetupWizard.tsx WAN_MODES": REQUEST,
  "components/dashboard/RouterSetupWizard.tsx simple|zones": FORM,
  "components/firewall/BridgeRuleModal.tsx FRAGMENT_MATCHES": NODE,
  "components/interfaces/KeywordValueField.tsx CUSTOM_ITEM": FORM,
  "components/interfaces/MacsecModal.tsx mka|static": NODE,
  "components/interfaces/PseudoEthernetModal.tsx LEVELS": NODE,
  "components/interfaces/VirtualEthernetModal.tsx LEVELS": NODE,
  "components/interfaces/WirelessSecurityFields.tsx KINDS": NODE,
  "components/isis/IsisAdvancedCards.tsx SID_KINDS": NODE,
  "components/isis/IsisContent.tsx ipv4|ipv6": NODE,
  "components/isis/IsisDefaultInfoModal.tsx ISIS_FAMILIES": NODE,
  "components/isis/IsisRedistributeModal.tsx ISIS_FAMILIES": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx EXPECT_KINDS": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx PROXY_VERSIONS": NODE,
  "components/load-balancing/HAProxyBackendModal.tsx SSL_KINDS": NODE,
  "components/load-balancing/HAProxyRuleModal.tsx ACTIONS": FORM,
  "components/monitoring/FilterBuilderModal.tsx AND|OR": APP,
  "components/monitoring/FilterBuilderModal.tsx ATTRIBUTES": APP,
  "components/monitoring/FilterBuilderModal.tsx PROTOCOLS": APP,
  "components/mpls/MplsLdpFiltersSection.tsx MPLS_FAMILIES": NODE,
  "components/mpls/MplsLdpGeneralSection.tsx LDP_PARAMETER_FLAGS": NODE,
  "components/mpls/MplsLdpTargetedModal.tsx MPLS_FAMILIES": NODE,
  "components/network/NAT64PoolDialog.tsx PROTOCOLS": NODE,
  "components/network/NAT66RuleDialog.tsx address": FORM,
  "components/network/NATRuleDialog.tsx address|group|fqdn|input|name": FORM,
  "components/openfabric/OpenfabricFormFields.tsx PASSWORD_TYPES": NODE,
  "components/openvpn/OpenvpnSecurityFields.tsx SECURITY_KINDS": FORM,
  "components/openvpn/OpenvpnSecurityFields.tsx TLS_KEY_MODES": NODE,
  "components/organizations/OrgManagement.tsx ORG_ROLES": APP,
  "components/ospf/OspfInterfaceModal.tsx passive|disable": NODE,
  "components/ospf/OspfRedistributeModal.tsx table": NODE,
  "components/ospfv3/Ospfv3AreaModal.tsx advertise|not-advertise": NODE,
  "components/pki/PkiFields.tsx KEY_SIZES": REQUEST,
  "components/pki/PkiFields.tsx rsa|ec": REQUEST,
  "components/policies/RouteMapRuleFields.tsx address": FORM,
  "components/policies/RouteMapRuleFields.tsx number": FORM,
  "components/policies/RouteRuleModal.tsx address|network|domain": NODE,
  "components/policies/RouteRuleModal.tsx custom": FORM,
  "components/qos/QoSMatchRuleEditor.tsx QOS_MATCH_SECTIONS": NODE,
  "components/rip/RipInterfaceModal.tsx md5|plaintext|disable|poison-reverse": NODE,
  "components/ripng/RipngInterfaceModal.tsx disable|poison-reverse": NODE,
  "components/service/dhcp-server/DHCPServerContent.tsx all": APP,
  "components/service/dhcp-server/DHCPServerModal.tsx new|existing": FORM,
  "components/service/dhcpv6-server/DHCPv6ServerAddressRangeModal.tsx start|prefix": NODE,
  "components/service/dhcpv6-server/DHCPv6ServerContent.tsx ALL": APP,
  "components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx mac|duid": NODE,
  "components/service/dns-dynamic/DNSDynamicEntryModal.tsx interface|web": NODE,
  "components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx RECORD_TYPES": NODE,
  "components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx lookupA|lookupSrv|protocolSpecific|resolveUri": NODE,
  "components/service/dns-forwarding/DNSForwardingZoneCacheModal.tsx url|axfr": NODE,
  "components/service/pppoe-server/PPPoEStatsChart.tsx rate|pps|traffic": APP,
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx METRIC_OPTIONS": APP,
  "components/service/pppoe-server/SessionLabelRegistryDialog.tsx info|warning|danger|true|false|>|>=|<|<=": APP,
  "components/service/snmp/SNMPv3CredentialFields.tsx SECRET_MODES": NODE,
  "components/session/BackupRestoreModal.tsx merge|replace": REQUEST,
  "components/sites/InstanceModal.tsx 1.4|1.5|https|http": APP,
  "components/system/PoweroffModal.tsx now|at|in": REQUEST,
  "components/system/RebootModal.tsx now|at|in": REQUEST,
  "components/system/settings/ConntrackPanel.tsx tcp|udp": NODE,
  "components/tokens/CreateTokenDialog.tsx ACCESS_MODES": APP,
  "components/tokens/CreateTokenDialog.tsx TOKEN_EXPIRY_DAYS": APP,
  "components/vrf/ProtocolRouteMapModal.tsx FAMILY_LABEL": NODE,
  "components/vrf/VrfSettingsTab.tsx ip|ipv6": NODE,
};

/** Elements that are one choice of a picker. */
const ITEMS = new Set(["SelectItem", "RadioGroupItem", "DropdownMenuRadioItem", "CommandItem", "option", "Checkbox", "Button"]);
/** Items whose `value` is the picked value. */
const VALUE_ITEMS = new Set(["SelectItem", "RadioGroupItem", "DropdownMenuRadioItem", "CommandItem", "option"]);
/** Props that take the list of a picker. */
const LISTS = new Set(["names", "keywords", "suggestions", "options", "extraOptions"]);
/** Array methods that keep the items of the array they are called on. */
const KEEPS = new Set(["filter", "slice", "concat", "sort", "toSorted", "map", "flatMap"]);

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

/** The initializers of a file's `const`s, by name. */
function constants({ root }: Source): Map<string, ts.Expression> {
  const found = new Map<string, ts.Expression>();
  each(root, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && node.parent.flags & ts.NodeFlags.Const) {
      found.set(node.name.text, node.initializer);
    }
  });
  return found;
}

/** The text of a written choice: a string that is no sentinel, a constant that holds one, or an object's written `value`. */
function choice(node: ts.Expression, constant: (name: string) => ts.Expression | undefined = () => undefined): string | null {
  const value = bare(node);
  if (ts.isIdentifier(value)) {
    const held = constant(value.text);
    return held && choice(held) !== null ? value.text : null;
  }
  if (ts.isStringLiteralLike(value)) return value.text && !/^(__\w+__|none)$/.test(value.text) ? value.text : null;
  if (!ts.isObjectLiteralExpression(value)) return null;
  const property = value.properties.find((p) => p.name?.getText() === "value");
  return property && ts.isPropertyAssignment(property) ? choice(property.initializer, constant) : null;
}

/** The written lists an expression takes its items from: a constant's name, or the literal values. */
function writtenLists(expression: ts.Expression, own: Map<string, ts.Expression>, shared: Map<string, ts.Expression>, seen: readonly string[] = []): string[] {
  const inside = (node: ts.Expression) => writtenLists(node, own, shared, seen);
  const node = bare(expression);
  if (ts.isArrayLiteralExpression(node)) {
    const values = node.elements.map((element) => choice(element, (name) => own.get(name) ?? shared.get(name))).filter((value) => value !== null);
    return [...(values.length ? [values.join("|")] : []), ...node.elements.flatMap((e) => (ts.isSpreadElement(e) ? inside(e.expression) : []))];
  }
  if (ts.isIdentifier(node)) {
    const value = own.get(node.text) ?? shared.get(node.text);
    if (!value || seen.includes(node.text)) return [];
    const lists = writtenLists(value, own, shared, [...seen, node.text]);
    return lists.length && /^[A-Z][A-Z0-9_]*$/.test(node.text) ? [node.text] : lists;
  }
  if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const value = own.get(node.expression.text) ?? shared.get(node.expression.text);
    const table = value && bare(value);
    const holds = table && ts.isObjectLiteralExpression(table)
      && table.properties.some((p) => ts.isPropertyAssignment(p) && inside(p.initializer).length > 0);
    return holds ? [node.expression.text] : [];
  }
  if (ts.isConditionalExpression(node)) return [...inside(node.whenTrue), ...inside(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...inside(node.left), ...inside(node.right)];
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { expression: receiver, name } = node.expression;
    if (receiver.getText() === "Object" && name.text === "keys" && ts.isIdentifier(node.arguments[0])) {
      const table = own.get(node.arguments[0].text) ?? shared.get(node.arguments[0].text);
      return table && ts.isObjectLiteralExpression(bare(table)) ? [node.arguments[0].text] : [];
    }
    if (KEEPS.has(name.text)) return [...inside(receiver), ...(name.text === "concat" ? node.arguments.flatMap(inside) : [])];
  }
  return [];
}

/** `<file> <list>` for every written list a picker of the file offers. */
function writtenPickers(source: Source, shared: Map<string, ts.Expression>): string[] {
  const own = constants(source);
  const found = new Set<string>();
  const literals: string[] = [];
  const constant = (name: string) => own.get(name) ?? shared.get(name);
  const add = (expression: ts.Expression) => writtenLists(expression, own, shared).forEach((list) => found.add(list));
  each(source.root, (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || !attribute.initializer) continue;
        const name = attribute.name.getText();
        const value = ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
        if (!value || ts.isJsxElement(value) || ts.isJsxSelfClosingElement(value) || ts.isJsxFragment(value)) continue;
        if (VALUE_ITEMS.has(tag) && name === "value") literals.push(choice(value, constant) ?? "");
        else if (name === "noneOption") literals.push(choice(value, constant) ?? "");
        else if (LISTS.has(name)) add(value);
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(map|flatMap)$/.test(node.expression.name.text)) {
      let draws = false;
      node.arguments.forEach((argument) => each(argument, (child) => {
        if ((ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) && ITEMS.has(child.tagName.getText())) draws = true;
      }));
      if (draws) add(node.expression.expression);
    }
  });
  const written = [...new Set(literals.filter(Boolean))];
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
function sharedConstants(files: readonly Source[]): Map<string, ts.Expression> {
  return new Map(files.flatMap((source) => [...constants(source)].filter(([name]) => /^[A-Z][A-Z0-9_]*$/.test(name))));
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
    assert.deepEqual(lists(`const V = ["1", "2"]; const e = <Select>{V.map((v) => ${item})}</Select>;`), ["V"]);
    assert.deepEqual(lists(`const e = MODES.map((v) => (${item}));`), ["MODES"]);
    assert.deepEqual(lists(`const e = SIZES[type].map((v) => ${item});`), ["SIZES"]);
    assert.deepEqual(lists(`const e = [...names, "x"].map((v) => ${item});`), ["x"]);
    assert.deepEqual(lists(`const e = (["none", ...MODES] as const).filter(Boolean).map((v) => ${item});`), ["MODES"]);
    assert.deepEqual(lists(`function M() { const shown = caps?.values.mode ?? ["x", "y"]; return shown.map((v) => ${item}); }`), ["x|y"]);
    assert.deepEqual(lists(`const L = { a: 1, b: 2 }; const e = Object.keys(L).map((v) => ${item});`), ["L"]);
    assert.deepEqual(lists("const D = [\"Mon\"]; const e = D.map((d) => <Button onClick={() => pick(d)}>{d}</Button>);"), ["D"]);
    assert.deepEqual(lists('const e = <><SelectItem value="a">A</SelectItem><SelectItem value={"b"}>B</SelectItem></>;'), ["a|b"]);
    assert.deepEqual(lists("const e = <NamedListSelect names={[...MODES]} />;"), ["MODES"]);
    assert.deepEqual(lists("const K = 'dhcp'; const e = <KeywordValueField keywords={[{ value: K, label: K }]} />;"), ["K"]);
    assert.deepEqual(lists('const e = <KeywordValueField keywords={[{ value: "dhcp", label: t("x") }]} />;'), ["dhcp"]);
    assert.deepEqual(lists('const K = "disable"; const e = <datalist><option value={K} /></datalist>;'), ["K"]);
    assert.deepEqual(lists('const e = <VrfSelect extraOptions={[{ label: tc("default"), value: "default" }]} />;'), ["default"]);
    assert.deepEqual(lists('const e = <InterfaceSelect noneOption={{ label: "any", value: "any" }} />;'), ["any"]);
    assert.deepEqual(lists('const e = <InterfaceSelect noneOption={{ label: tc("none"), value: "" }} />;'), []);
    // Served lists, the empty item and text drawn from a written list are fine.
    assert.deepEqual(lists(`const e = caps.values.mode.map((v) => ${item});`), []);
    assert.deepEqual(lists("const e = <NamedListSelect names={caps?.values.mode || []} labels={{ a: t(\"a\") }} />;"), []);
    assert.deepEqual(lists("const e = <SelectItem value={NONE_SENTINEL}>{none}</SelectItem>;"), []);
    assert.deepEqual(lists("const e = MODES.map((v) => <p key={v}>{v}</p>);"), []);
  });
});
