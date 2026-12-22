import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";
import {
  SessionService,
  type Instance,
  type InstanceCreateRequest,
  type InstanceUpdateRequest,
  type Site,
  type SiteCreateRequest,
  type SiteUpdateRequest,
} from "@/lib/api/session";
import {
  buildInstanceCreate,
  commitConfirmSupported,
  emptyInstanceDraft,
  hostPortText,
  emptySiteDraft,
  instanceDraftFrom,
  isSystemAdministrator,
  siteDeleteQuestion,
  siteDraftFrom,
  sitesConfirmSubjectPresent,
  sshKeyGenerationBlock,
  submitInstanceCreate,
  submitInstanceUpdate,
  submitSiteCreate,
  submitSiteUpdate,
  validateInstanceCreate,
  validateInstanceShared,
  validateSiteDraft,
} from "./sites-form";

class RecordingSessionService extends SessionService {
  createdSites: SiteCreateRequest[] = [];
  updatedSites: { id: string; data: SiteUpdateRequest }[] = [];
  createdInstances: InstanceCreateRequest[] = [];
  updatedInstances: { id: string; data: InstanceUpdateRequest }[] = [];

  async createSite(data: SiteCreateRequest): Promise<Site> {
    this.createdSites.push(data);
    return storedSite;
  }

  async updateSite(siteId: string, data: SiteUpdateRequest): Promise<Site> {
    this.updatedSites.push({ id: siteId, data });
    return storedSite;
  }

  async createInstance(data: InstanceCreateRequest): Promise<Instance> {
    this.createdInstances.push(data);
    return storedInstance;
  }

  async updateInstance(instanceId: string, data: InstanceUpdateRequest): Promise<Instance> {
    this.updatedInstances.push({ id: instanceId, data });
    return storedInstance;
  }
}

const storedSite: Site = {
  id: "site-1",
  name: "HQ",
  description: "main office",
  role: "ADMIN",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const storedInstance: Instance = {
  id: "inst-1",
  site_id: "site-1",
  name: "edge-1",
  description: "border",
  host: "192.0.2.1",
  port: 443,
  protocol: "https",
  verify_ssl: false,
  vyos_version: "1.5",
  is_active: true,
  ssh_port: 22,
  ssh_username: "vyos",
  ssh_key_configured: true,
  commit_confirm_enabled: false,
  commit_confirm_minutes: 5,
  timeout: 10,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("site create", () => {
  it("rejects a missing name", () => {
    assert.equal(validateSiteDraft(emptySiteDraft()), "siteNameRequired");
  });

  it("emits only the fields the operator filled in", async () => {
    const service = new RecordingSessionService();
    const draft = emptySiteDraft();
    draft.name = "HQ";
    draft.description = "main office";
    await submitSiteCreate(draft, service);
    assert.equal(service.createdSites.length, 1);
    assert.deepEqual(service.createdSites[0], {
      name: "HQ",
      description: "main office",
    });
  });
});

describe("site update", () => {
  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingSessionService();
    const result = await submitSiteUpdate(storedSite, siteDraftFrom(storedSite), service);
    assert.equal(result, null);
    assert.equal(service.updatedSites.length, 0);
  });

  it("deletes a cleared description", async () => {
    const service = new RecordingSessionService();
    const draft = siteDraftFrom(storedSite);
    draft.description = "";
    await submitSiteUpdate(storedSite, draft, service);
    assert.equal(service.updatedSites.length, 1);
    assert.deepEqual(service.updatedSites[0].data, { description: null });
  });

  it("does not emit a delete for an already-empty description", async () => {
    const service = new RecordingSessionService();
    const current = { ...storedSite, description: null };
    const result = await submitSiteUpdate(current, siteDraftFrom(current), service);
    assert.equal(result, null);
    assert.equal(service.updatedSites.length, 0);
  });

  it("writes the stored id when the draft name was altered", async () => {
    const service = new RecordingSessionService();
    const draft = siteDraftFrom(storedSite);
    draft.name = "tampered";
    await submitSiteUpdate(storedSite, draft, service);
    assert.equal(service.updatedSites.length, 1);
    assert.equal(service.updatedSites[0].id, storedSite.id);
    assert.deepEqual(service.updatedSites[0].data, { name: "tampered" });
  });
});

