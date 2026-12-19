import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const screens = readdirSync(dir).filter((file) => file.endsWith(".tsx"));
const read = (file: string) => readFileSync(join(dir, file), "utf8");

describe("DHCP server dialogs", () => {
  for (const file of screens) {
    it(`${file} shows the backend error detail`, () => {
      assert.doesNotMatch(read(file), /instanceof Error/);
    });
  }

  for (const file of screens.filter((name) => name.endsWith("Modal.tsx"))) {
    it(`${file} ignores close while saving`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /onOpenChange=\{onOpenChange\}/);
      assert.match(source, /if \(!next && loading\) return;/);
    });
  }

  for (const file of screens) {
    it(`${file} keeps line breaks in device errors`, () => {
      assert.doesNotMatch(read(file), /className="text-sm text-destructive">/);
    });
  }

  for (const file of [
    "DHCPNetworkOptionsModal.tsx",
    "DHCPClientClassModal.tsx",
    "DHCPFailoverModal.tsx",
    "DHCPDdnsModal.tsx",
    "DHCPServerSettingsModal.tsx",
    "AddLeaseToStaticMappingModal.tsx",
    "RangeModal.tsx",
    "StaticMappingModal.tsx",
  ]) {
    it(`${file} scrolls inside its height cap`, () => {
      assert.match(read(file), /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/);
    });
  }

  it("network options dialog has no unclipped ScrollArea", () => {
    assert.doesNotMatch(read("DHCPNetworkOptionsModal.tsx"), /ScrollArea/);
  });

  it("sidebar network list can shrink and scroll", () => {
    assert.match(read("DHCPServerContent.tsx"), /\{\/\* Network List \*\/\}\n\s*<ScrollArea className="flex-1 min-h-0">/);
  });

  it("a failed lease load shows the error instead of an empty list", () => {
    const source = read("DHCPServerContent.tsx");
    assert.match(source, /setLeasesError\(caughtMessage\(err, t\("page\.errors\.loadLeasesFailed"\)\)\);/);
    const errorBranch = source.indexOf(") : leasesError ? (");
    assert.notEqual(errorBranch, -1);
    assert.ok(errorBranch < source.indexOf(") : filteredLeases.length === 0 ? ("));
    assert.match(source, /\) : leasesError \? \(\n\s*<div className="m-4">\n\s*<FormErrorLine message=\{leasesError\} \/>/);
    // The lease count and every lease number stay blank while the read failed.
    assert.match(source, /\{!leasesError && t\("page\.leaseCount"/);
    assert.equal(source.match(/leasesError \? "—" :/g)?.length, 2);
  });

  it("every page toggle, delete and lease release goes through the one page confirm", () => {
    const source = read("DHCPServerContent.tsx");
    assert.equal(source.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.match(
      source,
      /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/,
    );
    assert.equal(source.match(/setConfirmSubject\(/g)?.length, 1);
    assert.doesNotMatch(source, /<Dialog\b|DialogContent|disableConfirm|clearLeaseTarget|deleteRangeTarget|setDeleting/);
    for (const kind of ["networkToggle", "globalToggle", "deleteNetwork", "deleteSubnet", "deleteMapping", "deleteRange", "releaseLease"]) {
      assert.match(source, new RegExp(`openConfirm\\(\\{\\s*kind: "${kind}"`), kind);
    }
    assert.match(source, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
  });

  it("disabling the last enabled shared network is refused in the confirm without a commit", () => {
    const source = read("DHCPServerContent.tsx");
    assert.match(
      source,
      /if \(enabled <= 1\) throw new Error\(t\("page\.errors\.lastNetwork"\)\);\n\s*return dhcpServerService\.setSharedNetworkDisable\(name\);/,
    );
  });

  it("write controls are hidden from read-only users", () => {
    const source = read("DHCPServerContent.tsx");
    assert.match(source, /const hasWrite = canWrite\(FeatureGroup\.DHCP\);/);
    const toggle = source.indexOf("onClick={requestToggleGlobalDisable}");
    assert.ok(source.lastIndexOf("{hasWrite && (", toggle) > source.lastIndexOf("</Button>", toggle));
  });

  it("global enable/disable sits with the server-wide sidebar buttons", () => {
    const source = read("DHCPServerContent.tsx");
    const toggle = source.indexOf("onClick={requestToggleGlobalDisable}");
    assert.ok(toggle > 0);
    assert.ok(toggle < source.indexOf("{/* Network List */}"));
    assert.equal(source.split("onClick={requestToggleGlobalDisable}").length, 2);
  });

  it("range and static mapping edits pass the full stored row", () => {
    const source = read("DHCPServerContent.tsx");
    assert.match(source, /const \{ subnet: rangeSubnet, \.\.\.stored \} = range;\s*setEditingRange\(\{ subnet: rangeSubnet, range: stored \}\);/);
    assert.match(source, /const \{ subnet: mappingSubnet, \.\.\.stored \} = mapping;/);
  });

  it("add-lease-to-static uses the shared mapping validate and submit", () => {
    const source = read("AddLeaseToStaticMappingModal.tsx");
    assert.match(source, /validateMappingCreate\(/);
    assert.match(source, /submitMappingCreate\(/);
    assert.match(source, /isIPInSubnet\(/);
  });

  it("the page uses the shared IPv4 helpers", () => {
    const source = read("DHCPServerContent.tsx");
    assert.match(source, /import \{ isIPInSubnet \} from "\.\/dhcp-server-form";/);
    assert.match(source, /import \{ ipv4ToNumber \} from "@\/lib\/validators\/ipv4-address";/);
    assert.doesNotMatch(source, /function isIpInSubnet|<< 24/);
  });

  it("existing-network pick uses the shared select", () => {
    const source = read("DHCPServerModal.tsx");
    assert.doesNotMatch(source, /<select|type="radio"/);
    assert.match(source, /<NamedListSelect/);
  });
});
