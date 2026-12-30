import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

import type { FeatureGroup } from "@/lib/api/user-management";
import { answeredMessage } from "./api-error";
import { INTERFACE_TYPE_FEATURES, canWriteInterfaceType, offeredInterfaceTypes, shownInterfaceType, type InterfaceType } from "./interface-types";
import { Loads } from "./overlapping-reads";
import { RefusedReads, isRefused } from "./refused-reads";
import { messageCatalog } from "@/lib/test-messages";

const refusal = { message: "Permission denied", status: 403 };

describe("a read the user's role does not allow", () => {
  it("is told from any other failure by its status", () => {
    assert.equal(isRefused(refusal), true);
    const others = [
      ...[400, 401, 402, 404, 409, 422, 500, 502, 503].map((status) => ({ message: "no", status })),
      { message: "a status that is not a number", status: "403" },
      { message: "no status" }, new Error("403"), null, undefined, "403", 403,
    ];
    for (const other of others) {
      assert.equal(isRefused(other), false);
    }
  });

  it("gives null and is remembered by its kind, while the other reads give what they read", async () => {
    const reads = new RefusedReads<"dummy" | "wireguard" | "bridge">();

    const got = await Promise.all([
      reads.read("dummy", Promise.resolve({ interfaces: ["dum0"] })),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("wireguard", Promise.reject(refusal)),
      reads.read("bridge", Promise.resolve(null)),
    ]);

    assert.deepEqual(got, [{ interfaces: ["dum0"] }, null, null, null]);
    assert.deepEqual([...reads.refused], ["wireguard"]);
  });

  it("does not hide a failure that is not a refusal", async () => {
    const reads = new RefusedReads<"dummy">();
    const down = { message: "Failed to connect", status: 503 };

    await assert.rejects(reads.read("dummy", Promise.reject(down)), (err) => err === down);
    await assert.rejects(Promise.all([reads.read("dummy", Promise.resolve(1)), reads.read("dummy", Promise.reject(new Error("boom")))]), /boom/);
    assert.deepEqual([...reads.refused], []);
  });
});