describe("instance create", () => {
  it("rejects a missing API key on create only", () => {
    const draft = emptyInstanceDraft();
    draft.name = "edge-1";
    draft.host = "192.0.2.1";
    assert.equal(validateInstanceCreate(draft, "site-1"), "apiKeyRequired");
    assert.equal(validateInstanceShared(draft), null);
  });

  it("emits only the fields the operator filled in", async () => {
    const service = new RecordingSessionService();
    const draft = emptyInstanceDraft();
    draft.name = "edge-1";
    draft.host = "192.0.2.1";
    draft.apiKey = "secret";
    await submitInstanceCreate(draft, "site-1", service);
    assert.equal(service.createdInstances.length, 1);
    assert.deepEqual(service.createdInstances[0], {
      site_id: "site-1",
      name: "edge-1",
      description: null,
      host: "192.0.2.1",
      port: 443,
      api_key: "secret",
      vyos_version: "1.5",
      protocol: "https",
      verify_ssl: false,
      is_active: true,
      ssh_port: 22,
      ssh_username: undefined,
      commit_confirm_enabled: false,
      timeout: 10,
    });
  });

  it("does not emit site move on create", () => {
    const draft = emptyInstanceDraft();
    draft.name = "edge-1";
    draft.host = "192.0.2.1";
    draft.apiKey = "secret";
    draft.siteId = "other-site";
    const created = buildInstanceCreate(draft, "site-1");
    assert.equal(created.site_id, "site-1");
    assert.equal("site_id" in created && created.site_id === "other-site", false);
  });
});

describe("instance update", () => {
  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingSessionService();
    const result = await submitInstanceUpdate(
      storedInstance,
      instanceDraftFrom(storedInstance),
      service,
    );
    assert.equal(result, null);
    assert.equal(service.updatedInstances.length, 0);
  });

  it("deletes a cleared description", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.description = "";
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.equal(service.updatedInstances.length, 1);
    assert.deepEqual(service.updatedInstances[0].data, { description: null });
  });

  it("does not emit a delete for an already-empty description", async () => {
    const service = new RecordingSessionService();
    const current = { ...storedInstance, description: null };
    const result = await submitInstanceUpdate(current, instanceDraftFrom(current), service);
    assert.equal(result, null);
    assert.equal(service.updatedInstances.length, 0);
  });

  it("omits a blank API key so the stored secret is not resent", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.description = "changed";
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.equal(service.updatedInstances.length, 1);
    assert.equal("api_key" in service.updatedInstances[0].data, false);
    assert.deepEqual(service.updatedInstances[0].data, { description: "changed" });
  });

  it("sends a new API key when the operator filled one in", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.apiKey = "new-secret";
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, { api_key: "new-secret" });
  });

  it("writes the stored id when the draft name was altered", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.name = "tampered";
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.equal(service.updatedInstances[0].id, storedInstance.id);
    assert.deepEqual(service.updatedInstances[0].data, { name: "tampered" });
  });

  it("deletes a cleared SSH username", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.sshUsername = "";
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, { ssh_username: null });
  });
});

