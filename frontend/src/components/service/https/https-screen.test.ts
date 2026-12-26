import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND = join(HERE, "..", "..", "..", "..");
const modal = readFileSync(join(HERE, "HTTPSModal.tsx"), "utf8");
const content = readFileSync(join(HERE, "HTTPSContent.tsx"), "utf8");
const saveOps = readFileSync(join(FRONTEND, "src/lib/api/https-save-ops.ts"), "utf8");

function messages(locale: string): { modal: Record<string, unknown> & { errors: Record<string, string> } } {
  return JSON.parse(readFileSync(join(FRONTEND, "messages", locale, "https.json"), "utf8"));
}

describe("HTTPS screens", () => {
  it("keeps no range check or number parse of its own", () => {
    for (const src of [modal, content]) {
      assert.doesNotMatch(src, /outOfRange|rangeValues|parseInt|Number\(|isNaN|type="number"/);
    }
    assert.doesNotMatch(saveOps, /HttpsRange\b|min\?: number|max\?: number|parseInt/);
    assert.match(saveOps, /import \{ firstRangeProblem, parseWhole, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(saveOps, /export type HttpsRanges = Record<HttpsNumberField, NumberRange>;/);
  });

  it("checks the form in the save-ops file and only translates the answer", () => {
    assert.match(
      modal,
      /const issue = httpsProblem\(form, drafts, ranges\);\n\s*if \(issue\) \{\n\s*setError\(t\(`modal\.errors\.\$\{issue\.problem\}`, issue\.params\)\);\n\s*return;/,
    );
    // The config sent is built from the same form and add-box text the check read.
    assert.match(modal, /saveConfig\(original, httpsFormConfig\(withDrafts\(form, drafts\)\), \{/);
    assert.match(modal, /<Button onClick=\{handleSubmit\} disabled=\{loading \|\| !ranges\}>/);
  });

  it("edits every number as text through the shared field", () => {
    assert.equal(modal.match(/\{numberField\("/g)?.length, 4);
    for (const field of ["port", "bodySize", "expiration", "secretLength"]) {
      assert.ok(modal.includes(`{numberField("${field}", `), field);
    }
    assert.match(modal, /<NumberField\n(?:(?!\/>)[\s\S])*range=\{ranges\?\.\[field\]\}/);
    assert.equal(modal.match(/<Input\n/g)?.length, 2);
  });

  it("edits every list with the shared chip editor and saves its add-box text", () => {
    assert.ok(modal.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'));
    assert.equal(modal.match(/<MultiValueInput\n/g)?.length, 3);
    for (const list of ["listenAddresses", "allowClientAddresses", "corsOrigins"]) {
      assert.ok(modal.includes(`values={form.${list}}`), list);
      assert.ok(modal.includes(`draft={drafts.${list}}`), list);
      assert.ok(modal.includes(`onDraftChange={(${list}) => setPending({ ${list} })}`), list);
      assert.ok(saveOps.includes(`${list}: withPendingValue(form.${list}, drafts.${list}),`), list);
    }
    assert.doesNotMatch(modal, /<Badge|Input, set[A-Z]\w*Input|addListenAddress|addAllowClientAddress|addCorsOrigin/);
    // 1.5 CORS goes with the graphql node: turning GraphQL off drops its add-box text too.
    assert.match(modal, /if \(!corsIndependent\) setPending\(\{ corsOrigins: "" \}\);/);
  });

  it("caps the dialog height and scrolls as one", () => {
    assert.match(modal, /<DialogContent className="max-w-2xl max-h-\[85vh\] overflow-y-auto">/);
    assert.doesNotMatch(modal, /ScrollArea|max-h-\[90vh\]|flex-1|flex-col/);
  });

  it("keeps the dialog open with the error of a failed or rejected save", () => {
    assert.match(modal, /<FormErrorLine message=\{error\} \/>\n\n\s*<Tabs /);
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
    assert.equal(modal.match(/useEffect\(/g)?.length, 1);
    assert.match(content, /setModalKey\(\(key\) => key \+ 1\);\n\s*setModalOpen\(true\);/);
    assert.match(content, /<HTTPSModal\n\s*key=\{modalKey\}/);
    assert.doesNotMatch(content, /setModalOpen\(true\)\}/);
  });

  it("picks PKI objects and the auth type from the shared select and shows a failed PKI read", () => {
    assert.equal(modal.match(/<NamedListSelect\n/g)?.length, 4);
    assert.doesNotMatch(modal, /<Select\b|SelectItem|\.catch\(/);
    assert.match(modal, /if \(active && !isRefused\(err\)\) setPkiError\(caughtMessage\(err, t\("modal\.loadPkiFailed"\)\)\);/);
    assert.match(modal, /<FormErrorLine message=\{pkiError\} \/>/);
  });

  it("hides the typed secret from autofill and names the icon buttons", () => {
    assert.match(modal, /type="password"\n\s*autoComplete="new-password"/);
    assert.equal(modal.match(/type="password"/g)?.length, 1);
    assert.match(modal, /aria-label=\{tc\("removeValue", \{ value: row\.id \}\)\}/);
    assert.match(modal, /aria-label=\{tc\("addValue", \{ label: t\("content\.apiKeys"\) \}\)\}/);
    assert.match(modal, /form\.keys\.map\(\(row, index\) => \(\n\s*<tr key=\{index\}/);
  });

  it("has every error key in both locales and none the screens stopped reading", () => {
    const keys = [
      "keyIdUnique", "keyIdComma", "keySecretMasked", "keyIncomplete",
      "portRange", "bodySizeRange", "expirationRange", "secretLengthRange", "configurationFailed",
    ];
    for (const locale of ["en", "zh-CN"]) {
      const catalog = messages(locale).modal;
      assert.deepEqual(Object.keys(catalog.errors), keys, locale);
      for (const range of keys.filter((key) => key.endsWith("Range"))) {
        assert.match(catalog.errors[range], /\{min\}.*\{max\}/, `${locale} ${range}`);
      }
      assert.equal(typeof catalog.loadPkiFailed, "string", locale);
      for (const gone of ["loadingPki", "secretKeyPlaceholder"]) assert.equal(gone in catalog, false, `${locale} ${gone}`);
    }
  });
});
