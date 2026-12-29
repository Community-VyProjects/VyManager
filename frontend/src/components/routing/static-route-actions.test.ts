import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { saveStaticRoute, staticRouteDeleteAction } from "./static-route-actions";
import { apiClient } from "../../lib/api/client";
import { caughtMessage } from "../../lib/api-error";
import type { StaticRoute } from "../../lib/api/static-routes";
import { staticRouteFields, type StaticRouteFeatures } from "../../lib/api/static-routes-save-ops";

type Translator = Parameters<typeof staticRouteDeleteAction>[2];
type CommonTranslator = Parameters<typeof staticRouteDeleteAction>[3];
const t = ((key: string) => key) as unknown as Translator;
const tc = ((key: string) => key) as unknown as CommonTranslator;

const V15: StaticRouteFeatures = { ipv4Segments: true, bfdSourceProfile: false, dhcpInterfaceMulti: true };
const ROUTE: StaticRoute = {
  destination: "198.51.100.0/24",
  description: "a",
  next_hops: [],
  interfaces: [],
  blackhole: false,
  reject: false,
  dhcp_interfaces: [],
  route_type: "ipv4",
};

/** Every POST answers a refused commit; returns the endpoints posted to. */
async function withRefusedCommits(run: (posts: string[]) => Promise<void>) {
  const posts: string[] = [];
  const original = apiClient.post;
  apiClient.post = (async (endpoint: string) => {
    posts.push(endpoint);
    return { success: false, error: "dev text" };
  }) as typeof apiClient.post;
  try {
    await run(posts);
  } finally {
    apiClient.post = original;
  }
}

const rejection = (promise: Promise<unknown>) => promise.then(() => null, (err: unknown) => err);

describe("static route actions", () => {
  const original = staticRouteFields(ROUTE);
  const changed = { ...original, description: "b" };

  it("a refused VRF save and delete reject with the device text", async () => {
    await withRefusedCommits(async (posts) => {
      const saved = await rejection(saveStaticRoute({ kind: "vrf", vrf: "T-red" }, "ipv4", original, changed, V15));
      assert.notEqual(saved, null, "the VRF save resolved on a refused commit");
      assert.equal(caughtMessage(saved, "fallback"), "dev text");
      assert.equal(posts[0], "/vyos/vrf/batch");

      const action = staticRouteDeleteAction({ kind: "vrf", vrf: "T-red" }, ROUTE, t, tc);
      const deleted = await rejection(action.run());
      assert.notEqual(deleted, null, "the VRF delete resolved on a refused commit");
      assert.equal(caughtMessage(deleted, "fallback"), "dev text");
    });
  });

  it("an unchanged VRF form sends nothing and resolves", async () => {
    await withRefusedCommits(async (posts) => {
      await saveStaticRoute({ kind: "vrf", vrf: "T-red" }, "ipv4", original, structuredClone(original), V15);
      assert.deepEqual(posts, []);
    });
  });

  it("the screens keep an edit subject after close, remount per open and gate every write opener", () => {
    const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    const page = read("app/routing/static-failover/static-routes/page.tsx");
    const accordion = read("components/routing/RoutingTablesAccordion.tsx");
    const vrfTab = read("components/vrf/VrfStaticRoutesTab.tsx");
    const failover = read("components/failover/FailoverContent.tsx");
    for (const [file, src] of [["page", page], ["accordion", accordion], ["vrfTab", vrfTab]] as const) {
      // No dialog clears its subject (or falls back to a placeholder scope) on close.
      assert.doesNotMatch(src, /if \(!open\)|\?\? 0 \}|setEditing\w*\(null\);\n\s*\}/, file);
      assert.doesNotMatch(src, /onClick=\{\(\) => set(Editing|Edit|Create|Table|Route)\w*\(/, file);
      assert.match(src, /setModalKey\(\(k\) => k \+ 1\);/, file);
    }
    assert.equal(page.match(/key=\{`[a-z-]+-\$\{modalKey\}`\}/g)?.length, 6);
    assert.equal(page.match(/if \(!hasWrite\) return;/g)?.length, 7);
    assert.equal(accordion.match(/if \(!canWrite\) return;/g)?.length, 2);
    assert.equal(vrfTab.match(/if \(!canWrite\) return;/g)?.length, 2);
    assert.equal(failover.match(/if \(!canEdit\) return;/g)?.length, 3);
    assert.match(vrfTab, /\{canWrite && \(\n\s*<StaticRouteModal\n\s*key=\{modalKey\}/);
    assert.match(failover, /\{canEdit && capabilities && \(\n\s*<FailoverRouteModal/);
    // The section and family come from the URL during render; no effect copies them into state.
    assert.doesNotMatch(page, /useEffect\(\(\) => \{\n\s*const section/);
    assert.match(page, /const activeTab = tabPick\?\.url === url \? tabPick\.value : \(staticRouteTabFromSearch\(get\) \?\? "routes"\);/);
    assert.match(page, /const selectedType = familyPick\?\.url === url \? familyPick\.value : \(staticRouteFamilyFromSearch\(get\) \?\? "ipv4"\);/);
    // The table's edit and delete are real buttons beside the accordion trigger, not inside it.
    const trigger = accordion.slice(accordion.indexOf("<AccordionTrigger"), accordion.indexOf("</AccordionTrigger>"));
    assert.doesNotMatch(trigger, /role="button"|onClick|<Button/);
    assert.doesNotMatch(accordion, /role="button"/);
  });

  it("the numeric fields are text: a number input reports an empty value for text it cannot parse", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    for (const [file, fields] of [
      ["StaticRouteModal.tsx", 6], ["RoutingTableModal.tsx", 1], ["CreateMrouteModal.tsx", 1],
    ] as const) {
      const src = read(`./${file}`);
      assert.doesNotMatch(src, /type="number"/, file);
      assert.equal(src.match(/<NumberField\b/g)?.length, fields, file);
    }
  });

  it("a refused global or table save and delete reject through the static routes client", async () => {
    for (const scope of [{ kind: "global" as const }, { kind: "table" as const, tableId: 10 }]) {
      await withRefusedCommits(async (posts) => {
        const saved = await rejection(saveStaticRoute(scope, "ipv4", original, changed, V15));
        assert.equal(caughtMessage(saved, "fallback"), "dev text", scope.kind);
        const deleted = await rejection(staticRouteDeleteAction(scope, ROUTE, t, tc).run());
        assert.equal(caughtMessage(deleted, "fallback"), "dev text", scope.kind);
        assert.deepEqual(posts, ["/vyos/static-routes/batch", "/vyos/static-routes/batch"], scope.kind);
      });
    }
  });
});
