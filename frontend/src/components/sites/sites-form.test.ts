import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  emptySiteDraft,
  instanceDraftFrom,
  isSystemAdministrator,
  siteDraftFrom,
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