describe("commit-confirm on 1.4", () => {
  it("reads only a version containing 1.4 as unsupported", () => {
    assert.equal(commitConfirmSupported("1.4"), false);
    assert.equal(commitConfirmSupported("1.4.3"), false);
    assert.equal(commitConfirmSupported("1.5"), true);
    assert.equal(commitConfirmSupported("2026.09.23-0027-rolling"), true);
  });

  it("never creates a 1.4 instance with commit-confirm on", () => {
    const draft = emptyInstanceDraft();
    draft.vyosVersion = "1.4";
    draft.commitConfirmEnabled = true;
    assert.equal(buildInstanceCreate(draft, "site-1").commit_confirm_enabled, false);
  });

  it("turns commit-confirm off when the version moves to 1.4", async () => {
    const service = new RecordingSessionService();
    const stored = { ...storedInstance, commit_confirm_enabled: true };
    const draft = instanceDraftFrom(stored);
    draft.vyosVersion = "1.4";
    await submitInstanceUpdate(stored, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, {
      vyos_version: "1.4",
      commit_confirm_enabled: false,
    });
  });

  it("clears a stored 1.4 row that still has commit-confirm on", async () => {
    const service = new RecordingSessionService();
    const stored = { ...storedInstance, vyos_version: "1.4", commit_confirm_enabled: true };
    const draft = instanceDraftFrom(stored);
    draft.name = "edge-2";
    await submitInstanceUpdate(stored, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, {
      name: "edge-2",
      commit_confirm_enabled: false,
    });
  });

  it("creates a 1.5 or rolling instance with commit-confirm and its window", () => {
    for (const version of ["1.5", "2026.09.23-0027-rolling"]) {
      const draft = emptyInstanceDraft();
      draft.vyosVersion = version;
      draft.commitConfirmEnabled = true;
      draft.commitConfirmMinutes = "7";
      const payload = buildInstanceCreate(draft, "site-1");
      assert.equal(payload.commit_confirm_enabled, true);
      assert.equal(payload.commit_confirm_minutes, 7);
    }
  });

  it("turns commit-confirm on for a rolling instance", async () => {
    const service = new RecordingSessionService();
    const stored = { ...storedInstance, vyos_version: "2026.09.23-0027-rolling" };
    const draft = instanceDraftFrom(stored);
    draft.commitConfirmEnabled = true;
    draft.commitConfirmMinutes = "10";
    await submitInstanceUpdate(stored, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, {
      commit_confirm_enabled: true,
      commit_confirm_minutes: 10,
    });
  });

  it("does not send a hidden confirm window", async () => {
    const service = new RecordingSessionService();
    const draft = instanceDraftFrom(storedInstance);
    draft.commitConfirmMinutes = "99";
    assert.equal(validateInstanceShared(draft), null);
    const result = await submitInstanceUpdate(storedInstance, draft, service);
    assert.equal(result, null);
  });

  it("rejects a confirm window outside 1-60 while commit-confirm is on", () => {
    const draft = instanceDraftFrom(storedInstance);
    draft.commitConfirmEnabled = true;
    for (const minutes of ["0", "61", ""]) {
      draft.commitConfirmMinutes = minutes;
      assert.equal(validateInstanceShared(draft), "commitConfirmMinutesRange");
    }
    draft.commitConfirmMinutes = "60";
    assert.equal(validateInstanceShared(draft), null);
  });

  it("rejects a timeout outside 1-300", () => {
    const draft = instanceDraftFrom(storedInstance);
    for (const timeout of ["0", "301", ""]) {
      draft.timeout = timeout;
      assert.equal(validateInstanceShared(draft), "timeoutRange");
    }
    draft.timeout = "300";
    assert.equal(validateInstanceShared(draft), null);
  });

  it("keeps commit-confirm on a 1.5 instance", async () => {
    const service = new RecordingSessionService();
    const stored = { ...storedInstance, commit_confirm_enabled: true };
    const result = await submitInstanceUpdate(stored, instanceDraftFrom(stored), service);
    assert.equal(result, null);
  });
});

