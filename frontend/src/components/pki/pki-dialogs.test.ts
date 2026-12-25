import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(here, file), "utf8");
const PAGE = "../../app/pki/page.tsx";
const page = read(PAGE);
const components = readdirSync(here).filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts"));
const dialogs = components.filter((file) => file.endsWith("Modal.tsx")).sort();
const ITEM_DIALOGS = {
  "CAModal.tsx": "ca",
  "CertificateModal.tsx": "certificate",
  "DHModal.tsx": "dh",
  "KeyPairModal.tsx": "key_pair",
  "OpenSSHModal.tsx": "openssh",
  "OpenVPNSecretModal.tsx": "openvpn",
};

describe("PKI dialogs", () => {
  it("finds every modal; deletes are the page confirm's", () => {
    assert.deepEqual(dialogs, [...Object.keys(ITEM_DIALOGS), "X509DefaultsModal.tsx"]);
  });

  it("the shared frame ignores close while saving, locks its fields and shows the error", () => {
    const frame = read("PkiFormDialog.tsx");
    assert.match(frame, /if \(!next && saving\) return;/);
    assert.match(frame, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
    assert.match(frame, /max-h-\[85vh\] overflow-y-auto/);
    assert.match(frame, /<form noValidate onSubmit=\{handleSubmit\}/);
    assert.match(frame, /<fieldset disabled=\{saving\}/);
    assert.match(frame, /<FormErrorLine message=\{error\} \/>/);
    // A failed save returns before the close.
    assert.match(frame, /setError\(caughtMessage\(err, failed\)\);\n\s*return;\n\s*\} finally \{\n\s*setSaving\(false\);\n\s*\}\n\s*onOpenChange\(false\);\n\s*onSuccess\(\);/);
  });

  for (const file of dialogs) {
    const source = read(file);

    it(`${file} is the shared frame, seeded once per open`, () => {
      assert.equal(source.match(/<PkiFormDialog\n/g)?.length, 1);
      assert.match(source, /= usePkiSave\(\{ onOpenChange, onSuccess \}\);/);
      assert.doesNotMatch(source, /useEffect|<Dialog\b|exhaustive-deps/);
    });

  }

  it("every picker is locked while saving, also inside the shared fields", () => {
    const picker = /<(?:Select|NamedListSelect|CountrySelect|KeySizeSelect|GenerateKeyFields|SubjectFields|DistinguishedNameFields)\s[\s\S]*?[^=]>/g;
    const tags = [...dialogs, "PkiFields.tsx"].flatMap((file) => read(file).match(picker) ?? []);
    assert.equal(tags.length, 16);
    for (const tag of tags) assert.match(tag, /(?:disabled|saving)=\{saving\}/, tag);
  });

  it("no screen file reads a thrown message or styles an error itself", () => {
    for (const file of [...components, PAGE]) {
      const source = read(file);
      assert.doesNotMatch(source, /\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)|\bresult\.(?:success|error)\b/, file);
      assert.doesNotMatch(source, /bg-destructive\/10|type="number"/, file);
    }
  });

  it("every Add dialog checks the name against its own kind and remounts per open", () => {
    for (const [file, kind] of Object.entries(ITEM_DIALOGS)) {
      assert.match(read(file), /nameProblem\(name, existingNames\)/, file);
      const component = file.replace(".tsx", "");
      const block = page.slice(page.indexOf(`<${component}\n`)).split("/>")[0];
      assert.match(block, /key=\{`[a-z-]+-\$\{modalKey\}`\}/, file);
      assert.ok(block.includes(`existingNames={pkiItemNames(config, "${kind}")}`), file);
    }
  });

  it("value lists come from capabilities", () => {
    assert.match(read("CertificateModal.tsx"), /rsa_key_sizes: acmeKeySizes, listen_address_ipv6: listenIpv6 \} = capabilities\.features\.acme;/);
    assert.match(read("OpenSSHModal.tsx"), /const publicTypes = capabilities\.features\.openssh\.public_types;/);
  });

  it("an ACME create drops what the other tabs hold", () => {
    assert.match(read("CertificateModal.tsx"), /mode === "acme" \? acmeCreateForm\(entered\) : entered;/);
  });

  it("every reading of a stored secret names its armor", () => {
    const panel = read("PKIDetailPanel.tsx");
    assert.equal(panel.match(/<RevealableField\n/g)?.length, 6);
    assert.equal(panel.match(/pemLabel=\{secretPemLabel\(/g)?.length, 6);
    // A type stored without its key has no public key to show.
    assert.match(panel, /\{item\.public_key && \(\n\s*<ValueField\n\s*label=\{t\("shared\.publicKey"\)\}\n\s*value=\{item\.public_type \? /);
  });
});

describe("the PKI page", () => {
  it("stays mounted across a reload, and only the newest load sets it", () => {
    assert.match(page, /if \(loading \|\| permissionsLoading\) \{/);
    assert.match(page, /const overtaken = loads\.begin\(\);/);
    assert.equal(page.match(/if \(overtaken\(\)\) return;/g)?.length, 2);
    // Every button that opens something waits for the reload.
    const openers = page.match(/<Button\b(?:(?!<\/Button>)[\s\S])*?open(?:Modal|View|Confirm)\([\s\S]*?<\/Button>/g) ?? [];
    assert.equal(openers.length, 7);
    for (const opener of openers) assert.match(opener, /disabled=\{refreshing\}/);
  });

  it("names every icon button", () => {
    const icons = page.match(/<Button\s[^<]*?size="icon"[^<]*?>\n/g) ?? [];
    assert.equal(icons.length, 3);
    for (const icon of icons) assert.match(icon, /aria-label=\{labels\.\w+\}/);
  });
});

describe("the PKI catalog", () => {
  it("has a text for every kind and every key the screens name", () => {
    const sources = [...components, PAGE].map(read).join("\n");
    for (const locale of ["en", "zh-CN"]) {
      const catalog = JSON.parse(read(`../../../messages/${locale}/pki.json`)) as Record<string, Record<string, string>>;
      assert.deepEqual(Object.keys(catalog.itemTypes).sort(), Object.values(ITEM_DIALOGS).sort(), locale);
      const used = new Set([...sources.matchAll(/\bt\("([\w.]+)"/g)].map((match) => match[1]));
      const kept = Object.entries(catalog).flatMap(([group, texts]) => Object.keys(texts).map((key) => `${group}.${key}`));
      const dynamic = /^(?:problem|itemTypes)\./;
      assert.deepEqual(kept.filter((key) => !used.has(key) && !dynamic.test(key)), [], locale);
      const reported = [...read("../../lib/api/pki-save-ops.ts").matchAll(/saveIssue\("(\w+)"/g)].map((match) => match[1]);
      // nameExists and daysRange read the shared texts in `common`.
      const own = new Set(reported.filter((key) => key !== "nameExists" && key !== "daysRange"));
      for (const key of ["descriptionQuote", "descriptionTooLong", "descriptionMultiline"]) own.add(key);
      assert.deepEqual(Object.keys(catalog.problem).sort(), [...own].sort(), locale);
    }
  });
});
