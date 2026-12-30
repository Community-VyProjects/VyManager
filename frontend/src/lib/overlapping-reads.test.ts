import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Answers } from "./refused-reads";
import { sourceCode } from "./test-source";

const SRC = join(import.meta.dirname, "..");

describe("Answers", () => {
  it("drops an answer only when a newer one is shown", () => {
    const answers = new Answers();
    const first = answers.begin();
    const second = answers.begin();
    const third = answers.begin();
    assert.equal(first(), true); // the newer ones have not answered
    assert.equal(third(), true);
    assert.equal(second(), false);
    assert.equal(answers.begin()(), true);
  });

  it("drops every read begun before a state that came without one", () => {
    const answers = new Answers();
    const before = answers.begin();
    answers.supersede();
    const after = answers.begin();
    assert.deepEqual([before(), after()], [false, true]);
  });
});

/**
 * The reads that can be started again while they run, by a signal, a timer, a selection, a host's new
 * config or a second control. Every other page's load waits for itself: its Refresh and its writes are
 * off until it answered.
 */
const OVERLAPPING: Record<string, string[]> = {
  "app/firewall/policies/page.tsx": ["counterLoads", "groupLoads"],
  "app/network/interfaces/page.tsx": ["loads"],
  "app/page.tsx": ["layoutLoads"],
  "app/pki/page.tsx": ["loads"],
  "app/service/pppoe-server/page.tsx": ["sessionLoads"],
  "app/system/settings/page.tsx": ["loads"],
  "app/vpn/ipsec/page.tsx": ["statusLoads"],
  "app/vpn/openvpn/page.tsx": ["loads"],
  "app/vpn/wireguard/page.tsx": ["statusLoads"],
  "components/auth/TwoFactorPolicyCard.tsx": ["loads"],
  "components/bfd/BfdContent.tsx": ["liveLoads"],
  "components/bgp/BgpContent.tsx": ["loads"],
  "components/config/CommitHistoryPanel.tsx": ["loads"],
  "components/config/PendingChangesBanner.tsx": ["answers", "diffLoads"],
  "components/container/ContainersTab.tsx": ["imageLoads"],
  "components/firewall/use-firewall-separators.ts": ["answers"],
  "components/isis/IsisContent.tsx": ["loads"],
  "components/network/TransceiverDiagnosticsDialog.tsx": ["loads"],
  "components/ospf/OspfContent.tsx": ["loads"],
  "components/ospfv3/Ospfv3Content.tsx": ["loads"],
  "components/rpki/RpkiContent.tsx": ["keyLoads"],
  "components/service/dhcp-server/DHCPServerContent.tsx": ["leaseLoads"],
  "components/service/dns-dynamic/DNSDynamicContent.tsx": ["statusLoads"],
  "contexts/SearchContext.tsx": ["builds"],
  "hooks/useSiteUpdates.ts": ["loads"],
  "lib/banner-feed.ts": ["configDiff", "commitConfirm", "powerStatus"],
  "store/org-store.ts": ["answers"],
  "store/permissions-store.ts": ["asks"],
  "store/session-store.ts": ["answers"],
};

describe("reads that can overlap", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"))
    .sort()
    .map((path) => [path, sourceCode(path)] as const);

  it("ask Loads or Answers which of them counts, on every screen that has them", () => {
    const found = Object.fromEntries(
      files
        .map(([path, text]) => [path, [...text.matchAll(/(\w+)(?: = useState\(\(\) =>|\] = useState\(\(\) =>|:| =) new (?:Loads|Answers)\(\)/g)].map(([, name]) => name).sort()] as const)
        .filter(([, names]) => names.length > 0),
    );
    assert.deepEqual(found, Object.fromEntries(Object.entries(OVERLAPPING).map(([path, names]) => [path, [...names].sort()])));
  });

  it("begin each such read, and ask before anything is set", () => {
    for (const [path, text] of files) {
      const begun = [...text.matchAll(/const (overtaken|counts) = [\w.[\]]+\.begin\(\);/g)];
      if (path in OVERLAPPING) assert.ok(begun.length > 0, path);
      for (const [, asks] of begun) assert.match(text, new RegExp(`if \\(!?${asks}\\(\\)|&& !?${asks}\\(\\)`), path);
    }
  });

  it("keep no counter of their own", () => {
    // `const mine = ++x.current`, or a counter raised by one and then read into a name.
    const own = files.filter(([, text]) => /= \+\+\w+(?:\.current)?;|(\w+(?:\.current)?) \+= 1;\s*const \w+ = \1;/.test(text)).map(([path]) => path);
    assert.deepEqual(own, []);
  });

  it("leave the unsaved changes to the banner stream, the one place that orders their reads", () => {
    const readers = files.filter(([path, text]) => /configService\.getDiff\(/.test(text) && path !== "lib/api/config.ts").map(([path]) => path);
    assert.deepEqual(readers, ["hooks/useBannerEvents.ts"]);
  });
});
