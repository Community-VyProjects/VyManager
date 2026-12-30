import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { messageCatalog } from "@/lib/test-messages";

// The interfaces page's delete confirms read every interface kind's catalog through one hook. These
// checks catch a key that is missing from a catalog or from one locale.

const SOURCE = "src/components/interfaces/useInterfaceDeleteActions.tsx";

const lookup = (locale: string, namespace: string, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (node, key) => (node as Record<string, unknown> | undefined)?.[key],
      messageCatalog(locale, namespace),
    );

describe("the interface delete confirms' strings", () => {
  const source = readFileSync(SOURCE, "utf8");
  const namespaces = new Map(
    [...source.matchAll(/const (t\w*) = useTranslations\("(\w+)"\);/g)].map((m) => [m[1], m[2]] as const),
  );

  it("reads every key it names from a catalog both locales have", () => {
    const reads = [...source.matchAll(/\b(t\w*)(?:\.rich)?\("([a-zA-Z0-9.]+)"/g)].map((m) => [m[1], m[2]] as const);
    assert.ok(reads.length > 40);
    for (const [translator, key] of reads) {
      const namespace = namespaces.get(translator);
      assert.ok(namespace, `${translator} has no namespace`);
      for (const locale of ["en", "zh-CN"]) {
        assert.equal(typeof lookup(locale, namespace, key), "string", `${locale} ${namespace}.${key}`);
      }
    }
  });

  it("reads the keys it builds from a value", () => {
    for (const locale of ["en", "zh-CN"]) {
      for (const level of ["vif", "vifS", "vifC"]) {
        assert.equal(typeof lookup(locale, "vlan", `delete.types.${level}`), "string", `${locale} ${level}`);
      }
      // The only virtual-ethernet delete problem.
      assert.equal(typeof lookup(locale, "virtualEthernet", "delete.inNamespace"), "string", locale);
    }
    assert.match(source, /tVlan\(`delete\.types\.\$\{VLAN_LEVEL_KEY\[target\.level\]\}`\)/);
    assert.match(source, /tVeth\(`delete\.\$\{problem\.key\}`, problem\.values\)/);
  });
});