describe("the System Administrator check", () => {
  it("reads the deployment-wide role of the signed-in user", () => {
    assert.equal(isSystemAdministrator({ id: "u1", role: "ADMIN" }), true);
    assert.equal(isSystemAdministrator({ id: "u1", role: "VIEWER" }), false);
    assert.equal(isSystemAdministrator({ id: "u1" }), false);
    assert.equal(isSystemAdministrator({ id: "u1", role: null }), false);
    assert.equal(isSystemAdministrator({ id: "u1", role: "admin" }), false);
  });

  it("is false while no user is known", () => {
    assert.equal(isSystemAdministrator(undefined), false);
    assert.equal(isSystemAdministrator(null), false);
    assert.equal(isSystemAdministrator("ADMIN"), false);
  });

  // Every site and instance write route refuses a user who is not a System Administrator, while
  // GET /sites reports ADMIN on a site also for an instance grant or an org role.
  it("is the only gate of a site or instance write: no control reads the role on a site", () => {
    const files = [
      "src/app/sites/page.tsx",
      "src/app/administration/page.tsx",
      "src/components/layout/Sidebar.tsx",
      "src/components/monitoring/SSHKeySetup.tsx",
      ...readdirSync("src/components/sites")
        .filter((name) => name.endsWith(".tsx"))
        .map((name) => `src/components/sites/${name}`),
    ];
    assert.ok(files.length > 8);
    for (const path of files) {
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /\.role\b|\brole\s*[!=]==?|\buserRole\b|"ADMIN"/, path);
    }
  });

  it("gates every opener and control of the sites page on the one flag", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /const canManage = isSystemAdministrator\(session\?\.user\);/);
    for (const [opener, guard] of [
      ["openSiteEditor = (existing: Site | null)", "!canManage"],
      ["openInstanceEditor = (existing: Instance | null)", "!canManage || !selectedSite"],
      ["openInstanceMove = (instance: Instance)", "!canManage"],
      ["openDeleteSite = async (site: Site)", "!canManage || busy"],
      ["openDeleteInstance = (instance: Instance)", "!canManage"],
    ]) {
      assert.ok(page.includes(`const ${opener} => {\n    if (${guard}) return;`), opener);
    }
    // Add Site, the site menu, the one Add Instance button, Backup & Restore and its dialog.
    const under = (needle: string) => {
      const before = page.slice(0, page.indexOf(needle));
      const gate = before.lastIndexOf("{canManage && (");
      return gate >= 0 && !/\n\s*\)\}\n/.test(before.slice(gate + 1));
    };
    for (const needle of [
      '{t("page.addSite")}',
      'onClick={() => openSiteEditor(site)}',
      'onClick={() => void openDeleteSite(site)}',
      '{t("addInstance")}',
      "setBackupRestoreOpen(true)",
    ]) {
      assert.equal(page.split(needle).length - 1, 1, needle);
      assert.ok(under(needle), needle);
    }
    assert.equal(page.match(/canManage=\{canManage\}/g)?.length, 2);
    for (const name of ["InstanceCard", "InstanceTableView"]) {
      const source = readFileSync(`src/components/sites/${name}.tsx`, "utf8");
      assert.match(source, /canManage: boolean;/, name);
      assert.match(source, /\{canManage && \(\n\s*<DropdownMenu>/, name);
      assert.equal(source.match(/<DropdownMenu>/g)?.length, 1, name);
    }
  });

  it("gates the appliance's instance editor, its button and the editor asked for in the URL", () => {
    const admin = readFileSync("src/app/administration/page.tsx", "utf8");
    assert.equal(admin.match(/isSystemAdministrator\(session\?\.user\)/g)?.length, 1);
    assert.match(admin, /const canManage = isSystemAdministrator\(session\?\.user\);/);
    assert.match(admin, /const openEditor = \(tab: InstanceEditorTab\) => \{\n\s*if \(!canManage\) return;/);
    assert.match(admin, /const editorToOpen = canManage \? instanceEditorToOpen\(editorTab, instance != null, honoredEdit\) : null;/);
    assert.match(admin, /\{canManage && \(\n\s*<Button className="gap-2" onClick=\{\(\) => openEditor\("basic"\)\}>/);
    assert.match(admin, /\{canManage && \(\n\s*<InstanceModal\n/);
    assert.equal(admin.match(/openEditor\(/g)?.length, 2);
  });

  it("is the one way the sites screens ask for that role", () => {
    for (const path of ["src/components/sites/InstanceModal.tsx", "src/app/sites/page.tsx"]) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /isSystemAdministrator\(session\?\.user\)/, path);
      assert.doesNotMatch(source, /session\?\.user[^\n]*\.role\b/, path);
    }
  });
});

describe("the SSH key setup in the instance dialog", () => {
  // Its routes need a System Administrator (require_super_admin), whatever the user's role on the site.
  const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
  const file = ts.createSourceFile("InstanceModal.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const shown: ts.Node[] = [];
  let isAdmin: ts.Expression | undefined;
  // What the component calls the two things it takes from useSession().
  let sessionName = "";
  let pendingName = "";
  const walk = (node: ts.Node): void => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      if (node.tagName.getText(file) === "SSHKeySetup") shown.push(node);
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "isAdmin") isAdmin = node.initializer;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer?.getText(file) === "useSession()"
    ) {
      for (const element of node.name.elements) {
        const from = (element.propertyName ?? element.name).getText(file);
        if (from === "data") sessionName = element.name.getText(file);
        if (from === "isPending") pendingName = element.name.getText(file);
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  const calls = (root: ts.Node): string[] => {
    const made: string[] = [];
    const each = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) made.push(node.getText(file).replace(/\s+/g, ""));
      ts.forEachChild(node, each);
    };
    each(root);
    return made;
  };
  const parts = (condition: string) => condition.split("&&").map((part) => part.trim());

  // The conditions a node is rendered under: each `a ? node : …` and `a && node` around it.
  const conditions = (node: ts.Node): string[] => {
    const found: string[] = [];
    for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
      if (ts.isConditionalExpression(parent) && parent.whenTrue === child) found.push(parent.condition.getText(file));
      if (ts.isConditionalExpression(parent) && parent.whenFalse === child) found.push(`!(${parent.condition.getText(file)})`);
      if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && parent.right === child) {
        found.push(parent.left.getText(file));
      }
    }
    return found;
  };

  it("is shown to a System Administrator only, not by the role on the site", () => {
    assert.ok(isAdmin && sessionName);
    assert.ok(calls(isAdmin).includes(`isSystemAdministrator(${sessionName}?.user)`));
    const text = isAdmin.getText(file);
    assert.doesNotMatch(text, /\bsites\b|\.role\b/);
    assert.equal(shown.length, 1);
    assert.ok(conditions(shown[0]).flatMap(parts).includes("isAdmin"));
  });

  it("shows neither the setup nor the notice while the session is still being read", () => {
    assert.ok(pendingName, "the dialog asks useSession() whether it is still pending");
    assert.ok(conditions(shown[0]).flatMap(parts).includes(`!${pendingName}`));
    let notice: ts.Node | undefined;
    const find = (node: ts.Node): void => {
      if (ts.isStringLiteral(node) && node.text === "instanceModal.sshKeyAdminOnly") notice = node;
      ts.forEachChild(node, find);
    };
    find(file);
    assert.ok(notice);
    const under = conditions(notice);
    assert.ok(under.includes("!(isAdmin)"));
    assert.ok(under.flatMap(parts).includes(`!${pendingName}`));
  });
});