describe("a load of the interfaces page that fails for another reason", () => {
  const fallback = "translated fallback";

  it("shows the text the backend put under detail in its answer, whatever the client made of it", () => {
    const said = { message: "VyOS said no", status: 500, details: { detail: "VyOS said no" } };
    assert.equal(answeredMessage(said, fallback), "VyOS said no");
    const shortened = { message: "Failed to connect", status: 503, details: { detail: "Failed to connect to VyOS device: timed out" } };
    assert.equal(answeredMessage(shortened, fallback), "Failed to connect to VyOS device: timed out");
    const both = { message: "a", status: 400, details: { detail: "a", error: { x: 1 }, message: "b" } };
    assert.equal(answeredMessage(both, fallback), "a");
  });

  it("shows the translated fallback for a text made up on the way, or none", () => {
    const made = [
      // The frontend proxy's own answers, when the backend is down or unreadable.
      { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend", details: "fetch failed" } },
      { message: "Backend returned invalid JSON", status: 500, details: { error: "Backend returned invalid JSON", details: "<html>" } },
      { message: "only under message", status: 500, details: { message: "only under message" } },
      // The client's own texts.
      { message: "HTTP error! status: 500", status: 500, details: {} },
      { message: "HTTP error! status: 500", status: 500, details: undefined },
      { message: "Server returned an error page (502)", status: 502 },
      { message: "<html>bad gateway", status: 502, details: undefined },
      { message: "Network error occurred" },
      { message: "Failed to fetch", details: { detail: "no status: no answer" } },
      // A detail that is no text: the client throws a 422's list as the message itself.
      { message: [{ msg: "field required" }], status: 422, details: { detail: [{ msg: "field required" }] } },
      { message: "x", status: 500, details: { detail: { reason: "x" } } },
      { message: "", status: 500, details: { detail: "" } },
      { message: " ", status: 500, details: { detail: "  " } },
      { message: "a status that is no number", status: "500", details: { detail: "x" } },
      { message: "details is text", status: 500, details: "detail" },
      { message: "details is null", status: 500, details: null },
      new Error("thrown by the page's own code"), new TypeError("Failed to fetch"), null, undefined, "text", 500,
    ];
    for (const failure of made) {
      assert.equal(answeredMessage(failure, fallback), fallback);
    }
  });

  it("is what the page's load shows, in the one place its catch sets the error", () => {
    const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8");
    assert.match(page, /^import \{ answeredMessage \} from "@\/lib\/api-error";$/m);
    assert.doesNotMatch(page, /(const|let|var|function)\s+answeredMessage\b/);
    const load = page.slice(page.indexOf("const loadData = async"));
    const caught = load
      .slice(load.indexOf("} catch (err) {"), load.indexOf("} finally {"))
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    assert.deepEqual(caught.match(/\bsetError\(.*$/gm), ['setError(answeredMessage(err, t("page.loadFailed")));']);
    assert.doesNotMatch(caught, /\breturn\b|instanceof Error/);
  });
});

// The interfaces page's screen (the component the read gate mounts), without its comments.
function interfacesScreen(): string {
  const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  return page.slice(page.indexOf("function InterfacesScreen"), page.indexOf("function InterfacesPageInner"));
}

describe("the interfaces page after a load that failed", () => {
  // The lists, totals and capabilities in state are then those of an earlier load, or none.
  const inner = interfacesScreen();
  const layout = inner.indexOf("\n  return (\n    <AppLayout>\n      <SplitPage");

  it("shows the error with a way to try again, and nothing of the page that shows or uses those lists", () => {
    assert.ok(layout > 0);
    const guard = inner.lastIndexOf("\n  if (error) {\n    return (", layout);
    assert.ok(guard > 0, "the error is returned before the page's layout");
    const shown = inner.slice(guard, layout);
    assert.match(shown, /<PageLoadFailed\s+message=\{error\}/);
    assert.match(shown, /setLoading\(true\);\s*void loadData\(\);/);
    assert.match(shown, /busy=\{loading\}/);
    // Whatever else the page holds is of an earlier load: the view may use these names and no other.
    const may = "if error return AppLayout PageLoadFailed message onRetry busy loading setLoading true void loadData".split(" ");
    const names = shown.replace(/"[^"]*"/g, "").replace(/`[^`$]*\$\{([^}]*)\}[^`]*`/g, "$1").match(/[A-Za-z_]\w*/g) ?? [];
    assert.deepEqual([...new Set(names)].filter((name) => !may.includes(name)), []);
    // Nothing between the two returns but the end of the guard.
    assert.match(inner.slice(inner.indexOf("</AppLayout>", guard), layout), /^<\/AppLayout>\s*\);\s*\}\s*$/);
  });

  it("keeps the error until a load succeeded, so a retry does not bring the earlier lists back meanwhile", () => {
    const load = inner.slice(inner.indexOf("const loadData = async"), inner.indexOf("} catch (err) {", inner.indexOf("const loadData = async")));
    assert.deepEqual(load.match(/\bsetError\(/g), ["setError("]);
    assert.ok(load.indexOf("setError(null)") > load.lastIndexOf("await Promise.all("));
    assert.match(load.trimEnd(), /setError\(null\);$/);
  });

  it("is cleared in that one place, by no caller of the load", () => {
    assert.deepEqual(inner.match(/\bsetError\([^)]*\)?/g)?.sort(), ["setError(answeredMessage(err, t(\"page.loadFailed\")", "setError(null)"]);
  });

  it("lets only the load begun last set the lists, the error, loading and refreshing", () => {
    const loads = new Loads();
    const first = loads.begin();
    assert.equal(first(), false);
    const second = loads.begin();
    assert.deepEqual([first(), second()], [true, false]);
    const third = loads.begin();
    assert.deepEqual([first(), second(), third()], [true, true, false]);
    assert.equal(new Loads().begin()(), false);

    assert.match(inner, /const \[loads\] = useState\(\(\) => new Loads\(\)\);/);
    const load = inner.slice(inner.indexOf("const loadData = async"), inner.indexOf("\n  };", inner.indexOf("const loadData = async")));
    assert.match(load, /^const loadData = async \(refresh = false\) => \{\s*const overtaken = loads\.begin\(\);\s*try \{/);
    // Nothing is set between the reads and the question.
    assert.match(load, /await Promise\.all\(\[[\s\S]*?\n      \]\);\s*if \(overtaken\(\)\) \{\s*return;\s*\}\s*set[A-Z]/);
    assert.equal(load.match(/\bawait\b/g)?.length, 1);
    // The load shows no spinner of its own: a reload after a save leaves the lists in view.
    assert.deepEqual(load.match(/\bsetLoading\([^)]*\)/g), ["setLoading(false)"]);
    // Nor does a caller: the page's one setLoading(true) is the failed view's retry, checked above.
    assert.deepEqual(inner.match(/\bsetLoading\([^)]*\)/g)?.sort(), ["setLoading(false)", "setLoading(true)"]);
    assert.match(load, /\} catch \(err\) \{\s*if \(!overtaken\(\)\) \{\s*setError\(.*\);\s*\}\s*\} finally \{\s*if \(!overtaken\(\)\) \{\s*setLoading\(false\);\s*setRefreshing\(false\);\s*\}\s*\}$/);
  });

  it("asks the router for no transceiver of an earlier load's interfaces", () => {
    assert.match(inner, /if \(error \|\| !interfaces\.length\) return;[\s\S]{0,900}\}, \[interfaces, error\]\);/);
    // Nor again while it has not answered, nor before what the page itself waits for.
    assert.match(inner, /if \(reading\) return;\s*reading = true;[\s\S]{0,400}whenFree\(\(\) => ethernetService\.getTransceiver\([\s\S]{0,200}reading = false;/);
  });
});

