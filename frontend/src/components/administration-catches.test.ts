import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// The administration panels (users, authentication, API tokens, organizations) show a failure with
// the backend's own text or their translated fallback, through the shared error line, and keep
// their dialogs to one lifecycle. These checks read the sources.

const DIRS = [
  "src/components/authentication",
  "src/components/organizations",
  "src/components/tokens",
  "src/components/user-management",
];
const CLIENTS = ["oauth", "organizations", "tokens", "user-management"].map((name) => `src/lib/api/${name}.ts`);
const HOOK = "src/hooks/usePermissions.ts";
const PERMISSIONS_STORE = "src/store/permissions-store.ts";
const ADMIN_PAGE = "src/app/administration/page.tsx";
const SITES_PAGE = "src/app/sites/page.tsx";

const inDirs = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
    .map((name) => `${dir}/${name}`),
);
const screens = inDirs.filter((path) => path.endsWith(".tsx"));
const sources = [...inDirs, ...CLIENTS, HOOK, PERMISSIONS_STORE, ADMIN_PAGE];

const read = (path: string) => readFileSync(path, "utf8");

const lines = (pattern: RegExp, files = sources) => {
  const found: string[] = [];
  for (const path of files) {
    const source = read(path);
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

/** Every JSX opening tag of the file with one of the names, as its attribute names. */
function tags(path: string, names: string[]): { name: string; attributes: string[]; line: number }[] {
  const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: { name: string; attributes: string[]; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(file);
      if (names.includes(name)) {
        found.push({
          name,
          attributes: node.attributes.properties.map((property) =>
            ts.isJsxAttribute(property) ? property.name.getText(file) : "...",
          ),
          line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The dialogs of the four directories, the component that mounts each, and how it keys it. */
const MODALS: { file: string; parent: string; opener: RegExp; mount: RegExp }[] = [
  {
    file: "src/components/tokens/CreateTokenDialog.tsx",
    parent: "src/components/tokens/ApiTokensPanel.tsx",
    opener: /setCreateKey\(\(key\) => key \+ 1\);\n\s*setCreateOpen\(true\);/,
    mount: /<CreateTokenDialog\n\s*key=\{`token-\$\{createKey\}`\}/,
  },
  {
    file: "src/components/organizations/OrgModal.tsx",
    parent: "src/components/organizations/OrgManagement.tsx",
    opener: /setEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing \}\)\);\n\s*setEditorOpen\(true\);/,
    mount: /<OrgModal\n\s*key=\{`org-\$\{editor\.key\}`\}/,
  },
  {
    file: "src/components/user-management/UserModal.tsx",
    parent: "src/components/user-management/UsersTab.tsx",
    opener: /setEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing \}\)\);\n\s*setEditorOpen\(true\);/,
    mount: /<UserModal\n\s*key=\{`user-\$\{editor\.key\}`\}/,
  },
  {
    file: "src/components/user-management/UserGrantDialog.tsx",
    parent: "src/components/user-management/ManageUserAccessView.tsx",
    opener: /setGrantEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing, bulk \}\)\);\n\s*setGrantEditorOpen\(true\);/,
    mount: /<UserGrantDialog\n\s*key=\{`grant-\$\{grantEditor\.key\}`\}/,
  },
  {
    file: "src/components/user-management/ViewInstanceAccessModal.tsx",
    parent: "src/components/user-management/InstancesTab.tsx",
    opener: /setViewer\(\(previous\) => \(\{ key: previous\.key \+ 1, instanceId \}\)\);\n\s*setViewerOpen\(true\);/,
    mount: /<ViewInstanceAccessModal\n\s*key=\{`access-\$\{viewer\.key\}`\}/,
  },
  {
    file: "src/components/authentication/AddProviderModal.tsx",
    parent: "src/components/authentication/AuthenticationSettings.tsx",
    opener: /setAddKey\(\(key\) => key \+ 1\);\n\s*setAddOpen\(true\);/,
    mount: /<AddProviderModal\n\s*key=\{`add-\$\{addKey\}`\}/,
  },
  {
    file: "src/components/authentication/ConfigureProviderModal.tsx",
    parent: "src/components/authentication/AuthenticationSettings.tsx",
    opener: /setEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, config \}\)\);\n\s*setEditorOpen\(true\);/,
    mount: /<ConfigureProviderModal\n\s*key=\{`edit-\$\{editor\.key\}`\}/,
  },
  {
    file: "src/components/authentication/GrantEditorDialog.tsx",
    parent: "src/components/authentication/RoleMappingManager.tsx",
    opener: /setGrantEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, group: selectedGroup, existing, bulk \}\)\);\n\s*setGrantEditorOpen\(true\);/,
    mount: /<GrantEditorDialog\n\s*key=\{`grant-\$\{grantEditor\.key\}`\}/,
  },
];

/** The dialogs that save, with the flag that says a save runs. The access sheet only reads. */
const SAVING: Record<string, string> = {
  "src/components/tokens/CreateTokenDialog.tsx": "submitting",
  "src/components/organizations/OrgModal.tsx": "saving",
  "src/components/user-management/UserModal.tsx": "busy",
  "src/components/authentication/AddProviderModal.tsx": "busy",
  "src/components/authentication/ConfigureProviderModal.tsx": "busy",
  // The one grant editor behind UserGrantDialog and GrantEditorDialog.
  "src/components/authentication/GrantEditor.tsx": "saving",
};

/** The files that hold a form's fields, with their saving flag: the dialogs with fields of their own, and the provider form. */
const FORMS: Record<string, string> = {
  "src/components/tokens/CreateTokenDialog.tsx": "submitting",
  "src/components/organizations/OrgModal.tsx": "saving",
  "src/components/user-management/UserModal.tsx": "saving",
  "src/components/authentication/GrantEditor.tsx": "saving",
  "src/components/authentication/ProviderConfigForm.tsx": "saving",
};

