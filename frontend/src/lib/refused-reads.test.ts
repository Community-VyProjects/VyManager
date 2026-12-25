import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { answeredMessage } from "./api-error";
import { Loads, RefusedReads, isRefused } from "./refused-reads";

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
function interfacesPageInner(): string {
  const page = readFileSync("src/app/network/interfaces/page.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  return page.slice(page.indexOf("function InterfacesScreen"), page.indexOf("function InterfacesPageInner"));
}

describe("the interfaces page after a load that failed", () => {
  // The lists, totals and capabilities in state are then those of an earlier load, or none.
  const inner = interfacesPageInner();
  const layout = inner.indexOf("\n  return (\n    <AppLayout>\n      <div");

  it("shows the error with a way to try again, and nothing of the page that shows or uses those lists", () => {
    assert.ok(layout > 0);
    const guard = inner.lastIndexOf("\n  if (error) {\n    return (", layout);
    assert.ok(guard > 0, "the error is returned before the page's layout");
    const shown = inner.slice(guard, layout);
    assert.match(shown, /\{error\}/);
    assert.match(shown, /setLoading\(true\);\s*void loadData\(\);/);
    assert.match(shown, /disabled=\{loading\}/);
    // Whatever else the page holds is of an earlier load: the box may use these names and no other.
    const may = "if error return AppLayout div className AlertCircle h3 p t Button variant size disabled loading onClick setLoading true void loadData RefreshCw".split(" ");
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
    // Nor does a caller: the page's one setLoading(true) is the error box's retry, checked above.
    assert.deepEqual(inner.match(/\bsetLoading\([^)]*\)/g)?.sort(), ["setLoading(false)", "setLoading(true)"]);
    assert.match(load, /\} catch \(err\) \{\s*if \(!overtaken\(\)\) \{\s*setError\(.*\);\s*\}\s*\} finally \{\s*if \(!overtaken\(\)\) \{\s*setLoading\(false\);\s*setRefreshing\(false\);\s*\}\s*\}$/);
  });

  it("asks the router for no transceiver of an earlier load's interfaces", () => {
    assert.match(inner, /if \(error \|\| !interfaces\.length\) return;[\s\S]{0,700}\}, \[interfaces, error\]\);/);
  });
});

describe("the interfaces page sidebar header", () => {
  const inner = interfacesPageInner();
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
  // A type is offered to a user who may read it: the group its backend routes ask for, or
  // INTERFACES, which gives every group under it. WireGuard is under VPN, so INTERFACES does
  // not give it; L2TPv3 has no group of its own. The VLANs are read with ethernet and bonding.
  const own = (group: string) => `(canRead(FeatureGroup.${group}) || canRead(FeatureGroup.INTERFACES))`;
  const gates: Record<string, string> = {
    bonding: own("BONDING"),
    bridge: own("BRIDGE"),
    dummy: own("DUMMY"),
    ethernet: own("ETHERNET"),
    geneve: own("GENEVE"),
    input: own("INPUT_IFACE"),
    l2tpv3: "canRead(FeatureGroup.INTERFACES)",
    loopback: own("LOOPBACK"),
    macsec: own("MACSEC"),
    pppoe: own("PPPOE"),
    "pseudo-ethernet": own("PSEUDO_ETHERNET"),
    sstpc: own("SSTPC"),
    tunnel: own("TUNNEL"),
    "virtual-ethernet": own("VIRTUAL_ETHERNET"),
    vlan: "(canRead(FeatureGroup.ETHERNET) || canRead(FeatureGroup.BONDING) || canRead(FeatureGroup.INTERFACES))",
    vpp: `${own("VPP")} && vppCapabilities?.supported`,
    vti: own("VTI"),
    vxlan: own("VXLAN"),
    wireguard: "canRead(FeatureGroup.WIREGUARD)",
    wireless: own("WIRELESS"),
    wwan: own("WWAN"),
  };
  // Hidden once the backend refused its read. A refused VPP read leaves no capabilities, so its gate above already takes the tile away.
  const hidden: Record<string, string | null> = {
    vlan: 'hidden={refusedTypes.has("ethernet") && refusedTypes.has("bonding")}',
    vpp: null,
  };

  const inner = interfacesPageInner();
  const title = inner.indexOf('{t("page.title")}');
  const list = inner.slice(title, inner.indexOf("</ScrollArea>", title));
  const picks = [...list.matchAll(/onClick=\{\(\) => setSelectedType\("([a-z0-9-]+)"\)\}/g)];

  it("has one tile for every type, and no other", () => {
    assert.ok(title > 0);
    assert.deepEqual(picks.map((pick) => pick[1]).sort(), Object.keys(gates).sort());
  });

  for (const pick of picks) {
    const type = pick[1];
    it(`offers ${type} to a user who may read it, and hides it once its read was refused`, () => {
      const at = pick.index ?? -1;
      const button = list.lastIndexOf("<button", at);
      // The button's opening tag ends at the ">" on a line of its own.
      const tag = list.slice(button, button + list.slice(button).search(/\n\s*>\n/));
      assert.ok(button > 0 && tag.includes(pick[0]), "the tile's button is the one that picks the type");
      assert.ok(
        list.slice(0, button).trimEnd().endsWith(`{${gates[type]} && (`),
        `the ${type} tile is under ${gates[type]}`,
      );
      const expected = type in hidden ? hidden[type] : `hidden={refusedTypes.has("${type}")}`;
      assert.deepEqual(tag.match(/\bhidden=\{.*\}$/gm) ?? [], expected === null ? [] : [expected], `the ${type} tile's hidden`);
    });
  }
});