describe("the interfaces page sidebar header", () => {
  const inner = interfacesScreen();
  const title = inner.indexOf('{t("page.title")}');
  const header = inner.slice(title, inner.indexOf("<Separator />", title));

  it("shows no total while the first load runs", () => {
    assert.ok(title > 0);
    // Loading from the first render on, so the lists that are still empty are not counted.
    assert.match(inner, /const \[loading, setLoading\] = useState\(true\);/);
    assert.match(header, /\{!loading && \(\s*<p className="[^"]*">\s*\{t\("page\.total", \{ count: [^}]*\}\)\}\s*<\/p>\s*\)\}/);
    // Nowhere else, so not outside that condition either.
    assert.equal(inner.split('t("page.total"').length, 2);
  });

  it("shows a refresh as running until the load begun last has ended", () => {
    assert.match(header, /onClick=\{reload\}\s*disabled=\{loading \|\| refreshing\}/);
    assert.match(inner, /const reload = \(\) => \{\s*setRefreshing\(true\);\s*void loadData\(true\);\s*\};/);
    assert.match(header, /<RefreshCw className=\{`h-4 w-4 \$\{loading \|\| refreshing \? "animate-spin" : ""\}`\} \/>/);
    // Set by reload alone (the button and every save); cleared by the load alone (under its overtaken() check, see above).
    assert.deepEqual(inner.match(/\bsetRefreshing\([^)]*\)/g)?.sort(), ["setRefreshing(false)", "setRefreshing(true)"]);
  });
});

describe("the interfaces page's list of types", () => {
  // A type is offered to a user who may read it: the group its backend routes ask for. The table
  // names INTERFACES only for L2TPv3, which has no group of its own: a user who holds INTERFACES
  // holds every group under it, from the backend. WireGuard is under VPN, so INTERFACES does not
  // give it. The VLANs are read with ethernet and bonding.
  const own = (group: string) => [group];
  const features: Record<string, string[]> = {
    bonding: own("BONDING"),
    bridge: own("BRIDGE"),
    dummy: own("DUMMY"),
    ethernet: own("ETHERNET"),
    geneve: own("GENEVE"),
    input: own("INPUT_IFACE"),
    l2tpv3: ["INTERFACES"],
    loopback: own("LOOPBACK"),
    macsec: own("MACSEC"),
    pppoe: own("PPPOE"),
    "pseudo-ethernet": own("PSEUDO_ETHERNET"),
    sstpc: own("SSTPC"),
    tunnel: own("TUNNEL"),
    "virtual-ethernet": own("VIRTUAL_ETHERNET"),
    vlan: ["ETHERNET", "BONDING"],
    vpp: own("VPP"),
    vti: own("VTI"),
    vxlan: own("VXLAN"),
    wireguard: ["WIREGUARD"],
    wireless: own("WIRELESS"),
    wwan: own("WWAN"),
  };
  // A user's answer as the backend gives it: INTERFACES comes with every group under it.
  const underInterfaces = [...new Set(Object.values(features).flat())].filter((group) => group !== "WIREGUARD");
  const reader = (...granted: string[]) => (feature: FeatureGroup) =>
    granted.includes(feature) || (granted.includes("INTERFACES") && underInterfaces.includes(feature));
  const none: ReadonlySet<InterfaceType> = new Set();
  const everyType = Object.keys(features) as InterfaceType[];

  it("goes by one table: each type with the features whose read permission shows it", () => {
    assert.deepEqual(INTERFACE_TYPE_FEATURES, features);
    // The list's order is the table's.
    assert.deepEqual(Object.keys(INTERFACE_TYPE_FEATURES), Object.keys(features));
  });

  it("offers a user the types they may read, and VPP only on a router that has it", () => {
    assert.deepEqual(offeredInterfaceTypes(reader("TUNNEL"), true, none), ["tunnel"]);
    assert.deepEqual(offeredInterfaceTypes(reader("WIREGUARD"), true, none), ["wireguard"]);
    assert.deepEqual(offeredInterfaceTypes(reader("BONDING"), true, none), ["bonding", "vlan"]);
    assert.deepEqual(offeredInterfaceTypes(reader("ETHERNET"), true, none), ["ethernet", "vlan"]);
    assert.deepEqual(offeredInterfaceTypes(reader("INTERFACES"), true, none), everyType.filter((type) => type !== "wireguard"));
    assert.deepEqual(offeredInterfaceTypes(reader("INTERFACES", "WIREGUARD"), false, none), everyType.filter((type) => type !== "vpp"));
    assert.deepEqual(offeredInterfaceTypes(reader("VPP"), true, none), ["vpp"]);
    assert.deepEqual(offeredInterfaceTypes(reader("VPP"), false, none), []);
    assert.deepEqual(offeredInterfaceTypes(reader(), true, none), []);
    // The table asks the type's own group: the parent alone, without the groups the backend passes on, shows L2TPv3 only.
    assert.deepEqual(offeredInterfaceTypes((feature) => feature === "INTERFACES", true, none), ["l2tpv3"]);
  });

  it("leaves out a type once the backend refused its read, the VLANs only when it refused both of theirs", () => {
    const all = reader("INTERFACES", "WIREGUARD");
    assert.deepEqual(offeredInterfaceTypes(all, true, new Set<InterfaceType>(["dummy", "wireguard"])), everyType.filter((type) => type !== "dummy" && type !== "wireguard"));
    assert.deepEqual(offeredInterfaceTypes(reader("ETHERNET", "BONDING"), true, new Set<InterfaceType>(["ethernet"])), ["bonding", "vlan"]);
    assert.deepEqual(offeredInterfaceTypes(reader("ETHERNET", "BONDING"), true, new Set<InterfaceType>(["bonding"])), ["ethernet", "vlan"]);
    assert.deepEqual(offeredInterfaceTypes(reader("ETHERNET", "BONDING"), true, new Set<InterfaceType>(["ethernet", "bonding"])), []);
    // A refused VLAN read is not a kind of its own: the VLANs stay while one of their reads answered.
    assert.deepEqual(offeredInterfaceTypes(reader("ETHERNET"), true, new Set<InterfaceType>(["vlan"])), ["ethernet", "vlan"]);
  });

  it("opens on a type the user is offered: the link's when offered, else Ethernet, else the first offered", () => {
    const full = offeredInterfaceTypes(reader("INTERFACES"), true, none);
    assert.equal(shownInterfaceType(full, null, "", null), "ethernet");
    assert.equal(shownInterfaceType(full, "tunnel", "type=tunnel", null), "tunnel");
    // A type the link names that this user is not offered, or that is no type, is not shown.
    assert.equal(shownInterfaceType(full, "wireguard", "type=wireguard", null), "ethernet");
    assert.equal(shownInterfaceType(full, "ethernets", "type=ethernets", null), "ethernet");
    // A reader of one kind lands on it, not on an Ethernet pane with no Ethernet tile.
    const tunnel = offeredInterfaceTypes(reader("TUNNEL"), true, none);
    assert.equal(shownInterfaceType(tunnel, null, "", null), "tunnel");
    assert.equal(shownInterfaceType(tunnel, "ethernet", "type=ethernet", null), "tunnel");
    assert.equal(shownInterfaceType(offeredInterfaceTypes(reader("WIREGUARD"), true, none), null, "", null), "wireguard");
    assert.equal(shownInterfaceType(offeredInterfaceTypes(reader("BONDING", "WWAN"), true, none), null, "", null), "bonding");
    // VPP on a router without it is not shown; with nothing else to show there is no type.
    assert.equal(shownInterfaceType(offeredInterfaceTypes(reader("VPP", "DUMMY"), false, none), "vpp", "type=vpp", null), "dummy");
    assert.equal(shownInterfaceType(offeredInterfaceTypes(reader("VPP"), false, none), "vpp", "type=vpp", null), null);
    assert.equal(shownInterfaceType(offeredInterfaceTypes(reader("VPP"), true, none), null, "", null), "vpp");
  });

  it("keeps a click on a type until the link changes, and never onto a type that is not offered", () => {
    const full = offeredInterfaceTypes(reader("INTERFACES"), true, none);
    assert.equal(shownInterfaceType(full, "tunnel", "type=tunnel", { link: "type=tunnel", id: "dummy" }), "dummy");
    assert.equal(shownInterfaceType(full, "vlan", "type=vlan&vlanSubTab=vif-s", { link: "type=vlan", id: "dummy" }), "vlan");
    assert.equal(shownInterfaceType(full, null, "", { link: "", id: "wireguard" }), "ethernet");
  });

  it("lets a user change a type by the write permission of the group that shows it, a VLAN by its parent's", () => {
    for (const type of everyType) {
      if (type === "vlan") continue;
      assert.equal(features[type].length, 1, type);
      const [group] = features[type];
      assert.equal(canWriteInterfaceType(reader(group), type, "ethernet"), true, type);
      // No other single group writes it: not the parent (but for L2TPv3, whose group it is), not a neighbour's.
      const others = [...new Set([...Object.values(features).flat(), "INTERFACES", "VPN"])].filter((other) => other !== group);
      for (const other of others) assert.equal(canWriteInterfaceType((feature) => feature === other, type, "ethernet"), false, `${type} by ${other}`);
    }
    assert.equal(canWriteInterfaceType(reader("ETHERNET"), "vlan", "ethernet"), true);
    assert.equal(canWriteInterfaceType(reader("ETHERNET"), "vlan", "bonding"), false);
    assert.equal(canWriteInterfaceType(reader("BONDING"), "vlan", "bonding"), true);
    assert.equal(canWriteInterfaceType(reader("BONDING"), "vlan", "ethernet"), false);
    // A holder of INTERFACES holds every group under it, and so writes every type but WireGuard.
    for (const type of everyType) assert.equal(canWriteInterfaceType(reader("INTERFACES"), type, "ethernet"), type !== "wireguard", type);
  });

  // The screen itself, parsed: its list of types and the type it shows.
  const source = ts.createSourceFile("page.tsx", readFileSync("src/app/network/interfaces/page.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const screen = source.statements.filter(ts.isFunctionDeclaration).find((declaration) => declaration.name?.text === "InterfacesScreen");
  const textOf = (node: ts.Node) => node.getText().replace(/\s+/g, " ");
  const under = <T extends ts.Node>(node: ts.Node, is: (candidate: ts.Node) => candidate is T): T[] => {
    const found: T[] = [];
    const walk = (child: ts.Node) => {
      if (is(child)) found.push(child);
      ts.forEachChild(child, walk);
    };
    walk(node);
    return found;
  };

  it("has one tile for every type of the table, shown when the type is offered and by no check of its own", () => {
    assert.ok(screen?.body);
    const picks = under(screen.body, ts.isJsxAttribute).filter(
      (attribute) => attribute.name.getText() === "onClick" && /^\{\(\) => setSelectedType\(/.test(textOf(attribute.initializer ?? attribute)),
    );
    const tiles: string[] = [];
    for (const pick of picks) {
      const type = /^\{\(\) => setSelectedType\("([a-z0-9-]+)"\)\}$/.exec(textOf(pick.initializer ?? pick))?.[1];
      assert.ok(type, textOf(pick));
      tiles.push(type);
      // The tile is a button, with no visibility of its own.
      const tag = pick.parent.parent;
      assert.ok(ts.isJsxOpeningElement(tag) && tag.tagName.getText() === "button", `${type}: a button`);
      assert.ok(!tag.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText() === "hidden"), `${type}: no hidden of its own`);
      // It is rendered under the one condition that the type is offered.
      const element = tag.parent;
      const wrapped = ts.isParenthesizedExpression(element.parent) ? element.parent : element;
      const condition = wrapped.parent;
      assert.ok(
        ts.isBinaryExpression(condition) && condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && condition.right === wrapped,
        `${type}: rendered under a condition`,
      );
      assert.equal(textOf(condition.left), `offeredTypes.includes("${type}")`, `${type}: under the offer`);
      assert.ok(ts.isJsxExpression(condition.parent), `${type}: under that condition alone`);
    }
    assert.deepEqual(tiles, Object.keys(INTERFACE_TYPE_FEATURES));
  });

  it("derives the offer and the shown type from the table, the permissions, the router's VPP answer and the refused reads", () => {
    assert.ok(screen?.body);
    const declared = Object.fromEntries(
      screen.body.statements
        .filter(ts.isVariableStatement)
        .flatMap((statement) => [...statement.declarationList.declarations])
        .map((declaration) => [declaration.name.getText(), declaration.initializer ? textOf(declaration.initializer) : ""]),
    );
    assert.equal(declared.offeredTypes, "offeredInterfaceTypes(canRead, vppCapabilities?.supported === true, refusedTypes)");
    assert.equal(declared.askedType, 'searchParams.get("type")');
    assert.equal(declared.linkKey, "searchParams.toString()");
    assert.equal(declared.vppUnanswered, 'loading && askedType === "vpp"');
    assert.equal(declared.selectedType, "vppUnanswered ? null : shownInterfaceType(offeredTypes, askedType, linkKey, typePick)");
    assert.equal(declared.setSelectedType, "(id: InterfaceType) => setTypePick({ link: linkKey, id })");
    assert.equal(declared["[typePick, setTypePick]"], "useSectionPick<InterfaceType>(linkKey)");
    // The shown type is set nowhere else: no effect copies the link into it.
    const calls = under(screen.body, ts.isCallExpression).map((call) => call.expression.getText());
    assert.equal(calls.filter((name) => name === "setTypePick").length, 1);
    assert.equal(calls.filter((name) => name === "offeredInterfaceTypes").length, 1);
    assert.equal(calls.filter((name) => name === "shownInterfaceType").length, 1);
    // No tile's visibility is decided on a refused read beside the offer.
    // (Its state's declaration, then the one use.)
    assert.deepEqual(under(screen.body, ts.isIdentifier).filter((name) => name.text === "refusedTypes").map((name) => textOf(name.parent)), [
      "refusedTypes",
      "offeredInterfaceTypes(canRead, vppCapabilities?.supported === true, refusedTypes)",
    ]);
  });

  it("asks what the user may change through the table alone: the screen names no feature, and each pane's buttons go by that pane's type", () => {
    assert.ok(screen?.body);
    const declared = Object.fromEntries(
      screen.body.statements
        .filter(ts.isVariableStatement)
        .flatMap((statement) => [...statement.declarationList.declarations])
        .map((declaration) => [declaration.name.getText(), declaration.initializer ? textOf(declaration.initializer) : ""]),
    );
    assert.equal(declared.canWriteType, "(type: InterfaceType) => canWriteInterfaceType(canWrite, type, vlanParent)");
    assert.equal(declared.canWriteVlanParentType, 'canWriteType("vlan")');
    assert.equal(declared.canWriteSelectedType, "() => selectedType !== null && canWriteType(selectedType)");
    // The permission questions are asked in those places and the offer, and nowhere by a feature's name.
    const uses = (name: string) => under(screen.body!, ts.isIdentifier).filter((identifier) => identifier.text === name).map((identifier) => textOf(identifier.parent));
    assert.deepEqual(uses("canWrite"), ["canWriteInterfaceType(canWrite, type, vlanParent)"]);
    assert.deepEqual(uses("canRead"), ["offeredInterfaceTypes(canRead, vppCapabilities?.supported === true, refusedTypes)"]);
    assert.deepEqual(under(screen.body, ts.isPropertyAccessExpression).filter((access) => access.expression.getText() === "FeatureGroup").map(textOf), []);
    // A pane is one arm of the choice on the shown type. Every control of a pane that opens an edit or a delete
    // sits directly under that pane's own question, and under nothing wider; the VLAN rows, drawn outside the
    // panes, under their parent's.
    const paneOf = (from: ts.Node) => {
      for (let node = from; node.parent && node !== screen.body; node = node.parent) {
        const choice = node.parent;
        if (!ts.isConditionalExpression(choice) || choice.whenTrue !== node) continue;
        const shown = /^selectedType === "([a-z0-9-]+)"$/.exec(textOf(choice.condition))?.[1];
        if (shown) return shown;
      }
      return null;
    };
    const gateOf = (from: ts.Node) => {
      for (let node = from; node.parent && node !== screen.body; node = node.parent) {
        const condition = node.parent;
        if (ts.isBinaryExpression(condition) && condition.right === node && /canWrite/.test(textOf(condition.left))) {
          return condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? textOf(condition.left) : textOf(condition);
        }
      }
      return null;
    };
    const opens = /\b(open[A-Z]\w*(Modal|Vif)|openDelete\w*|setEditing[A-Z]\w*)\(/;
    const gated: Record<string, Set<string>> = {};
    for (const attribute of under(screen.body, ts.isJsxAttribute)) {
      if (attribute.name.getText() !== "onClick" || !attribute.initializer || !opens.test(textOf(attribute.initializer))) continue;
      // The create button starts one of every type; it is disabled by the shown type's question (below).
      if (textOf(attribute.initializer).includes("handleCreateVlan()")) continue;
      const pane = paneOf(attribute);
      const gate = gateOf(attribute);
      assert.equal(gate, pane ? `canWriteType("${pane}")` : "canWriteVlanParentType", `${pane ?? "a VLAN row"}: ${textOf(attribute)}`);
      (gated[pane ?? "vlan"] ??= new Set()).add(/openDelete/.test(textOf(attribute.initializer)) ? "delete" : "edit");
    }
    // Every type with rows of its own has both, so the walk found them (WireGuard's are on its own page).
    assert.deepEqual(
      Object.fromEntries(Object.entries(gated).map(([pane, kinds]) => [pane, [...kinds].sort()])),
      Object.fromEntries(everyType.filter((type) => type !== "wireguard").map((type) => [type, ["delete", "edit"]])),
    );
    // No question is asked about a type anywhere but as such a gate, whole: none is widened or joined to another.
    for (const call of under(screen.body, ts.isCallExpression)) {
      if (call.expression.getText() !== "canWriteType" || ts.isVariableDeclaration(call.parent)) continue;
      if (textOf(call) === "canWriteType(selectedType)") continue;
      const condition = call.parent;
      assert.ok(ts.isBinaryExpression(condition) && condition.left === call && condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && ts.isJsxExpression(condition.parent), textOf(condition));
      assert.equal(textOf(call), `canWriteType("${paneOf(call)}")`);
    }
    // The other two are used where they were: the create button and the delete confirm go by the shown type,
    // the VLAN rows by their parent.
    const usesOf = (name: string) => under(screen.body!, ts.isIdentifier).filter((identifier) => identifier.text === name && !ts.isVariableDeclaration(identifier.parent));
    const statementOf = (from: ts.Node) => {
      let node = from;
      while (!ts.isJsxAttribute(node) && !ts.isIfStatement(node) && node.parent) node = node.parent;
      return textOf(node);
    };
    assert.deepEqual(usesOf("canWriteSelectedType").map(statementOf).sort(), [
      "disabled={!canWriteSelectedType() || refreshing}",
      "if (!canWriteSelectedType()) return;",
    ]);
    const vlanUses = usesOf("canWriteVlanParentType");
    assert.ok(vlanUses.length > 0);
    for (const use of vlanUses) {
      const condition = use.parent;
      assert.ok(ts.isBinaryExpression(condition) && condition.left === use && condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && ts.isJsxExpression(condition.parent), textOf(condition).slice(0, 120));
      assert.equal(paneOf(use), null, "a VLAN gate inside another type's pane");
    }
    // The create button is the one that starts a new interface of the shown type.
    const create = under(screen.body, ts.isJsxAttribute).filter((attribute) => attribute.name.getText() === "onClick" && textOf(attribute).includes("handleCreateVlan()"));
    assert.equal(create.length, 1);
    const createTag = create[0].parent.parent;
    assert.ok(ts.isJsxOpeningElement(createTag) && createTag.attributes.properties.some((attribute) => textOf(attribute) === "disabled={!canWriteSelectedType() || refreshing}"));
  });

  it("shows no pane when there is no type to show: a spinner while the load runs, then that this device has none of the user's types", () => {
    assert.ok(screen?.body);
    const guards = screen.body.statements.filter(ts.isIfStatement);
    const guard = guards.find((statement) => textOf(statement.expression) === "!error && selectedType === null");
    assert.ok(guard && ts.isBlock(guard.thenStatement) && guard.thenStatement.statements.length === 1, "one return under the guard");
    // Ahead of the failed-load view and of the page's layout.
    assert.ok(guards.indexOf(guard) < guards.findIndex((statement) => textOf(statement.expression) === "error"));
    const [returned] = guard.thenStatement.statements;
    assert.ok(ts.isReturnStatement(returned) && returned.expression);
    const shown = under(returned.expression, ts.isConditionalExpression).map((choice) => [textOf(choice.condition), textOf(choice.whenTrue), textOf(choice.whenFalse)]);
    assert.deepEqual(shown, [
      ["loading", "( <PageLoading /> )", '( <div className="flex items-center justify-center h-full"> <p className="text-sm text-muted-foreground">{t("page.noTypes")}</p> </div> )'],
    ]);
    for (const locale of ["en", "zh-CN"]) {
      const catalog = messageCatalog(locale, "interfaces");
      assert.ok(typeof catalog.page.noTypes === "string" && catalog.page.noTypes.trim() !== "", `${locale} page.noTypes`);
    }
  });
});