describe("the administration panels' catches", () => {
  it("finds the screens, the clients, the hook and the appliance page", () => {
    for (const name of [
      "authentication/AddProviderModal.tsx",
      "authentication/AuthenticationSettings.tsx",
      "authentication/CallbackUrlBox.tsx",
      "authentication/ConfigureProviderModal.tsx",
      "authentication/FeaturePermissionTree.tsx",
      "authentication/GrantEditor.tsx",
      "authentication/GrantEditorDialog.tsx",
      "authentication/ProviderConfigForm.tsx",
      "authentication/ProviderIcon.tsx",
      "authentication/RoleMappingManager.tsx",
      "authentication/TargetSelector.tsx",
      "authentication/authentication-form.ts",
      "organizations/OrgManagement.tsx",
      "organizations/OrgModal.tsx",
      "organizations/OrgSwitcher.tsx",
      "organizations/org-form.ts",
      "tokens/ApiTokensPanel.tsx",
      "tokens/CreateTokenDialog.tsx",
      "tokens/token-form.ts",
      "user-management/InstancesTab.tsx",
      "user-management/ManageUserAccessView.tsx",
      "user-management/UserGrantDialog.tsx",
      "user-management/UserManagement.tsx",
      "user-management/UserModal.tsx",
      "user-management/UsersTab.tsx",
      "user-management/ViewInstanceAccessModal.tsx",
      "user-management/user-form.ts",
    ]) {
      assert.ok(sources.includes(`src/components/${name}`), name);
    }
    for (const path of [...CLIENTS, HOOK, PERMISSIONS_STORE, ADMIN_PAGE]) assert.ok(sources.includes(path), path);
    for (const modal of MODALS) assert.ok(screens.includes(modal.file) && screens.includes(modal.parent), modal.file);
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|as (?:ApiError|Error)\)\.message|\bApiError\b/g), []);
  });

  it("read every failure through answeredMessage or answeredRun", () => {
    for (const path of sources) {
      const source = read(path);
      for (const match of source.matchAll(/\bcatch \((\w+)(?:: unknown)?\) \{([\s\S]*?)\n\s*\}/g)) {
        assert.match(match[2], new RegExp(`answeredMessage\\(${match[1]}, `), `${path}: ${match[0]}`);
      }
      for (const match of source.matchAll(/\.catch\(\((\w+)(?:: unknown)?\) => \{([\s\S]*?)\n\s*\}\)/g)) {
        assert.match(match[2], new RegExp(`answeredMessage\\(${match[1]}, `), `${path}: ${match[0]}`);
      }
      // No catch drops the failure, as a `catch {` or a `.catch(() => ...)` does. The one exception
      // is the access view's read of the user record, which only feeds a line of decoration.
      assert.doesNotMatch(source, /\bcatch \{/, path);
      const dropped = source.match(/\.catch\(\(\) =>/g)?.length ?? 0;
      assert.equal(dropped, path === "src/components/user-management/ManageUserAccessView.tsx" ? 1 : 0, path);
    }
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /\.getUser\(user\.id\)\n\s*\.then\(\(record\) => \{\n\s*if \(!stale\) setDetail\(record\);\n\s*\}\)\n\s*\.catch\(\(\) => \{\n\s*if \(!stale\) setDetail\(null\);/);
    // The grants are read on their own, so the record's failure cannot replace them.
    assert.doesNotMatch(access, /Promise\.all\(/);
    assert.match(access, /\{detail && \(\n\s*<p className="text-xs text-muted-foreground">\n\s*\{t\("access\.createdUpdated", /);
  });

  it("do not log a failure instead of showing it, and ask through no browser dialog", () => {
    assert.deepEqual(lines(/\bconsole\.\w+\(/g), []);
    assert.deepEqual(lines(/\bwindow\.(?:confirm|alert|prompt)\b|(?<![\w.])(?:confirm|alert|prompt)\(/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red menu items and buttons carry `text-destructive` on the control; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b|\bAlertCircle\b|\bAlertTriangle\b/g), []);
  });

  it("carry no lint exceptions", () => {
    assert.deepEqual(lines(/eslint-disable/g), []);
  });

  it("format dates with the app's locale and join no list with a comma", () => {
    assert.deepEqual(lines(/\.toLocale(?:Date|Time)?String\(/g), []);
    assert.deepEqual(lines(/\.join\(", ?"\)/g), []);
    for (const path of ["src/components/tokens/ApiTokensPanel.tsx", "src/components/user-management/ManageUserAccessView.tsx"]) {
      assert.match(read(path), /const locale = useLocale\(\);/, path);
      // The backend's timestamps are UTC without a zone, and the day is the viewer's: `shownDay`
      // reads them as UTC and formats in the browser's zone. next-intl's formatter would use the
      // frontend server's zone.
      assert.match(read(path), /shownDay\(value, locale\)/, path);
      assert.doesNotMatch(read(path), /useFormatter|format\.dateTime/, path);
    }
    assert.deepEqual(lines(/\buseFormatter\b/g), []);
    assert.deepEqual(lines(/\bnew Date\(|\bDate\.parse\(/g, inDirs), []);
    assert.match(read("src/components/tokens/token-form.ts"), /utcTime\(token\.expires_at\) < now/);
  });

  it("leave validation to the validators, not to the browser", () => {
    // A native check shows the browser's own text, in the browser's language.
    assert.deepEqual(lines(/\brequired(?:=|\s|\/|>)|\bminLength=|\bpattern=/g, screens), []);
    for (const path of screens) {
      for (const match of read(path).matchAll(/<form\b[^>]*>/g)) {
        assert.match(match[0], /^<form onSubmit=\{handleSubmit\} noValidate className="min-w-0 /, path);
      }
    }
  });

  it("build no brackets around a translated text in the markup", () => {
    assert.deepEqual(lines(/\(\{t[a-z]?(?:\.rich)?\(|\(\{[\w.]+\}\)/g, screens), []);
    for (const path of ["src/components/user-management/UserModal.tsx", "src/components/organizations/OrgModal.tsx"]) {
      assert.match(read(path), /<OptionalText label=\{tc\("\w+"\)\} \/>/, path);
    }
    assert.match(read("src/components/ui/optional-text.tsx"), /return tc\.rich\("optionalField", \{ label, muted \}\);/);
    for (const locale of ["en", "zh-CN"]) {
      const text: string = JSON.parse(read(`messages/${locale}/common.json`)).optionalField;
      assert.match(text, /^\{label\} ?<muted>[(（][^()（）]+[)）]<\/muted>$/, locale);
    }
  });

  it("have no number input", () => {
    assert.deepEqual(lines(/type="number"/g), []);
  });

  it("put no block element inside a button, and only text in a select item", () => {
    const found: string[] = [];
    for (const path of [...screens, ADMIN_PAGE]) {
      const source = read(path);
      for (const match of source.matchAll(/<(button|Button|CollapsibleTrigger|TabsTrigger|SelectTrigger|DropdownMenuTrigger|SheetTitle|DialogTitle)\b[\s\S]*?<\/\1>/g)) {
        if (/<(?:div|p|h[1-6])\b/.test(match[0])) found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
      for (const match of source.matchAll(/<SelectItem\b[^>]*>([\s\S]*?)<\/SelectItem>/g)) {
        if (/<\w/.test(match[1])) found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(found, []);
  });

  it("name every icon-only button and every row's own controls", () => {
    for (const path of screens) {
      for (const tag of tags(path, ["Button", "button"])) {
        // A button of size "icon", or one that says it is an icon button by its padding, has a name.
        const source = read(path).split("\n").slice(tag.line - 1, tag.line + 12).join("\n");
        const opening = source.slice(0, source.indexOf(">\n") + 1);
        if (/size="icon"|className="px-2[ "]|h-8 w-8 p-0|h-7 w-7/.test(opening)) {
          assert.ok(tag.attributes.includes("aria-label"), `${path}:${tag.line}`);
        }
      }
      assert.doesNotMatch(read(path), /\btitle=\{t/, path);
      assert.doesNotMatch(read(path), /opacity-0 group-hover:opacity-100/, path);
    }
  });
});

describe("the administration panels' dialogs", () => {
  it("mount each dialog anew per open, since its draft is seeded when it mounts", () => {
    for (const modal of MODALS) {
      const parent = read(modal.parent);
      assert.match(parent, modal.opener, modal.file);
      assert.match(parent, modal.mount, modal.file);
      // Nothing copies a prop into state once the dialog is open.
      const source = read(modal.file);
      assert.doesNotMatch(source, /\bformKey\b|\bshownOpen\b/, modal.file);
      for (const effect of source.matchAll(/useEffect\(\(\) => \{\n\s*(.*)\n/g)) {
        // The only effects are reads, and they do nothing while the dialog is closed.
        assert.match(effect[1], /^if \(!(?:open|scopeWanted)\) return;$/, `${modal.file}: ${effect[1]}`);
      }
    }
    assert.match(read("src/components/tokens/CreateTokenDialog.tsx"), /const scopeWanted = open && limited && /);
    // The provider form is mounted once the provider it edits is known, and per picked provider.
    assert.match(read("src/components/authentication/AddProviderModal.tsx"), /<ProviderConfigForm\n\s*key=\{selected\.providerId\}/);
    assert.match(read("src/components/authentication/ConfigureProviderModal.tsx"), /\{load\?\.stored \? \(\n\s*<ProviderConfigForm\n/);
    assert.doesNotMatch(read("src/components/authentication/ProviderConfigForm.tsx"), /\buseEffect\b/);
  });

  it("keep a dialog open while its save runs", () => {
    for (const [path, flag] of Object.entries(SAVING)) {
      const source = read(path);
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(
        source,
        new RegExp(`const handleOpenChange = \\(next: boolean\\) => \\{\\n\\s*if \\(!next && ${flag}\\) return;\\n\\s*onOpenChange\\(next\\);`),
        path,
      );
      assert.match(source, /handleOpenChange\(false\)/, path);
      assert.match(source, /<DialogDescription\b/, path);
      // The dialog shows a save failure itself.
      assert.match(read(path === "src/components/authentication/AddProviderModal.tsx" || path === "src/components/authentication/ConfigureProviderModal.tsx" ? "src/components/authentication/ProviderConfigForm.tsx" : path), /<FormErrorLine message=\{error\} \/>/, path);
      // A growing dialog scrolls as a whole.
      assert.doesNotMatch(source, /\bScrollArea\b/, path);
    }
    // A form inside a dialog reports its save from the handler that starts it and from its `finally`.
    for (const path of ["src/components/authentication/ProviderConfigForm.tsx", "src/components/user-management/UserModal.tsx"]) {
      assert.match(read(path), /setSaving\(true\);\n\s*onBusyChange\(true\);/, path);
      assert.match(read(path), /\} finally \{\n\s*setSaving\(false\);\n\s*onBusyChange\(false\);\n\s*\}/, path);
    }
    for (const path of [
      "src/components/authentication/AddProviderModal.tsx",
      "src/components/authentication/ConfigureProviderModal.tsx",
      "src/components/user-management/UserModal.tsx",
    ]) {
      assert.match(read(path), /onBusyChange=\{setBusy\}/, path);
    }
    // The sheet that only reads has a description too, and scrolls in a plain block.
    const sheet = read("src/components/user-management/ViewInstanceAccessModal.tsx");
    assert.match(sheet, /<SheetDescription\b/);
    assert.match(sheet, /<div className="flex-1 min-h-0 overflow-y-auto">/);
    assert.doesNotMatch(sheet, /\bScrollArea\b/);
    // A role stored under OPERATOR's old name gets the operator's badge, as it gets its label.
    assert.match(sheet, /const roleStyle = ROLE_STYLES\[editorRole\(user\.role\)\] \|\| ROLE_STYLES\.VIEWER;/);
    assert.equal(sheet.match(/ROLE_STYLES\[/g)?.length, 1);
  });

  it("lock every field while a save runs", () => {
    for (const [path, flag] of Object.entries(FORMS)) {
      const source = read(path);
      assert.match(source, new RegExp(`<fieldset disabled=\\{${flag}\\} className="min-w-0[ "]`), path);
      assert.match(source, new RegExp(`\\} finally \\{\\n\\s*set\\w+\\(false\\);`), path);
      // A fieldset does not reach a Radix control or a picker built from them.
      for (const tag of tags(path, ["Select", "Checkbox", "RadioGroup", "TargetSelector", "FeaturePermissionTree"])) {
        assert.ok(tag.attributes.includes("disabled"), `${path}:${tag.line} <${tag.name}>`);
      }
      // Native inputs inside the fieldset carry no copy of the lock.
      for (const tag of tags(path, ["Input", "Textarea", "input"])) {
        assert.equal(tag.attributes.includes("disabled"), false, `${path}:${tag.line} <${tag.name}>`);
      }
    }
    // The pickers pass the lock on to their own Radix controls.
    for (const path of ["src/components/authentication/TargetSelector.tsx", "src/components/authentication/FeaturePermissionTree.tsx"]) {
      const boxes = tags(path, ["Checkbox"]);
      assert.ok(boxes.length > 0, path);
      for (const tag of boxes) assert.ok(tag.attributes.includes("disabled"), `${path}:${tag.line}`);
    }
  });

  it("type a secret into a field the browser does not fill, and never load the stored one", () => {
    const form = read("src/components/authentication/ProviderConfigForm.tsx");
    assert.match(form, /id="provider-client-secret"\n\s*type=\{showSecret \? "text" : "password"\}[\s\S]*?autoComplete="new-password"/);
    const user = read("src/components/user-management/UserModal.tsx");
    assert.equal(user.match(/type="password"\n\s*autoComplete="new-password"/g)?.length, 2);
    // Only the typed draft's secret is read; the stored provider's never is.
    for (const path of screens) assert.doesNotMatch(read(path), /(?<!\bdraft|"form)\.clientSecret\b/, path);
    // A typed secret lives in a form rendered inside the dialog's content, which unmounts when the
    // dialog closes: the dialog component itself, mounted until the next open, holds none.
    const userDialog = user.slice(user.indexOf("export function UserModal("), user.indexOf("\nfunction UserForm("));
    assert.ok(userDialog.length > 0);
    assert.doesNotMatch(userDialog, /\bdraft\b|UserDraft|password/i);
    assert.match(userDialog, /<DialogContent>[\s\S]*?<UserForm\n[\s\S]*?<\/DialogContent>/);
    assert.match(user, /\nfunction UserForm\([^\n]*\n(?:.*\n){1,8}?\s*const \[draft, setDraft\] = useState<UserDraft>\(/);
    for (const path of ["src/components/authentication/AddProviderModal.tsx", "src/components/authentication/ConfigureProviderModal.tsx"]) {
      const dialog = read(path);
      assert.doesNotMatch(dialog, /\bdraft\b|ProviderDraft|clientSecret/, path);
      assert.match(dialog, /<DialogContent\b[\s\S]*?<ProviderConfigForm\n[\s\S]*?<\/DialogContent>/, path);
    }
    assert.match(form, /const \[draft, setDraft\] = useState<ProviderDraft>\(/);
    // The token shown once is forgotten when its dialog has closed.
    const token = read("src/components/tokens/CreateTokenDialog.tsx");
    assert.match(token, /onCloseAutoFocus=\{forgetToken\}/);
    assert.match(token, /const forgetToken = \(\) => \{\n\s*setCreatedToken\(null\);/);
  });
});

describe("the grant editor", () => {
  const EDITOR = "src/components/authentication/GrantEditor.tsx";
  const WRAPPERS = ["src/components/authentication/GrantEditorDialog.tsx", "src/components/user-management/UserGrantDialog.tsx"];

  it("is one component, which the role mapping and the user access dialogs both render", () => {
    for (const path of WRAPPERS) {
      const source = read(path);
      assert.equal(source.match(/<GrantEditor\n/g)?.length, 1, path);
      // Only the save and the description differ; the fields are the editor's.
      assert.doesNotMatch(source, /<Dialog\b|<fieldset\b|<TargetSelector\b|<FeaturePermissionTree\b|<Select\b|\buseState\b/, path);
      assert.match(source, /\n      save=\{save\}\n\s*onSaved=\{onSaved\}/, path);
      assert.doesNotMatch(source, /export type \{/, path);
    }
    const editor = read(EDITOR);
    for (const tag of ["TargetSelector", "FeaturePermissionTree"]) assert.equal(tags(EDITOR, [tag]).length, 1, tag);
    assert.match(editor, /excludedIds=\{takenTargetIds\(granted, targetType\)\}/);
    assert.match(editor, /lockedToId=\{isEditing \? selectedIds\[0\] : null\}/);
  });

  it("reloads the list for whatever a failed save already changed", () => {
    const editor = read(EDITOR);
    assert.match(editor, /\} catch \(err\) \{\n\s*setError\(answeredMessage\(err, t\("grant\.saveFailed"\)\)\);[\s\S]*?if \(changed\) onSaved\(\);\n\s*return;\n\s*\} finally \{\n\s*setSaving\(false\);\n\s*\}\n\s*onSaved\(\);\n\s*onOpenChange\(false\);/);
    assert.match(editor, /if \(saved\.length > 0\) setSelectedIds\(\(ids\) => ids\.filter\(\(id\) => !saved\.includes\(id\)\)\);/);
    // Every call that changes a grant reports it, also inside a bulk edit.
    const mapping = read(WRAPPERS[0]);
    assert.equal(mapping.match(/await oauthConfigService\.updateMapping\([\s\S]*?\}\);\n\s*progress\.changed\(\);/g)?.length, 2);
    assert.match(mapping, /await oauthConfigService\.createMapping\([\s\S]*?\}\);\n\s*progress\.targetSaved\(id\);/);
    const access = read(WRAPPERS[1]);
    assert.match(access, /await userManagementService\.removeAssignment\(grant\.id\);\n\s*done\.current\.removedIds\.push\(grant\.id\);\n\s*progress\.changed\(\);/);
    assert.match(access, /await userManagementService\.assignUser\(\{[^}]*\}\);\n\s*done\.current\.recreatedIds\.push\(grant\.id\);\n\s*progress\.changed\(\);\n\s*progress\.choiceApplied\(\);/);
    assert.match(access, /await userManagementService\.assignUser\(\{[^}]*\}\);\n\s*progress\.changed\(\);\n\s*\}\n\s*\};/);
  });

  it("locks the choice for the retry of a user's bulk edit that failed partway", () => {
    // The backend skips a create for a target that has a grant, so a grant created again cannot
    // take another role or feature set: the retry completes the same change for the rest.
    const access = read(WRAPPERS[1]);
    assert.match(access, /for \(const \{ grant, remove \} of grantsLeftToSave\(grants, done\.current\)\) \{\n\s*if \(remove\) \{/);
    assert.equal(access.match(/userManagementService\.removeAssignment\(/g)?.length, 1);
    const editor = read(EDITOR);
    assert.match(editor, /if \(applied\) setChoiceLocked\(true\);\n\s*if \(changed\) onSaved\(\);/);
    assert.equal(editor.match(/disabled=\{saving \|\| choiceLocked\}/g)?.length, 2);
    // The lock reaches every control of the feature picker that changes the choice: no fieldset
    // covers the locked state, so the presets take it from the prop as the checkboxes do.
    const tree = read("src/components/authentication/FeaturePermissionTree.tsx");
    for (const preset of ["view", "edit", "clear"]) {
      assert.match(tree, new RegExp(`onClick=\\{\\(\\) => applyAll\\("${preset}"\\)\\} disabled=\\{disabled\\}>`), preset);
    }
    assert.equal(tree.match(/onClick=\{\(\) => applyAll\(/g)?.length, 3);
    assert.equal(tree.match(/<Checkbox\b/g)?.length, tree.match(/^\s*disabled=\{disabled\}$/gm)?.length);
    assert.match(editor, /\{choiceLocked && <p className="text-sm text-muted-foreground">\{t\("grant\.partApplied"\)\}<\/p>\}/);
    assert.equal(editor.match(/setChoiceLocked\(/g)?.length, 1);
    // A role mapping update stores what it is sent, so its retry sends every grant again and locks nothing.
    const mapping = read(WRAPPERS[0]);
    assert.doesNotMatch(mapping, /choiceApplied/);
    assert.match(mapping, /for \(const grant of bulk\) \{\n\s*await oauthConfigService\.updateMapping\(providerId, grant\.id, \{/);
    for (const locale of ["en", "zh-CN"]) {
      assert.ok(JSON.parse(read(`messages/${locale}/authentication.json`)).grant.partApplied, locale);
    }
  });

  it("saves a provider with what the catalogue has for a blank field, and only what an edit changed", () => {
    const form = read("src/components/authentication/ProviderConfigForm.tsx");
    assert.match(form, /const problem = providerDraftProblem\(provider, draft, editing\);\n\s*if \(problem\) \{\n\s*setError\(t\(problem\)\);\n\s*return;/);
    assert.match(form, /updateProvider\(provider\.providerId, providerUpdateInput\(provider, existing, draft\)\);/);
    assert.match(form, /saveProvider\(providerCreateInput\(provider, draft\)\);/);
    // Every endpoint field shows the catalogue's URL as its placeholder: that is what a blank saves.
    for (const field of ["discoveryUrl", "authorizationUrl", "tokenUrl", "userInfoUrl"]) {
      assert.match(form, new RegExp(`patch\\(\\{ ${field}: event\\.target\\.value \\}\\)\\}\\n\\s*placeholder=\\{provider\\.${field}\\}`), field);
    }
    assert.match(form, /patch\(\{ scopes: event\.target\.value \}\)\}\n\s*placeholder=\{provider\.defaultScopes\}/);
    for (const locale of ["en", "zh-CN"]) {
      const keys = JSON.parse(read(`messages/${locale}/authentication.json`)).form;
      for (const key of ["discoveryRequired", "authorizationUrlRequired", "tokenUrlRequired"]) assert.ok(keys[key], `${locale} ${key}`);
    }
  });

  it("always sends the feature list, so a grant changed to ADMIN loses its old features", () => {
    const mapping = read(WRAPPERS[0]);
    assert.equal(mapping.match(/featurePermissions: choice\.features,/g)?.length, 3);
    assert.doesNotMatch(mapping, /featurePermissions: null|\? null/);
    assert.match(read(EDITOR), /features: grantFeatures\(role, perms\) \}/);
  });
});

describe("the administration panels' names for assistive technology", () => {
  it("name every feature checkbox with its feature", () => {
    const path = "src/components/authentication/FeaturePermissionTree.tsx";
    const boxes = tags(path, ["Checkbox"]);
    assert.equal(boxes.length, 3);
    for (const box of boxes) assert.ok(box.attributes.includes("aria-label"), `${path}:${box.line}`);
    for (const key of ["viewNamed", "editNamed", "allowNamed"]) {
      assert.match(read(path), new RegExp(`aria-label=\\{t\\("tree\\.${key}", \\{ feature \\}\\)\\}`), key);
      for (const locale of ["en", "zh-CN"]) {
        assert.match(JSON.parse(read(`messages/${locale}/authentication.json`)).tree[key], /\{feature\}/, `${locale} ${key}`);
      }
    }
  });

  it("put a name a plain element would drop into hidden text, and hide no visible name", () => {
    for (const path of screens) {
      // A badge is a plain span: an `aria-label` on it is ignored.
      for (const tag of tags(path, ["Badge", "span", "p", "div"])) {
        assert.equal(tag.attributes.includes("aria-label") && !tag.attributes.includes("role"), false, `${path}:${tag.line} <${tag.name}>`);
      }
    }
    const orgs = read("src/components/organizations/OrgManagement.tsx");
    assert.match(orgs, /<span aria-hidden="true">\{org\.memberCount\}<\/span>\n\s*<span className="sr-only">\{t\("orgs\.memberCount", \{ count: org\.memberCount \}\)\}<\/span>/);
    // The switcher's button is named by the organization it shows.
    const switcher = read("src/components/organizations/OrgSwitcher.tsx");
    assert.doesNotMatch(switcher, /aria-label/);
    assert.match(switcher, /<span className="block truncate font-medium text-foreground">\n\s*\{active\?\.name\}/);
  });

  it("show a dash for a grant target whose name is not known, never its id", () => {
    const mapping = read("src/components/authentication/RoleMappingManager.tsx");
    assert.match(mapping, /const siteName = \(id: string\) => sites\.find\(\(s\) => s\.id === id\)\?\.name \?\? null;/);
    assert.match(mapping, /const instanceName = \(id: string\) => instances\.find\(\(i\) => i\.id === id\)\?\.name \?\? null;/);
    assert.match(mapping, /if \(name === null\) return null;/);
    assert.equal(mapping.match(/\{label \?\? dash\}/g)?.length, 2);
    // The dash is for the cell only: no control's name and no question is built from it.
    assert.doesNotMatch(mapping, /UNKNOWN_NAME|"—"/);
    assert.match(mapping, /const targetName = \(mapping: RoleMapping\) => targetLabel\(mapping\) \?\? t\("target\.unknown"\);/);
    assert.match(mapping, /const label = targetLabel\(m\);\n\s*const target = targetName\(m\);/);
    // Until the targets are read, a row is not selected, edited or deleted, alone or in bulk.
    assert.match(mapping, /onCheckedChange=\{\(\) => toggleGrantSel\(m\.id\)\}\n\s*disabled=\{!targetsReady\}/);
    assert.match(mapping, /onCheckedChange=\{\(v\) => setSelectedGrantIds\(v === true \? grantIds : \[\]\)\}\n\s*disabled=\{!targetsReady\}/);
    assert.match(mapping, /openConfirm\(\{ kind: "grant", group: selectedGroup, id: m\.id, target \}\)\}\n\s*disabled=\{busy \|\| !targetsReady\}/);
    assert.match(mapping, /openConfirm\(\{ kind: "grants", group: selectedGroup, ids: selected \}\)\}\n\s*disabled=\{busy \|\| !targetsReady\}/);
    // A user's grant carries its own target names, so the access view needs no such lock.
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /grant\.is_site_grant \? ta\("roleMapping\.wholeSite", \{ site: grant\.site_name \}\) : grant\.instance_name \?\? grant\.site_name;/);
  });
});

describe("the administration panels' reloads", () => {
  const PANELS: Record<string, string> = {
    "src/components/tokens/ApiTokensPanel.tsx": "reloadTokens",
    "src/components/organizations/OrgManagement.tsx": "reloadAll",
    "src/components/user-management/UsersTab.tsx": "reloadUsers",
    "src/components/user-management/InstancesTab.tsx": "reloadInstances",
    "src/components/user-management/ManageUserAccessView.tsx": "reloadAccess",
    "src/components/user-management/ViewInstanceAccessModal.tsx": "reloadUsers",
    "src/components/authentication/AuthenticationSettings.tsx": "reloadConfigs",
    "src/components/authentication/RoleMappingManager.tsx": "reloadMappings",
  };

  it("drop an answer a newer read overtook, and set state only when an answer arrives", () => {
    for (const path of Object.keys(PANELS)) {
      const source = read(path);
      const effects = [...source.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[/g)];
      assert.ok(effects.length > 0, path);
      for (const effect of effects) {
        assert.match(effect[1], /let stale = false;/, path);
        assert.match(effect[1], /return \(\) => \{\n\s*stale = true;\n\s*\};$/, path);
        // Every setter of the effect sits behind the stale check of its `.then` or `.catch`.
        for (const setter of effect[1].matchAll(/^.*\bset[A-Z]\w*\(.*$/gm)) {
          const before = effect[1].slice(0, setter.index);
          const callback = before.slice(Math.max(before.lastIndexOf(".then("), before.lastIndexOf(".catch(")));
          assert.ok(
            /if \(!stale\) set[A-Z]\w*\(/.test(setter[0]) || /^\.(?:then|catch)\([^\n]*\n\s*if \(stale\) return;\n/.test(callback),
            `${path}: ${setter[0].trim()}`,
          );
        }
      }
    }
  });

  it("show a failed read with a retry instead of an empty list", () => {
    for (const [path, reload] of Object.entries(PANELS)) {
      const source = read(path);
      // The shared line of a failed part: the message, with the retry beside it, busy while the read runs again.
      assert.match(source, new RegExp(`<LoadFailedLine message=\\{\\w*[eE]rror\\} onRetry=\\{${reload}\\} busy=\\{refreshing\\} />`), path);
    }
    // The first read's spinner shows only before the first answer.
    for (const path of Object.keys(PANELS)) {
      assert.match(read(path), /\b(?:load|orgsLoad) === null \? \(/, path);
    }
  });

  it("read the lists a change also moves", () => {
    const orgs = read("src/components/organizations/OrgManagement.tsx");
    // A member change moves the member counts; an organization change moves the picker's list.
    // Any of them can move the caller's own memberships, which the organization switcher lists.
    assert.match(orgs, /const reloadAll = \(\) => \{\n\s*setReload\(\(count\) => count \+ 1\);\n\s*setMembersReload\(\(count\) => count \+ 1\);\n\s*void loadOrganizations\(\);\n\s*\};/);
    assert.match(orgs, /await orgManagementService\.setMemberRole\(orgId, userId, role\);\n\s*setMembersReload\(\(count\) => count \+ 1\);\n\s*void loadOrganizations\(\);/);
    assert.equal(orgs.match(/onSuccess: reloadAll,/g)?.length, 2);
    assert.match(orgs, /await orgManagementService\.addMember\(orgId, pickedUserId, addRole\);[\s\S]*?reloadAll\(\);/);
    // A grant change moves the access count in the user list.
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /const reloadAfterChange = \(\) => \{\n\s*reloadAccess\(\);\n\s*onChanged\(\);\n\s*\};/);
    assert.equal(access.match(/onSuccess: reloadAfterChange,/g)?.length, 2);
    assert.match(access, /onSaved=\{reloadAfterChange\}/);
  });

  it("read a second list with its own error, never as an empty picker", () => {
    for (const path of ["src/components/user-management/ManageUserAccessView.tsx", "src/components/authentication/RoleMappingManager.tsx"]) {
      const source = read(path);
      assert.match(source, /readGrantTargets\(\)\n\s*\.then\(\(targets\) => \{/, path);
      assert.match(source, /answeredMessage\(err, ta?\("target\.loadFailed"\)\)/, path);
      // Add, Edit and Edit selected all need the targets: the editor lists and names them.
      assert.match(source, /openGrantEditor\(null\)\}\n\s*disabled=\{busy \|\| !targetsReady\}/, path);
      // A grant whose target is gone can only be deleted: Edit, and Edit selected for a selection
      // that holds one, are not offered.
      assert.match(source, /openGrantEditor\([am]\)\}\n\s*disabled=\{busy \|\| !targetsReady \|\| !editable\([am]\)\}/, path);
      assert.match(source, /openGrantEditor\(null, selectedRows\)\}\n\s*disabled=\{busy \|\| !targetsReady \|\| !selectedRows\.every\(editable\)\}/, path);
      assert.match(source, /const editable = \(\w+: \w+\) =>\s+grantTargetListed\(/, path);
      assert.equal(source.match(/onClick=\{\(\) => openGrantEditor\(/g)?.length, 3, path);
    }
    // "Every target already has a grant" is an Add's text: an edit lists its one target.
    const selector = read("src/components/authentication/TargetSelector.tsx");
    assert.match(selector, /const allGranted = !locked && offeredCount === 0 && /);
    assert.match(selector, /\{allGranted \? \(\n\s*<p [^\n]*>\{t\("target\.allGranted"\)\}<\/p>/);
    assert.equal(selector.match(/target\.allGranted/g)?.length, 1);
    for (const path of ["src/components/user-management/ManageUserAccessView.tsx", "src/components/authentication/RoleMappingManager.tsx"]) {
      const source = read(path);
      assert.match(source, /<LoadFailedLine message=\{targetsError\} onRetry=\{reload(?:Access|Mappings)\} busy=\{refreshing\} \/>/, path);
    }
    const orgs = read("src/components/organizations/OrgManagement.tsx");
    assert.match(orgs, /answeredMessage\(err, tu\("users\.loadFailed"\)\)/);
    assert.match(orgs, /<LoadFailedLine message=\{usersError\} onRetry=\{reloadAll\} busy=\{refreshing\} \/>/);
    const token = read("src/components/tokens/CreateTokenDialog.tsx");
    assert.match(token, /answeredMessage\(err, t\("createToken\.loadScopeFailed"\)\)/);
    assert.match(token, /<LoadFailedLine message=\{scope\.error\} onRetry=\{/);
    assert.match(token, /setScope\(listReadFailed\(scopeReload, answeredMessage\(err, t\("createToken\.loadScopeFailed"\)\)\)\);/);
  });

  it("read the sites and their instances through the one helper", () => {
    assert.deepEqual(lines(/sessionService|listSites\(|listInstances\(/g, inDirs), []);
    assert.match(read("src/components/authentication/authentication-form.ts"), /return grantTargets\(await readSiteInstances\(\)\);/);
    assert.match(read("src/components/user-management/InstancesTab.tsx"), /\n    readSiteInstances\(\)\n\s*\.then\(/);
    assert.match(read("src/components/tokens/CreateTokenDialog.tsx"), /\n    readSiteInstances\(\)\n\s*\.then\(/);
  });

  it("keep the last good rows when a read fails, so a failure never counts as gone", () => {
    const KEPT: Record<string, number> = {
      "src/components/tokens/ApiTokensPanel.tsx": 1,
      "src/components/organizations/OrgManagement.tsx": 2,
      "src/components/user-management/UsersTab.tsx": 1,
      "src/components/user-management/ManageUserAccessView.tsx": 1,
      "src/components/user-management/InstancesTab.tsx": 1,
      "src/components/user-management/ViewInstanceAccessModal.tsx": 1,
      "src/components/authentication/AuthenticationSettings.tsx": 1,
      "src/components/authentication/RoleMappingManager.tsx": 1,
    };
    for (const [path, reads] of Object.entries(KEPT)) {
      const source = read(path);
      assert.equal(source.match(/if \(!stale\) set\w*Load\(listReadFailed\(reload, answeredMessage\(err, /g)?.length, reads, path);
      assert.equal(source.match(/\bset\w*Load\(listRead\(reload, \w+\)\);/g)?.length, reads, path);
      assert.equal(source.match(/= \w*[lL]oad\?\.rows \?\? NO_[A-Z]+;/g)?.length, reads, path);
    }
    // No panel keeps a list in a shape of its own that a failed read empties. What is left is not
    // a list of rows: one provider record, the two target lists of a grant, the members per organization.
    const own = inDirs.flatMap((path) => [...read(path).matchAll(/interface (\w*Load)\b/g)].map((match) => `${path}: ${match[1]}`));
    assert.deepEqual(own, [
      "src/components/authentication/ConfigureProviderModal.tsx: ProviderLoad",
      "src/components/authentication/RoleMappingManager.tsx: TargetsLoad",
      "src/components/organizations/OrgManagement.tsx: MembersLoad",
      "src/components/user-management/ManageUserAccessView.tsx: TargetsLoad",
    ]);
    // The access sheet is shown for an instance by id, until a read that succeeded drops it.
    const instances = read("src/components/user-management/InstancesTab.tsx");
    assert.match(instances, /const viewed = viewedInstance\(sites, viewer\.instanceId\);\n\s*if \(viewerOpen && !viewed\) setViewerOpen\(false\);/);
    assert.match(instances, /\{viewed && \(\n\s*<ViewInstanceAccessModal\n\s*key=\{`access-\$\{viewer\.key\}`\}/);
    // The members of an expanded organization are kept the same way, per organization.
    const orgs = read("src/components/organizations/OrgManagement.tsx");
    assert.match(orgs, /members: previous\?\.orgId === expandedOrgId \? previous\.members : NO_MEMBERS,/);
    // Adding a provider needs the list as the backend holds it: a save of a configured one overwrites it.
    const auth = read("src/components/authentication/AuthenticationSettings.tsx");
    assert.match(auth, /const listed = listIsCurrent\(load\);/);
    assert.equal(auth.match(/<Button onClick=\{openAdd\} className="gap-2" disabled=\{refreshing \|\| !listed\}>/g)?.length, 2);
    assert.equal(auth.match(/onClick=\{openAdd\}/g)?.length, 2);
    // The empty state is for a read that succeeded and listed nothing.
    assert.match(auth, /\{error \? \([\s\S]*?\) : load === null \? \([\s\S]*?\) : configs\.length === 0 \? \(/);
  });

  it("keep a sub-view's subject by id and leave the view when a reload drops it", () => {
    const users = read("src/components/user-management/UsersTab.tsx");
    assert.match(users, /const accessUser = users\.find\(\(user\) => user\.id === accessUserId\) \?\? null;/);
    assert.match(users, /if \(accessUser\) \{\n\s*return \(\n\s*<ManageUserAccessView\n\s*key=\{accessUser\.id\}/);
    const auth = read("src/components/authentication/AuthenticationSettings.tsx");
    assert.match(auth, /const roleMappingProvider = configs\.find\(\(config\) => config\.providerId === roleMappingId\) \?\? null;/);
    assert.match(auth, /if \(roleMappingProvider\) \{\n\s*return \(\n\s*<RoleMappingManager\n\s*key=\{roleMappingProvider\.providerId\}/);
  });

  it("keep a group listed and selected when its last grant is deleted", () => {
    const mapping = read("src/components/authentication/RoleMappingManager.tsx");
    assert.match(mapping, /const grantsDeleted = \(group: string\) => \{\n\s*keepGroup\(group\);\n\s*reloadMappings\(\);\n\s*\};/);
    // Both grant confirms end there, and a bulk delete that failed partway keeps the group too.
    assert.equal(mapping.match(/onSuccess: \(\) => grantsDeleted\(subject\.group\),/g)?.length, 2);
    assert.match(mapping, /\(left\) => \{\n[^\n]*\n\s*keepGroup\(subject\.group\);\n\s*openConfirm\(\{ kind: "grants", group: subject\.group, ids: left \}\);/);
    // Only "Delete group" takes a group off the list; no success path just reloads.
    assert.equal(mapping.match(/dropGroup\(/g)?.length, 2);
    assert.doesNotMatch(mapping, /onSuccess: reloadMappings,/);
    // Nothing else deletes a rule: the grant editor and the site role only create and update.
    assert.equal(mapping.match(/oauthConfigService\.deleteMapping\(/g)?.length, 2);
    assert.doesNotMatch(read("src/components/authentication/GrantEditorDialog.tsx"), /deleteMapping/);
  });

  it("keep a group listed and selected when its site role is removed, and take the claim default from one place", () => {
    const mapping = read("src/components/authentication/RoleMappingManager.tsx");
    assert.match(mapping, /const groups = groupNames\(mappings, panelGroups\);/);
    assert.match(mapping, /onSuccess: \(\) => \{\n\s*keepGroup\(subject\.group\);\n\s*reloadMappings\(\);\n\s*\},/);
    assert.match(mapping, /import \{ DEFAULT_GROUPS_CLAIM \} from "@\/lib\/sso-role-mapping";/);
    assert.deepEqual(lines(/DEFAULT_GROUPS_CLAIM =/g, inDirs), []);
  });

  it("ask a part-failed bulk delete again about the grants that are left", () => {
    const mapping = read("src/components/authentication/RoleMappingManager.tsx");
    assert.match(mapping, /if \(left\.length < asked\) \{\n\s*onPartFailure\?\.\(\[\.\.\.left\]\);\n\s*reloadMappings\(\);\n\s*\}/);
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /if \(left\.length < asked\) \{\n\s*if \(ids\.length > 1\) openConfirm\(\{ kind: "grants", ids: \[\.\.\.left\] \}\);\n\s*reloadAfterChange\(\);\n\s*\}/);
    for (const source of [mapping, access]) {
      assert.match(source, /count: subject\.ids\.length, strong \}\),/);
    }
  });

  it("answer usePermissions with the backend's text or the keyed fallback", () => {
    const hook = read(HOOK);
    const store = read(PERMISSIONS_STORE);
    // A failure for another instance than the last answer leaves no permissions.
    assert.match(store, /permissionsAfterFailure\(state\.answer, instanceKey, answeredMessage\(err, ""\) \|\| \{ key: "fetchFailed" \}\),/);
    assert.doesNotMatch(store, /\.\.\.state/);
    // While a read for a newly active instance runs, the previous router's answer counts for nothing.
    assert.match(hook, /const shown = permissionsShown\(answer, instanceKey\);\n\s*const \{ isLoading, error \} = shown;/);
    assert.doesNotMatch(hook, /\banswer\.(?:permissions|hasActiveSession|instanceId|error|answeredFor)\b/);
    assert.match(hook, /permissions: shown\.permissions,\n\s*hasActiveSession: shown\.hasActiveSession,\n\s*instanceId: shown\.instanceId,\n\s*isLoading,/);
  });
});

describe("the System Administrator screens", () => {
  it("are offered on the sites page to a System Administrator only, user management and API tokens to everyone", () => {
    const page = read(SITES_PAGE);
    assert.equal(page.match(/isSystemAdministrator\(/g)?.length, 1);
    assert.match(page, /const canManage = isSystemAdministrator\(session\?\.user\);/);
    // User management holds each user's own two-factor settings, so its entry is for everyone.
    assert.match(
      page,
      /\n    \{ section: "user-management", icon: Users, [^\n]*\n\s*\.\.\.\(canManage\n\s*\? \[\{ section: "authentication" as const, [^\n]*\]\n\s*: \[\]\),\n\s*\{ section: "api-tokens", /,
    );
    assert.match(page, /\.\.\.\(canManage\n\s*\? \[\{ section: "organizations" as const, /);
    // A section that is not offered is not rendered either: the one shown is taken from the offered ones.
    assert.match(page, /const shownSection: NavSection = navItems\.some\(\(item\) => item\.section === selectedSection\) \? selectedSection : "sites";/);
    assert.doesNotMatch(page, /selectedSection === "/);
    for (const [section, panel] of [
      ["user-management", "UserManagement"],
      ["authentication", "AuthenticationSettings"],
      ["api-tokens", "ApiTokensPanel"],
      ["organizations", "OrgManagement"],
    ]) {
      assert.match(page, new RegExp(`shownSection === "${section}" \\? \\(\\n\\s*<div className="flex-1 overflow-auto p-6">\\n\\s*<${panel} />`), section);
      assert.equal(page.split(`<${panel} />`).length - 1, 1, panel);
    }
  });

  it("are offered on the appliance page to a System Administrator only, the users tab and API tokens to everyone", () => {
    const page = read(ADMIN_PAGE);
    assert.equal(page.match(/isSystemAdministrator\(/g)?.length, 1);
    assert.match(page, /const MANAGER_TABS: AdministrationTab\[\] = \["authentication", "backup"\];/);
    // A tab asked for in the URL that is not offered resolves to the instance while rendering.
    assert.match(page, /const tab: AdministrationTab = MANAGER_TABS\.includes\(asked\) && !canManage \? "instance" : asked;/);
    assert.match(page, /\{canManage && \(\n\s*<TabsTrigger value="authentication" /);
    assert.match(page, /\{canManage && \(\n\s*<TabsContent value="authentication">\n\s*<AuthenticationSettings \/>/);
    // The users tab holds each user's own two-factor settings, and tokens are each user's own.
    for (const [value, panel] of [["users", "UserManagement"], ["tokens", "ApiTokensPanel"]]) {
      assert.match(page, new RegExp(`\\n            <TabsTrigger value="${value}" `), value);
      assert.match(page, new RegExp(`\\n          <TabsContent value="${value}">\\n\\s*<${panel} />`), value);
    }
    for (const panel of ["UserManagement", "AuthenticationSettings", "ApiTokensPanel"]) {
      assert.equal(page.split(`<${panel} />`).length - 1, 1, panel);
    }
    // The tabs are titled as their panels are.
    assert.match(page, /\{tu\("tabs\.users"\)\}/);
    assert.match(page, /\{ta\("title"\)\}/);
  });

  it("gate the users and instances tabs inside user management, and leave two-factor to everyone", () => {
    const panel = read("src/components/user-management/UserManagement.tsx");
    assert.match(panel, /const administrator = isSystemAdministrator\(session\?\.user\);/);
    assert.match(panel, /const offered = userManagementTabs\(\{ administrator, showInstances: !hideSiteInventory\(appliance\) \}\);/);
    // The shown tab is resolved while rendering from the offered ones, never through an effect.
    assert.match(panel, /const shownTab = shownUserManagementTab\(pickedTab, offered\);/);
    assert.doesNotMatch(panel, /\buseEffect\b/);
    assert.match(panel, /<Tabs value=\{shownTab\} onValueChange=\{\(value\) => setPickedTab\(value as UserManagementTab\)\}>/);
    assert.match(panel, /\{offered\.map\(\(tab\) => \{[\s\S]*?<TabsTrigger key=\{tab\} value=\{tab\} /);
    assert.match(panel, /\{offered\.includes\("users"\) && \(\n\s*<TabsContent value="users">\n\s*<UsersTab \/>/);
    assert.match(panel, /\{offered\.includes\("instances"\) && \(\n\s*<TabsContent value="instances">\n\s*<InstancesTab \/>/);
    assert.match(panel, /\n        <TabsContent value="two-factor" [^\n]*\n\s*<TwoFactorSettings \/>\n\s*<TwoFactorPolicyCard \/>/);
    // The shared tabs, not a hand-built row of buttons.
    assert.match(panel, /import \{ Tabs, TabsContent, TabsList, TabsTrigger \} from "@\/components\/ui\/tabs";/);
    assert.doesNotMatch(panel, /<button\b|aria-pressed/);
  });

  it("check a role nowhere else inside the panels, and read the caller only to spare a refused delete", () => {
    const ROLE = "src/components/user-management/UserManagement.tsx";
    const CALLER = "src/components/user-management/UsersTab.tsx";
    for (const path of inDirs) {
      const source = read(path);
      assert.equal(source.match(/isSystemAdministrator\(/g)?.length ?? 0, path === ROLE ? 1 : 0, path);
      assert.equal(source.match(/\buseSession\(/g)?.length ?? 0, path === ROLE || path === CALLER ? 1 : 0, path);
      assert.equal(source.match(/session\?\.user/g)?.length ?? 0, path === ROLE || path === CALLER ? 1 : 0, path);
    }
    const users = read(CALLER);
    // The caller's identity and the session's refetch, never the caller's role.
    assert.match(users, /const \{ data: session, refetch: refetchSession \} = useSession\(\);\n\s*const callerId = session\?\.user\?\.id \?\? null;/);
    assert.doesNotMatch(users, /session\?\.user(?!\?\.id\b)/);
    assert.doesNotMatch(users, /\.role\b|isSystemAdministrator/);
    // The backend refuses a delete of the caller's own account, so that row offers none.
    assert.match(users, /\{userDeletable\(user\.id, callerId\) && \(\n\s*<DropdownMenuItem\n\s*onClick=\{\(\) => openRemove\(user\)\}/);
    assert.equal(users.match(/openRemove\(user\)/g)?.length, 1);
    assert.match(users, /<ManageUserAccessView\n\s*key=\{accessUser\.id\}\n\s*user=\{accessUser\}\n\s*callerId=\{callerId\}/);
  });

  it("show a saved site role only until a later read of the user list answers", () => {
    const users = read("src/components/user-management/UsersTab.tsx");
    assert.match(users, /if \(stale\) return;\n\s*setLoad\(listRead\(reload, users\)\);\n\s*setUsersRead\(reload\);/);
    assert.equal(users.match(/setUsersRead\(/g)?.length, 1);
    assert.match(users, /onChanged=\{reloadUsers\}\n\s*usersRequest=\{reload\}\n\s*usersRead=\{usersRead\}/);
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /const siteRole = shownSiteRole\(user\.site_role, roleChange, usersRead\);/);
    assert.match(access, /setRoleChange\(\{ to: next, request: usersRequest \}\);\n\s*reloadAfterChange\(\);/);
    assert.equal(access.match(/setRoleChange\(/g)?.length, 1);
  });

  it("name the user row's menu with the sites screen's key", () => {
    const users = read("src/components/user-management/UsersTab.tsx");
    assert.match(users, /const ts = useTranslations\("sites"\);/);
    assert.match(users, /aria-label=\{ts\("actionsFor", \{ name: user\.name \|\| user\.email \}\)\}/);
    for (const locale of ["en", "zh-CN"]) {
      const catalog = JSON.parse(read(`messages/${locale}/userManagement.json`));
      assert.equal("actionsFor" in catalog.users, false, locale);
      assert.match(JSON.parse(read(`messages/${locale}/sites.json`)).actionsFor, /\{name\}/, locale);
      // The create dialog's line names who is assigned.
      assert.doesNotMatch(catalog.form.createDescription, /\bthem\b|其/, locale);
    }
  });

  it("read the session again after a change to the caller's own account", () => {
    const users = read("src/components/user-management/UsersTab.tsx");
    // Fired after the save succeeded; the read keeps its own failure, so it never shows as a save failure.
    assert.match(users, /const callerChanged = \(\) => \{\n\s*void refetchSession\(\);\n\s*\};/);
    assert.equal(users.match(/refetchSession\(/g)?.length, 1);
    assert.equal(users.match(/onCallerChanged=\{callerChanged\}/g)?.length, 2);
    // One helper decides that a change touches the caller, for the dialog and for the access view.
    const modal = read("src/components/user-management/UserModal.tsx");
    assert.match(
      modal,
      /\} finally \{\n\s*setSaving\(false\);\n\s*onBusyChange\(false\);\n\s*\}\n[^\n]*\n\s*if \(existing && changeTouchesCaller\(existing\.id, callerId, buildUserUpdate\(existing, draft\)\)\) onCallerChanged\(\);\n\s*onSaved\(\);/,
    );
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /if \(changeTouchesCaller\(user\.id, callerId, \{ site_role: next \}\)\) onCallerChanged\(\);/);
    // Both ways a site role is saved there end in the one place that checks it.
    assert.equal(access.match(/siteRoleChanged\((?:next|SiteRole\.VIEWER)\)/g)?.length, 2);
    for (const source of [modal, access]) {
      assert.equal(source.match(/onCallerChanged\(\)/g)?.length, 1);
      assert.doesNotMatch(source, /useSession|refetch/);
    }
  });

  it("lock the site role of a user whose role the SSO mapping sets, in the dialog and in the access view", () => {
    const modal = read("src/components/user-management/UserModal.tsx");
    assert.match(modal, /const roleLocked = siteRoleLocked\(existing\);/);
    assert.match(modal, /disabled=\{saving \|\| roleLocked\}/);
    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /const roleLocked = siteRoleLocked\(user\);/);
    assert.match(access, /disabled=\{roleLocked \|\| busy\}/);
    for (const source of [modal, access]) {
      assert.match(source, /\{roleLocked [?&]+ \(\n\s*<p className="[^"]*">\n\s*<Lock className="h-3 w-3" \/>\n\s*\{t\("access\.siteRoleSso"\)\}/);
      assert.doesNotMatch(source, /sso_role_managed/);
    }
    // An edit has no password field: the backend refuses every update that carries one.
    assert.match(modal, /\{!isEdit && \(\n\s*<>\n\s*<div className="space-y-2">\n\s*<Label htmlFor="user-password">/);
    assert.doesNotMatch(modal, /newPassword|placeholder="/);
  });
});

describe("the administration panels' catalogs", () => {
  const catalog = (locale: string, name: string) => JSON.parse(read(`messages/${locale}/${name}.json`));

  it("have one key for what the panels share", () => {
    for (const locale of ["en", "zh-CN"]) {
      const admin = catalog(locale, "admin");
      const users = catalog(locale, "userManagement");
      const auth = catalog(locale, "authentication");
      const common = catalog(locale, "common");
      // #2143: one "Loading" for the panels, the common one.
      assert.equal("loading" in admin.orgs, false, locale);
      assert.equal("loading" in admin.tokens, false, locale);
      assert.deepEqual(Object.keys(admin.page.tabs), ["instance", "backup"], locale);
      assert.ok(common.loading && common.instanceCount && common.role, locale);
      // The grant editor's words, the feature names and the role values live with the role mapping.
      for (const gone of ["features", "roleValues", "deleteUser"]) assert.equal(gone in users, false, `${locale} ${gone}`);
      assert.deepEqual(Object.keys(users.grant), ["bulkDescription", "description"], locale);
      assert.ok(auth.features && auth.roleValues && auth.grant.addTitle, locale);
      // The site roles live with the user management.
      for (const gone of ["siteRole", "admin", "viewer", "siteRoleFailed", "clear"]) {
        assert.equal(gone in auth.roleMapping, false, `${locale} ${gone}`);
      }
      assert.ok(users.roles.admin && users.roles.viewer && users.form.siteRole && users.access.siteRoleFailed, locale);
      // The confirm's title sits with the confirm's other texts.
      assert.equal("removeTitle" in auth, false, locale);
      assert.deepEqual(Object.keys(auth.confirm).slice(0, 3), ["removeTitle", "remove", "removeFailed"], locale);
    }
  });

  it("carry no key of a control or a message that cannot show", () => {
    for (const locale of ["en", "zh-CN"]) {
      const admin = catalog(locale, "admin");
      const users = catalog(locale, "userManagement");
      // An edit has no password fields; the delete asks one question for every user.
      for (const gone of ["newPassword", "confirmNewPassword", "keepCurrent"]) assert.equal(gone in users.form, false, `${locale} ${gone}`);
      assert.equal("deleteWithAccessConfirm" in users.users, false, locale);
      assert.doesNotMatch(users.form.editDescription, /empty|留空/, locale);
      // The name field takes no more than the longest name; the switcher is named by what it shows.
      assert.equal("nameTooLong" in admin.createToken, false, locale);
      assert.deepEqual(Object.keys(admin.switcher), ["organization"], locale);
    }
    assert.match(read("src/components/tokens/CreateTokenDialog.tsx"), /maxLength=\{TOKEN_NAME_MAX\}/);
    assert.doesNotMatch(read("src/components/tokens/token-form.ts"), /nameTooLong/);
  });

  it("ask each confirm one question that names its subject, in both languages", () => {
    const QUESTIONS: [string, string, string[]][] = [
      ["admin", "tokens.revokeConfirm", ["name"]],
      ["admin", "orgs.deleteConfirm", ["name"]],
      ["admin", "orgs.removeMemberConfirm", ["email", "name"]],
      ["userManagement", "users.deleteConfirm", ["name"]],
      ["userManagement", "access.demoteConfirm", ["name"]],
      ["userManagement", "access.demoteSelfConfirm", ["name"]],
      ["authentication", "confirm.remove", ["name"]],
      ["authentication", "confirm.enable", ["name"]],
      ["authentication", "confirm.disable", ["name"]],
      ["authentication", "roleMapping.deleteGroupConfirm", ["name"]],
      ["authentication", "roleMapping.removeSiteRoleConfirm", ["name"]],
      ["authentication", "grant.deleteConfirm", ["name", "target"]],
      ["authentication", "grant.deleteSelectedConfirm", ["name"]],
    ];
    for (const locale of ["en", "zh-CN"]) {
      for (const [name, key, subjects] of QUESTIONS) {
        const text: string = key.split(".").reduce((node, part) => node[part], catalog(locale, name));
        assert.equal(typeof text, "string", `${locale} ${key}`);
        for (const subject of subjects) assert.ok(text.includes(`<strong>{${subject}}</strong>`), `${locale} ${key} ${subject}`);
        // One question, no second sentence: the only stops are question marks, one per plural branch.
        assert.doesNotMatch(text, /[.。!！]/, `${locale} ${key}`);
        const branches = text.match(/\b(?:one|other) \{/g)?.length ?? 1;
        assert.equal(text.match(/[?？]/g)?.length, branches, `${locale} ${key}`);
      }
      const selected: string = catalog(locale, "authentication").grant.deleteSelectedConfirm;
      assert.match(selected, /^\{count, plural, one \{.*#.*\} other \{.*#.*\}\}$/, locale);
    }
  });

  it("give zh-CN the plural structure English has", () => {
    const arguments_ = (text: string) =>
      [...text.matchAll(/\{(\w+), (plural|select)\b/g)].map((match) => `${match[1]}:${match[2]}`).sort();
    const walk = (english: Record<string, unknown>, chinese: Record<string, unknown>, path: string) => {
      assert.deepEqual(Object.keys(chinese), Object.keys(english), path);
      for (const [key, value] of Object.entries(english)) {
        if (typeof value === "string") {
          assert.deepEqual(arguments_(chinese[key] as string), arguments_(value), `${path}${key}`);
        } else {
          walk(value as Record<string, unknown>, chinese[key] as Record<string, unknown>, `${path}${key}.`);
        }
      }
    };
    for (const name of ["admin", "authentication", "userManagement"]) {
      walk(catalog("en", name), catalog("zh-CN", name), `${name}:`);
    }
  });
});

describe("the last full pass's leftovers", () => {
  it("reads an organization's members anew on every expand", () => {
    const panel = read("src/components/organizations/OrgManagement.tsx");
    const toggle = panel.slice(panel.indexOf("const toggleExpand = "), panel.indexOf("};", panel.indexOf("const toggleExpand = ")));
    assert.match(toggle, /setMembersReload\(\(count\) => count \+ 1\);/);
  });

  it("searches the user management lists through the one helper", () => {
    for (const path of ["InstancesTab.tsx", "UsersTab.tsx", "ViewInstanceAccessModal.tsx"]) {
      const source = read(`src/components/user-management/${path}`);
      assert.match(source, /searchMatches\(/, path);
      assert.doesNotMatch(source, /toLowerCase\(\)\.includes\(/, path);
    }
  });
});