describe("the question a site delete asks", () => {
  it("names the instances that go with the site when their count is known", () => {
    assert.deepEqual(siteDeleteQuestion(1), { key: "confirm.deleteSiteWithInstances", count: 1 });
    assert.deepEqual(siteDeleteQuestion(12), { key: "confirm.deleteSiteWithInstances", count: 12 });
  });

  it("is the plain one for a site without instances", () => {
    assert.deepEqual(siteDeleteQuestion(0), { key: "deleteConfirm" });
  });

  it("is the plain one when the count could not be read: it claims nothing", () => {
    assert.deepEqual(siteDeleteQuestion(null), { key: "deleteConfirm" });
  });

  it("has its words in every language, each one question naming the subject", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8"));
      assert.match(words.deleteConfirm, /<strong>\{name\}<\/strong>/, language);
      assert.doesNotMatch(words.deleteConfirm, /\{count/, language);
      assert.match(words.confirm.deleteSiteWithInstances, /<strong>\{name\}<\/strong>/, language);
      assert.match(words.confirm.deleteSiteWithInstances, /\{count, plural, /, language);
    }
  });
});

describe("whether a confirm's subject is still on the page", () => {
  const view = { siteIds: ["s1", "s2"], instanceIds: ["i1", "i2"], activeInstanceId: "i2" };

  it("looks a site up among the listed sites by its id", () => {
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "s2", name: "Lab", instanceCount: 3 }, view), true);
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "s9", name: "Lab", instanceCount: 3 }, view), false);
    // An instance id is not a site id.
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "i1", name: "Lab", instanceCount: null }, view), false);
  });

  it("looks an instance up among the shown site's instances by its id", () => {
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "i1", name: "edge" }, view), true);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "i9", name: "edge" }, view), false);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "s1", name: "edge" }, view), false);
  });

  it("keeps a disconnect only while that instance is the connected one", () => {
    assert.equal(sitesConfirmSubjectPresent({ kind: "disconnect", id: "i2", name: "edge" }, view), true);
    // Listed, but not the one the session is on.
    assert.equal(sitesConfirmSubjectPresent({ kind: "disconnect", id: "i1", name: "edge" }, view), false);
    assert.equal(
      sitesConfirmSubjectPresent({ kind: "disconnect", id: "i2", name: "edge" }, { ...view, activeInstanceId: null }),
      false,
    );
    // The connected instance need not be in the shown site's list.
    assert.equal(
      sitesConfirmSubjectPresent({ kind: "disconnect", id: "i7", name: "edge" }, { ...view, activeInstanceId: "i7" }),
      true,
    );
  });

  it("never matches by the name shown", () => {
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "gone", name: "s1", instanceCount: 0 }, view), false);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "gone", name: "i1" }, view), false);
  });
});

