import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { listedNames } from "../../../lib/named-list-select-options";

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND = join(HERE, "..", "..", "..", "..");
const modal = readFileSync(join(HERE, "HTTPSModal.tsx"), "utf8");
const content = readFileSync(join(HERE, "HTTPSContent.tsx"), "utf8");
const saveOps = readFileSync(join(FRONTEND, "src/lib/api/https-save-ops.ts"), "utf8");
const pkiPickers = readFileSync(join(FRONTEND, "src/components/vpn/ipsec/PkiPickers.tsx"), "utf8");

type Catalog = { [key: string]: string | Catalog };

function messages(locale: string, namespace = "https"): Catalog {
  return JSON.parse(readFileSync(join(FRONTEND, "messages", locale, `${namespace}.json`), "utf8"));
}

/** Every leaf of a catalog as a dotted path, in file order. */
function leafKeys(catalog: Catalog, prefix = ""): string[] {
  return Object.entries(catalog).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : leafKeys(value, `${prefix}${key}.`),
  );
}

describe("HTTPS screens", () => {
  it("keeps no range check or number parse of its own", () => {
    for (const src of [modal, content]) {
      assert.doesNotMatch(src, /outOfRange|rangeValues|parseInt|Number\(|isNaN|type="number"/);
    }
    assert.doesNotMatch(saveOps, /HttpsRange\b|min\?: number|max\?: number|parseInt/);
    assert.match(saveOps, /import \{ firstRangeProblem, parseWhole, type NumberRange, type RangeProblem \} from "\.\.\/validators\/number-range";/);
    assert.match(saveOps, /export type HttpsRanges = Record<HttpsNumberField, NumberRange>;/);
  });

  it("checks the form in the save-ops file and only translates the answer", () => {
    assert.match(
      modal,
      /const issue = httpsProblem\(form, drafts, ranges\);\n\s*if \(issue\) \{\n\s*setError\(\n\s*"field" in issue\n\s*\? tc\("rangeError", \{ field: numberLabels\[issue\.field\], \.\.\.issue\.range \}\)\n\s*: isSecretMaskProblem\(issue\.problem\)\n\s*\? tc\(issue\.problem, \{ field: t\("modal\.secretKey"\) \}\)\n\s*: t\(`modal\.errors\.\$\{issue\.problem\}`, issue\.params\),\n\s*\);\n\s*return;/,
    );
    // The check hands back the shared range problem itself: no message key per field.
    assert.match(saveOps, /const bad = firstRangeProblem\(httpsNumbers\(form\), ranges\);\n\s*if \(bad\) return bad;/);
    assert.doesNotMatch(saveOps, /Range`/);
    // The config sent is built from the same form and add-box text the check read.
    assert.match(modal, /saveConfig\(original, httpsFormConfig\(withDrafts\(form, drafts\)\), \{\n\s*capsReady: capabilities !== null,/);
    assert.doesNotMatch(modal, /capsReady: true/);
    assert.match(modal, /<Button onClick=\{handleSubmit\} disabled=\{loading \|\| !ranges\}>/);
  });

  it("edits every number as text through the shared field", () => {
    assert.equal(modal.match(/\{numberField\("/g)?.length, 4);
    for (const field of ["port", "bodySize", "expiration", "secretLength"]) {
      assert.ok(modal.includes(`{numberField("${field}", `), field);
    }
    // One label table names the field and the value the save refuses; each label carries its unit.
    assert.match(
      modal,
      /const numberLabels: Record<HttpsNumberField, string> = \{\n\s*port: tc\("port"\),\n\s*bodySize: t\("modal\.bodySizeLimitMb"\),\n\s*expiration: t\("modal\.tokenExpiration"\),\n\s*secretLength: t\("modal\.secretLength"\),\n\s*\};/,
    );
    assert.match(modal, /<NumberField\n(?:(?!\/>)[\s\S])*label=\{numberLabels\[field\]\}/);
    assert.match(modal, /placeholder=\{preset === null \? undefined : tc\("defaultPlaceholder", \{ value: String\(preset\) \}\)\}/);
    for (const locale of ["en", "zh-CN"]) {
      const labels = messages(locale).modal as Catalog;
      assert.match(String(labels.bodySizeLimitMb), /MB/, locale);
      assert.match(String(labels.tokenExpiration), /seconds|秒/, locale);
      assert.match(String(labels.secretLength), /bytes|字节/, locale);
    }
    assert.match(modal, /<NumberField\n(?:(?!\/>)[\s\S])*range=\{ranges\?\.\[field\]\}/);
    assert.equal(modal.match(/<Input\n/g)?.length, 1);
  });

  it("edits every list with the shared chip editor and saves its add-box text", () => {
    assert.ok(modal.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'));
    assert.equal(modal.match(/<MultiValueInput\n/g)?.length, 3);
    for (const list of ["listenAddresses", "allowClientAddresses", "corsOrigins"]) {
      assert.ok(modal.includes(`values={form.${list}}`), list);
      assert.ok(modal.includes(`draft={drafts.${list}}`), list);
      assert.ok(modal.includes(`onDraftChange={(${list}) => setPending({ ${list} })}`), list);
      // An address list is merged by its canonical key, so a second spelling of a listed address is not added.
      const key = list === "corsOrigins" ? "" : ", canonicalPrefix";
      assert.ok(saveOps.includes(`${list}: withPendingValue(form.${list}, drafts.${list}${key}),`), list);
    }
    assert.doesNotMatch(modal, /<Badge|Input, set[A-Z]\w*Input|addListenAddress|addAllowClientAddress|addCorsOrigin/);
    // 1.5 CORS goes with the graphql node: turning GraphQL off drops its add-box text too.
    assert.match(modal, /if \(!corsIndependent\) setPending\(\{ corsOrigins: "" \}\);/);
    // Every add box shows a translated example.
    assert.equal(modal.match(/placeholder=\{t\("modal\.\w+Placeholder"\)\}/g)?.length, 3);
    assert.doesNotMatch(modal, /CORS_ORIGIN_EXAMPLE|placeholder="/);
  });

  it("caps the dialog height and scrolls as one", () => {
    assert.match(modal, /<DialogContent className="max-w-2xl max-h-\[85vh\] overflow-y-auto">/);
    assert.doesNotMatch(modal, /ScrollArea|max-h-\[90vh\]|flex-1|flex-col/);
  });

  it("keeps the dialog open with the error of a failed or rejected save", () => {
    // Above the buttons, so a save refused on a scrolled tab shows its reason in view.
    assert.match(modal, /<\/Tabs>\n\n\s*<FormErrorLine message=\{error\} \/>\n\n\s*<DialogFooter>/);
    assert.match(modal, /<FormErrorLine message=\{pkiError\} \/>\n\n\s*<Tabs /);
    assert.equal(modal.match(/<FormErrorLine /g)?.length, 2);
    assert.match(modal, /catch \(err: unknown\) \{\n\s*setError\(caughtMessage\(err, t\("modal\.errors\.configurationFailed"\)\)\);/);
    assert.doesNotMatch(modal, /ApiError|instanceof Error|AlertCircle|result\.success/);
    assert.match(
      readFileSync(join(FRONTEND, "src/lib/api/https.ts"), "utf8"),
      /return throwIfFailed\(await this\.batchConfigure\(operations\)\);/,
    );
  });

  it("cannot be closed while it saves", () => {
    assert.match(modal, /const handleOpenChange = \(next: boolean\) => \{\n\s*if \(!next && loading\) return;/);
    assert.match(modal, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
    assert.match(modal, /<Button variant="outline" onClick=\{onClose\} disabled=\{loading\}>/);
  });

  it("is seeded on mount and remounted by the page on every open", () => {
    assert.match(modal, /useState<HttpsForm>\(\(\) => httpsForm\(original\)\)/);
    assert.doesNotMatch(modal, /useEffect/);
    assert.match(content, /setModalKey\(\(key\) => key \+ 1\);\n\s*setModalOpen\(true\);/);
    assert.match(content, /<HTTPSModal\n\s*key=\{modalKey\}/);
    assert.doesNotMatch(content, /setModalOpen\(true\)\}/);
  });

  it("picks PKI objects and the auth type from the shared select and shows a failed PKI read", () => {
    assert.equal(modal.match(/<NamedListSelect\n/g)?.length, 4);
    assert.doesNotMatch(modal, /<Select\b|SelectItem|\.catch\(/);
    // The PKI read is the shared hook, not a copy of it.
    assert.ok(modal.includes('import { usePkiPickLists } from "@/components/vpn/ipsec/PkiPickers";'));
    assert.match(modal, /const \{ pki, pkiError \} = usePkiPickLists\(open\);/);
    assert.doesNotMatch(modal, /pkiService|isRefused|setPki|NO_PKI/);
    assert.match(modal, /<FormErrorLine message=\{pkiError\} \/>/);
    for (const [id, list] of [["cert", "certificates"], ["ca-cert", "cas"], ["dh-params", "dh"]]) {
      assert.ok(modal.includes(`id="${id}"`), id);
      assert.ok(modal.includes(`names={pki.${list}}`), list);
    }
  });

  it("offers only certificates with a private key, and the DH parameters", () => {
    // service_https.py reads the certificate's private key unconditionally: a keyless one cannot commit.
    assert.ok(pkiPickers.includes(
      "certificates: config.certificates.filter((item) => !!item.private_key).map((item) => item.name),",
    ));
    assert.ok(pkiPickers.includes("dh: config.dh.map((item) => item.name),"));
    assert.match(pkiPickers, /const NO_PKI: PkiPickLists = \{[^}]*\bdh: \[\] \};/);
    // A stored certificate the list lacks stays selectable.
    assert.deepEqual(listedNames(["with-key"], "keyless"), ["keyless", "with-key"]);
    assert.match(
      readFileSync(join(FRONTEND, "src/components/ui/named-list-select.tsx"), "utf8"),
      /\{listedNames\(names, value\)\.map\(/,
    );
  });

  it("hides the typed secret from autofill and names the icon buttons", () => {
    assert.equal(modal.match(/<SecretInput\n/g)?.length, 1);
    // An autofilled user name in the Key ID box would block every save as an incomplete key.
    assert.match(modal, /placeholder=\{t\("modal\.keyId"\)\}\n\s*autoComplete="off"/);
    assert.match(modal, /aria-label=\{tc\("removeValue", \{ value: row\.id \}\)\}/);
    assert.match(modal, /aria-label=\{tc\("addValue", \{ label: t\("content\.apiKeys"\) \}\)\}/);
    // Rows are not edited in place and the save check keeps ids unique.
    assert.match(modal, /form\.keys\.map\(\(row, index\) => \(\n\s*<tr key=\{row\.id\}/);
    assert.doesNotMatch(modal, /key=\{index\}/);
  });

  it("has every error key in both locales and none the screens stopped reading", () => {
    const keys = [
      "keyIdUnique", "keyIdComma", "keyIncomplete",
      "listenAddressInvalid", "allowClientInvalid", "configurationFailed",
    ];
    const en = leafKeys(messages("en"));
    assert.deepEqual(leafKeys(messages("zh-CN")), en);
    assert.deepEqual(en.filter((key) => key.startsWith("modal.errors.")), keys.map((key) => `modal.errors.${key}`));

    // A key or address problem is read through `modal.errors.${issue.problem}`; every other key is read by name.
    const problems = ["HttpsKeyProblem", "HttpsAddressProblem"].flatMap(
      (type) => new RegExp(`export type ${type} = ([^;]+);`).exec(saveOps)?.[1].match(/\w+/g) ?? [],
    ).filter((name) => name !== "SecretMaskProblem");
    assert.deepEqual([...problems].sort(), keys.filter((key) => key !== "configurationFailed").sort());
    const read = new Set([...(modal + content).matchAll(/\bt\("([\w.]+)"/g)].map((match) => match[1]));
    for (const problem of problems) read.add(`modal.errors.${problem}`);
    assert.deepEqual([...read].sort(), [...en].sort());

    // Shared strings come from common.json, not a copy here.
    for (const locale of ["en", "zh-CN"]) {
      const common = messages(locale, "common");
      for (const shared of ["port", "rangeError", "defaultPlaceholder"]) {
        assert.equal(typeof common[shared], "string", `${locale} ${shared}`);
      }
      assert.match(String(common.rangeError), /\{field\}.*\{min\}.*\{max\}/, locale);
    }
    for (const gone of [
      "content.port", "modal.loadPkiFailed", "modal.loadingPki", "modal.secretKeyPlaceholder",
      "modal.errors.portRange", "modal.errors.bodySizeRange", "modal.errors.expirationRange", "modal.errors.secretLengthRange",
    ]) {
      assert.equal(en.includes(gone), false, gone);
    }
    assert.ok(en.includes("modal.corsOriginPlaceholder"));
  });
});
