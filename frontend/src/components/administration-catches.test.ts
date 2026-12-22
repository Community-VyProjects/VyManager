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
const ADMIN_PAGE = "src/app/administration/page.tsx";
const SITES_PAGE = "src/app/sites/page.tsx";

const inDirs = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
    .map((name) => `${dir}/${name}`),
);
const screens = inDirs.filter((path) => path.endsWith(".tsx"));
const sources = [...inDirs, ...CLIENTS, HOOK, ADMIN_PAGE];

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
    opener: /setViewer\(\(previous\) => \(\{ key: previous\.key \+ 1, instance \}\)\);\n\s*setViewerOpen\(true\);/,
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
  "src/components/user-management/UserModal.tsx": "loading",
  "src/components/user-management/UserGrantDialog.tsx": "saving",
  "src/components/authentication/AddProviderModal.tsx": "busy",
  "src/components/authentication/ConfigureProviderModal.tsx": "busy",
  "src/components/authentication/GrantEditorDialog.tsx": "saving",
};

/** The files that hold a form's fields, with their saving flag: the dialogs with fields of their own, and the provider form. */
const FORMS: Record<string, string> = {
  "src/components/tokens/CreateTokenDialog.tsx": "submitting",
  "src/components/organizations/OrgModal.tsx": "saving",
  "src/components/user-management/UserModal.tsx": "loading",
  "src/components/user-management/UserGrantDialog.tsx": "saving",
  "src/components/authentication/GrantEditorDialog.tsx": "saving",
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
    for (const path of [...CLIENTS, HOOK, ADMIN_PAGE]) assert.ok(sources.includes(path), path);
    for (const modal of MODALS) assert.ok(screens.includes(modal.file) && screens.includes(modal.parent), modal.file);
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as (?:ApiError|Error)\)\.message|\bApiError\b/g), []);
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
      // No catch drops the failure, as a `catch {` or a `.catch(() => ...)` does.
      assert.doesNotMatch(source, /\bcatch \{|\.catch\(\(\) =>/, path);
    }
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
      assert.match(read(path), /const format = useFormatter\(\);/, path);
      assert.match(read(path), /format\.dateTime\(new Date\(value\), \{ year: "numeric", month: "short", day: "numeric" \}\)/, path);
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
      // A growing dialog scrolls as a whole.
      assert.doesNotMatch(source, /\bScrollArea\b/, path);
    }
    // The provider form reports its save from the handler that starts it and from its `finally`.
    const form = read("src/components/authentication/ProviderConfigForm.tsx");
    assert.match(form, /setSaving\(true\);\n\s*onBusyChange\(true\);/);
    assert.match(form, /\} finally \{\n\s*setSaving\(false\);\n\s*onBusyChange\(false\);\n\s*\}/);
    for (const path of ["src/components/authentication/AddProviderModal.tsx", "src/components/authentication/ConfigureProviderModal.tsx"]) {
      assert.match(read(path), /onBusyChange=\{setBusy\}/, path);
    }
    // The sheet that only reads has a description too, and scrolls in a plain block.
    const sheet = read("src/components/user-management/ViewInstanceAccessModal.tsx");
    assert.match(sheet, /<SheetDescription\b/);
    assert.match(sheet, /<div className="flex-1 min-h-0 overflow-y-auto">/);
    assert.doesNotMatch(sheet, /\bScrollArea\b/);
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
      for (const match of source.matchAll(/<form\b[^>]*>/g)) {
        assert.match(match[0], /^<form onSubmit=\{handleSubmit\} className="min-w-0 /, path);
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
    assert.match(read("src/components/authentication/ConfigureProviderModal.tsx"), /stored: withoutSecret\(stored\)/);
    // The token shown once is forgotten when its dialog has closed.
    const token = read("src/components/tokens/CreateTokenDialog.tsx");
    assert.match(token, /onCloseAutoFocus=\{forgetToken\}/);
    assert.match(token, /const forgetToken = \(\) => \{\n\s*setCreatedToken\(null\);/);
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
        // Every setter of the effect sits behind the stale check of a `.then` or `.catch`.
        for (const setter of effect[1].matchAll(/^.*\bset[A-Z]\w*\(.*$/gm)) {
          const before = effect[1].slice(0, setter.index);
          assert.ok(/if \(!stale\) set[A-Z]\w*\(/.test(setter[0]) || /if \(stale\) return;\n\s*$/.test(before), `${path}: ${setter[0].trim()}`);
        }
      }
    }
  });

  it("show a failed read with a retry instead of an empty list", () => {
    for (const [path, reload] of Object.entries(PANELS)) {
      const source = read(path);
      assert.match(
        source,
        new RegExp(`<FormErrorLine message=\\{\\w*[eE]rror\\} />\\n\\s*</div>\\n\\s*(?:\\{retry\\}|<Button variant="ghost" size="sm" onClick=\\{${reload}\\} disabled=\\{refreshing\\}>)`),
        path,
      );
      assert.match(source, /\{tc\("retry"\)\}/, path);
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
      assert.match(source, /disabled=\{busy \|\| !targetsReady\}/, path);
      assert.match(source, /<FormErrorLine message=\{targetsError\} \/>/, path);
    }
    const orgs = read("src/components/organizations/OrgManagement.tsx");
    assert.match(orgs, /answeredMessage\(err, tu\("users\.loadFailed"\)\)/);
    assert.match(orgs, /<FormErrorLine message=\{usersError\} \/>/);
    const token = read("src/components/tokens/CreateTokenDialog.tsx");
    assert.match(token, /answeredMessage\(err, t\("createToken\.loadScopeFailed"\)\)/);
    assert.match(token, /<FormErrorLine message=\{scope\.error\} \/>/);
  });

  it("keep a sub-view's subject by id and leave the view when a reload drops it", () => {
    const users = read("src/components/user-management/UsersTab.tsx");
    assert.match(users, /const accessUser = users\.find\(\(user\) => user\.id === accessUserId\) \?\? null;/);
    assert.match(users, /if \(accessUser\) \{\n\s*return \(\n\s*<ManageUserAccessView\n\s*key=\{accessUser\.id\}/);
    const auth = read("src/components/authentication/AuthenticationSettings.tsx");
    assert.match(auth, /const roleMappingProvider = configs\.find\(\(config\) => config\.providerId === roleMappingId\) \?\? null;/);
    assert.match(auth, /if \(roleMappingProvider\) \{\n\s*return \(\n\s*<RoleMappingManager\n\s*key=\{roleMappingProvider\.providerId\}/);
  });

  it("answer usePermissions with the backend's text or the keyed fallback", () => {
    const hook = read(HOOK);
    assert.match(hook, /error: answeredMessage\(err, ""\) \|\| \{ key: "fetchFailed" \},/);
    assert.match(hook, /const isLoading = state\.answeredFor !== instanceKey;/);
  });
});

describe("the System Administrator screens", () => {
  it("are offered on the sites page to a System Administrator only, API tokens to everyone", () => {
    const page = read(SITES_PAGE);
    assert.equal(page.match(/isSystemAdministrator\(/g)?.length, 1);
    assert.match(page, /const canManage = isSystemAdministrator\(session\?\.user\);/);
    assert.match(
      page,
      /\.\.\.\(canManage\n\s*\? \[\n\s*\{ section: "user-management" as const, [^\n]*\n\s*\{ section: "authentication" as const, [^\n]*\n\s*\]\n\s*: \[\]\),\n\s*\{ section: "api-tokens", /,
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

  it("are offered on the appliance page to a System Administrator only, API tokens to everyone", () => {
    const page = read(ADMIN_PAGE);
    assert.equal(page.match(/isSystemAdministrator\(/g)?.length, 1);
    assert.match(page, /const MANAGER_TABS: AdministrationTab\[\] = \["users", "authentication", "backup"\];/);
    // A tab asked for in the URL that is not offered resolves to the instance while rendering.
    assert.match(page, /const tab: AdministrationTab = MANAGER_TABS\.includes\(asked\) && !canManage \? "instance" : asked;/);
    for (const [value, panel] of [["users", "UserManagement"], ["authentication", "AuthenticationSettings"]]) {
      assert.match(page, new RegExp(`\\{canManage && \\(\\n\\s*<TabsTrigger value="${value}" `), value);
      assert.match(page, new RegExp(`\\{canManage && \\(\\n\\s*<TabsContent value="${value}">\\n\\s*<${panel} />`), value);
      assert.equal(page.split(`<${panel} />`).length - 1, 1, panel);
    }
    assert.match(page, /\n          <TabsContent value="tokens">\n\s*<ApiTokensPanel \/>/);
    assert.match(page, /\n            <TabsTrigger value="tokens" /);
  });

  it("check no role inside the panels: the pages' gate is the one check", () => {
    assert.deepEqual(lines(/isSystemAdministrator|session\?\.user|useSession\(/g, inDirs), []);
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
    }
  });

  it("ask each confirm one question that names its subject, in both languages", () => {
    const QUESTIONS: [string, string, string[]][] = [
      ["admin", "tokens.revokeConfirm", ["name"]],
      ["admin", "orgs.deleteConfirm", ["name"]],
      ["admin", "orgs.removeMemberConfirm", ["email", "name"]],
      ["userManagement", "users.deleteConfirm", ["name"]],
      ["userManagement", "users.deleteWithAccessConfirm", ["name"]],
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
      for (const key of ["users.deleteWithAccessConfirm", "grant.deleteSelectedConfirm"]) {
        const name = key.startsWith("users") ? "userManagement" : "authentication";
        const text: string = key.split(".").reduce((node, part) => node[part], catalog(locale, name));
        assert.match(text, /^\{count, plural, one \{.*#.*\} other \{.*#.*\}\}$/, `${locale} ${key}`);
      }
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