describe("why an SSH key cannot be generated", () => {
  const connected = { instanceId: "i1", activeInstanceId: "i1", savedUsername: "admin", draftUsername: "admin" };

  it("is nothing for the connected instance while the username is the saved one", () => {
    assert.equal(sshKeyGenerationBlock(connected), null);
    // Padding is trimmed on save, and no saved name equals a blank field.
    assert.equal(sshKeyGenerationBlock({ ...connected, draftUsername: " admin " }), null);
    assert.equal(sshKeyGenerationBlock({ ...connected, savedUsername: null, draftUsername: "" }), null);
    assert.equal(sshKeyGenerationBlock({ ...connected, savedUsername: undefined, draftUsername: "  " }), null);
    assert.equal(sshKeyGenerationBlock({ ...connected, savedUsername: "", draftUsername: "" }), null);
  });

  it("asks to connect first when the session is on another instance or on none", () => {
    // The key is installed through the session's active instance, whichever instance the dialog shows.
    assert.equal(sshKeyGenerationBlock({ ...connected, activeInstanceId: "i2" }), "sshKeyConnectFirst");
    assert.equal(sshKeyGenerationBlock({ ...connected, activeInstanceId: null }), "sshKeyConnectFirst");
    assert.equal(sshKeyGenerationBlock({ ...connected, activeInstanceId: undefined }), "sshKeyConnectFirst");
    // Also when the username was changed: connecting comes first.
    assert.equal(sshKeyGenerationBlock({ ...connected, activeInstanceId: "i2", draftUsername: "ops" }), "sshKeyConnectFirst");
  });

  it("asks to save the username first while the draft differs from the saved one", () => {
    // A key generated now would go to the typed user while the instance keeps the saved one.
    assert.equal(sshKeyGenerationBlock({ ...connected, draftUsername: "ops" }), "sshKeySaveUsernameFirst");
    assert.equal(sshKeyGenerationBlock({ ...connected, draftUsername: "" }), "sshKeySaveUsernameFirst");
    assert.equal(sshKeyGenerationBlock({ ...connected, savedUsername: null, draftUsername: "ops" }), "sshKeySaveUsernameFirst");
    assert.equal(sshKeyGenerationBlock({ ...connected, draftUsername: "Admin" }), "sshKeySaveUsernameFirst");
  });

  it("has a line in every language for each reason", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).instanceModal;
      for (const key of ["sshKeyConnectFirst", "sshKeySaveUsernameFirst"]) {
        assert.equal(typeof words[key], "string", `${language} ${key}`);
        assert.ok(words[key].length > 0, `${language} ${key}`);
      }
    }
  });

  it("is what the instance dialog asks; the setup itself is always shown, with the saved username", () => {
    const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(source, /sshKeyGenerationBlock\(\{\n\s*instanceId: existing\.id,\n\s*activeInstanceId,\n\s*savedUsername: existing\.ssh_username,\n\s*draftUsername: draft\.sshUsername,\n\s*\}\)/);
    assert.match(source, /const activeInstanceId = useSessionStore\(\(state\) => state\.activeSession\?\.instance_id\);/);
    // The reason gates nothing in the dialog: it is handed to the setup, which keeps its status, commands and resets.
    assert.match(source, /\{isAdmin \? \(\n\s*<SSHKeySetup\n\s*key=\{existing\.id\}\n\s*instanceId=\{existing\.id\}\n\s*instanceName=\{existing\.name\}\n\s*sshUsername=\{existing\.ssh_username\}\n\s*generationBlocked=\{keyGenerationBlock && t\(`instanceModal\.\$\{keyGenerationBlock\}`\)\}\n\s*onBusyChange=\{setKeyBusy\}\n\s*\/>/);
    assert.equal(source.match(/\bkeyGenerationBlock\b/g)?.length, 3);
    assert.doesNotMatch(source, /sshUsername=\{draft\./);
  });

  it("removes only Generate and Regenerate from the setup, and says why in their place", () => {
    const source = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
    // Each of the three controls that start a generation is rendered only when nothing blocks it.
    const generators = [...source.matchAll(/onClick=\{handleGenerate\}/g)];
    assert.equal(generators.length, 3);
    for (const control of generators) {
      const before = source.slice(0, control.index);
      const button = before.lastIndexOf("<Button");
      assert.match(before.slice(0, button), /!generationBlocked && \(\n\s*$/, `handleGenerate at ${control.index}`);
    }
    assert.match(source, /const handleGenerate = async \(\) => \{\n\s*if \(busy \|\| generationBlocked\) return;/);
    // The reason is one line of one shape, shown in each of the three states.
    assert.match(source, /const generationNote = generationBlocked \? \(\n\s*<p className="text-sm text-muted-foreground">\{generationBlocked\}<\/p>\n\s*\) : null;/);
    assert.equal(source.match(/\{(?:[^{}\n]*&& )?generationNote\}/g)?.length, 3);
    // Nothing else reads it: status, manual commands, Mark configured, Delete and Reset host key stay.
    assert.equal(source.match(/\bgenerationBlocked\b/g)?.length, 8);
    for (const kept of ["handleMarkConfigured", "handleDelete", "handleCopy", "setResetOpen(true)"]) {
      const at = source.indexOf(`onClick={${kept.includes("(") ? `() => ${kept}` : kept}}`);
      assert.ok(at >= 0, kept);
    }
    // The dialog's own notes use the same shape.
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /<p className="text-sm text-muted-foreground">\{t\("instanceModal\.sshKeyAdminOnly"\)\}<\/p>/);
  });
});

describe("the instance dialog while it saves or the key setup works", () => {
  const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");

  it("does not close and does not save", () => {
    assert.match(source, /const busy = loading \|\| keyBusy;/);
    assert.match(source, /if \(!next && busy\) return;/);
    assert.match(source, /e\.preventDefault\(\);\n\s*if \(busy\) return;/);
    assert.match(source, /<Button type="submit" disabled=\{busy\}>/);
    assert.match(source, /onClick=\{\(\) => handleOpenChange\(false\)\}\n\s*disabled=\{busy\}/);
  });

  it("does not change tab: the panel left would unmount, and the key setup with it", () => {
    const triggers = [...source.matchAll(/<TabsTrigger\b[^>]*>/g)].map((match) => match[0]);
    assert.equal(triggers.length, 3);
    for (const trigger of triggers) assert.match(trigger, /disabled=\{busy\}/, trigger);
    assert.doesNotMatch(source, /forceMount/);
  });

  it("is told by each change of the setup when it starts and ends, one change at a time", () => {
    const setup = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
    assert.match(setup, /const busy = generating \|\| marking \|\| deleting;/);
    // Each change reports its start before its first await and its end in `finally`; no effect relays it.
    for (const name of ["Generating", "Marking", "Deleting"]) {
      assert.ok(setup.includes(`    onBusyChange?.(true);\n    try {\n      set${name}(true);`), name);
      assert.ok(setup.includes(`    } finally {\n      set${name}(false);\n      onBusyChange?.(false);\n    }`), name);
    }
    assert.equal(setup.match(/onBusyChange\?\.\(/g)?.length, 6);
    assert.doesNotMatch(setup, /useEffect\(\(\) => \{\n\s*onBusyChange/);
    // A second change does not start while one runs.
    for (const [handler, guard] of [
      ["handleGenerate", "busy || generationBlocked"],
      ["handleMarkConfigured", "busy"],
      ["handleDelete", "busy"],
    ]) {
      assert.ok(setup.includes(`const ${handler} = async () => {\n    if (${guard}) return;`), handler);
    }
    assert.match(source, /onBusyChange=\{setKeyBusy\}/);
  });
});

describe("a host and its port as shown", () => {
  it("joins a name or an IPv4 address and the port with a colon", () => {
    assert.equal(hostPortText("vyos.example.com", 443), "vyos.example.com:443");
    assert.equal(hostPortText("192.0.2.1", 8443), "192.0.2.1:8443");
    assert.equal(hostPortText("192.0.2.1", "8443"), "192.0.2.1:8443");
  });

  it("brackets an IPv6 address, so its last group is not read as the port", () => {
    assert.equal(hostPortText("2001:db8::1", 443), "[2001:db8::1]:443");
    assert.equal(hostPortText("::1", 443), "[::1]:443");
  });

  it("leaves an address that is already bracketed", () => {
    assert.equal(hostPortText("[2001:db8::1]", 443), "[2001:db8::1]:443");
  });

  it("is what the card and the appliance's summary show", () => {
    assert.match(readFileSync("src/components/sites/InstanceCard.tsx", "utf8"), /\{hostPortText\(instance\.host, instance\.port\)\}/);
    assert.match(readFileSync("src/app/administration/page.tsx", "utf8"), /address: hostPortText\(instance\.host, instance\.port\),/);
    for (const language of ["en", "zh-CN"]) {
      const summary = JSON.parse(readFileSync(`messages/${language}/admin.json`, "utf8")).page.instanceSummary;
      assert.match(summary, /^\{address\} · /, language);
      assert.doesNotMatch(summary, /\{host\}|\{port\}/, language);
    }
  });
});
