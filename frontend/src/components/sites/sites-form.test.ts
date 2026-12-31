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
  generateApiKey,
  httpConfirmProblem,
  httpConfirmedFor,
  httpConfirmedHostAfter,
  httpConfirmRequired,
  httpWarningShown,
  instanceDraftFrom,
  isPrivateHost,
  prepareRouterCommands,
  prepareRouterOpen,
  isSystemAdministrator,
  siteDeleteQuestion,
  siteDraftFrom,
  sitesConfirmSubjectPresent,
  sshKeyGenerationBlock,
  submitInstanceCreate,
  submitInstanceUpdate,
  submitSiteCreate,
  submitSiteUpdate,
  INSTANCE_RANGES,
  validateInstanceCreate,
  validateInstanceShared,
  validateInstanceUpdate,
  validateNewInstance,
  validateSiteDraft,
} from "./sites-form";
import { rangeLabelKeys } from "@/lib/test-source";
import { messageCatalog } from "@/lib/test-messages";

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
    assert.equal(validateSiteDraft(emptySiteDraft())?.problem, "siteNameRequired");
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
    assert.equal(validateInstanceCreate(draft, "site-1")?.problem, "apiKeyRequired");
    assert.equal(validateInstanceShared(draft), null);
  });

  it("checks a new instance without its site, and asks for the site only where one is picked", () => {
    const draft = emptyInstanceDraft();
    assert.equal(validateNewInstance(draft)?.problem, "instanceNameRequired");
    draft.name = "edge-1";
    assert.equal(validateNewInstance(draft)?.problem, "hostRequired");
    draft.host = "192.0.2.1";
    draft.port = "";
    assert.equal(validateNewInstance(draft)?.problem, "portRange");
    draft.port = "443";
    assert.equal(validateNewInstance(draft)?.problem, "apiKeyRequired");
    draft.apiKey = " ";
    assert.equal(validateNewInstance(draft)?.problem, "apiKeyRequired");
    draft.apiKey = "secret";
    assert.equal(validateNewInstance(draft), null);
    assert.equal(validateInstanceCreate(draft, undefined)?.problem, "siteRequired");
    assert.equal(validateInstanceCreate(draft, "site-1"), null);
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

  it("creates in the site the dialog was opened for", () => {
    const draft = emptyInstanceDraft();
    draft.name = "edge-1";
    draft.host = "192.0.2.1";
    draft.apiKey = "secret";
    assert.equal(buildInstanceCreate(draft, "site-1").site_id, "site-1");
  });
});

describe("moving an instance to another site", () => {
  // The instance menu's Move dialog is the one control for it (#2136).
  it("is not offered by the instance dialog, and its update never sends a site", async () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.doesNotMatch(modal, /siteId|site_id|canMoveSite|instance-site|sites\??:/);
    assert.equal("siteId" in emptyInstanceDraft(), false);
    assert.equal("siteId" in instanceDraftFrom(storedInstance), false);
    const service = new RecordingSessionService();
    const draft = { ...instanceDraftFrom(storedInstance), name: "edge-renamed" };
    await submitInstanceUpdate(storedInstance, draft, service);
    assert.deepEqual(service.updatedInstances[0].data, { name: "edge-renamed" });
    for (const language of ["en", "zh-CN"]) {
      const words = messageCatalog(language, "sites").instanceModal;
      for (const gone of ["site", "currentSiteOption"]) assert.equal(gone in words, false, `${language} ${gone}`);
    }
  });

  it("is the Move dialog of the instance menu, which sends the site alone", () => {
    const move = readFileSync("src/components/sites/MoveInstanceModal.tsx", "utf8");
    assert.match(move, /sessionService\.updateInstance\(instance\.id, \{\n\s*site_id: destinationSiteId,\n\s*\}\);/);
    for (const name of ["InstanceCard", "InstanceTableView"]) {
      const source = readFileSync(`src/components/sites/${name}.tsx`, "utf8");
      assert.match(source, /<DropdownMenuItem onClick=\{\(\) => onMove\(instance\)\}>/, name);
    }
    for (const path of ["src/app/sites/page.tsx", "src/app/administration/page.tsx"]) {
      const page = readFileSync(path, "utf8");
      const modalElement = /<InstanceModal\b[\s\S]*?\/>/.exec(page)?.[0];
      assert.ok(modalElement, path);
      assert.doesNotMatch(modalElement, /\bsites=/, path);
    }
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

  it("asks for the API key when the stored one would go to another address or over HTTP", () => {
    const update = (fields: Partial<ReturnType<typeof emptyInstanceDraft>>, stored: Instance = storedInstance) =>
      validateInstanceUpdate(stored, { ...instanceDraftFrom(stored), ...fields })?.problem;
    const storedHttp: Instance = { ...storedInstance, protocol: "http" };
    for (const elsewhere of [{ host: "198.51.100.9" }, { port: "8443" }, { protocol: "http" }]) {
      assert.equal(update(elsewhere), "apiKeyForNewAddress", JSON.stringify(elsewhere));
      assert.equal(update({ ...elsewhere, apiKey: " " }), "apiKeyForNewAddress");
      assert.equal(update({ ...elsewhere, apiKey: "typed" }), undefined);
    }
    for (const same of [{}, { name: "renamed" }, { host: ` ${storedInstance.host} ` }, { sshPort: "2222" }, { timeout: "20" }]) {
      assert.equal(update(same), undefined, JSON.stringify(same));
    }
    assert.equal(update({ timeout: "20" }, storedHttp), undefined);
    assert.equal(update({ protocol: "https" }, storedHttp), undefined);
    assert.equal(update({ host: "198.51.100.9", port: "" }), "portRange");
    for (const catalog of [messageCatalog("en", "sites"), messageCatalog("zh-CN", "sites")]) {
      assert.ok((catalog as { validation: Record<string, string> }).validation.apiKeyForNewAddress);
    }
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /const apiKeyRequired = !existing \|\| apiKeyNeeded\(existing, draft\);/);
    assert.match(modal, /\(existing \? validateInstanceUpdate\(existing, draft\) : validateInstanceCreate\(draft, site\?\.id\)\) \?\?\n/);
    assert.match(modal, /htmlFor="instance-api-key" className=\{apiKeyRequired \? "required" : undefined\}/);
    assert.match(modal, /\{apiKeyRequired \? t\("instanceModal\.apiKey"\) : t\("instanceModal\.newApiKey"\)\}/);
    assert.match(modal, /placeholder=\{apiKeyRequired \? undefined : t\("instanceModal\.apiKeyKeepPlaceholder"\)\}/);
    assert.match(modal, /required=\{apiKeyRequired\}/);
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
      assert.equal(validateInstanceShared(draft)?.problem, "commitConfirmMinutesRange");
    }
    draft.commitConfirmMinutes = "60";
    assert.equal(validateInstanceShared(draft), null);
  });

  it("rejects a timeout outside 1-300", () => {
    const draft = instanceDraftFrom(storedInstance);
    for (const timeout of ["0", "301", ""]) {
      draft.timeout = timeout;
      assert.equal(validateInstanceShared(draft)?.problem, "timeoutRange");
    }
    draft.timeout = "300";
    assert.equal(validateInstanceShared(draft), null);
  });

  it("rejects an API or SSH port that is blank, outside 1-65535 or not plain digits", () => {
    for (const port of ["", "0", "65536", "44e", "443abc", "-1", "4.5", "0x1bb"]) {
      const draft = instanceDraftFrom(storedInstance);
      draft.port = port;
      assert.equal(validateInstanceShared(draft)?.problem, "portRange", `port ${port}`);
      draft.port = "443";
      draft.sshPort = port;
      assert.equal(validateInstanceShared(draft)?.problem, "sshPortRange", `ssh port ${port}`);
    }
    const draft = instanceDraftFrom(storedInstance);
    draft.port = " 8443 ";
    draft.sshPort = "65535";
    assert.equal(validateInstanceShared(draft), null);
    assert.equal(buildInstanceCreate({ ...draft, apiKey: "secret" }, "site-1").port, 8443);
  });

  it("rejects a timeout or a confirm window that is not plain digits", () => {
    const draft = instanceDraftFrom(storedInstance);
    draft.timeout = "30s";
    assert.equal(validateInstanceShared(draft)?.problem, "timeoutRange");
    draft.timeout = "30";
    draft.commitConfirmEnabled = true;
    draft.commitConfirmMinutes = "5m";
    assert.equal(validateInstanceShared(draft)?.problem, "commitConfirmMinutesRange");
  });

  it("returns each range failure with the bounds its message names, in both locales", () => {
    assert.deepEqual(INSTANCE_RANGES, {
      port: { min: 1, max: 65535 },
      commitConfirmMinutes: { min: 1, max: 60 },
      timeout: { min: 1, max: 300 },
    });
    const failing = (fields: Partial<ReturnType<typeof emptyInstanceDraft>>) =>
      validateInstanceShared({ ...instanceDraftFrom(storedInstance), commitConfirmEnabled: true, ...fields });
    const ranged = {
      portRange: failing({ port: "0" }),
      sshPortRange: failing({ sshPort: "" }),
      timeoutRange: failing({ timeout: "301" }),
      commitConfirmMinutesRange: failing({ commitConfirmMinutes: "61" }),
    };
    assert.deepEqual(ranged, {
      portRange: { problem: "portRange", params: { min: 1, max: 65535 } },
      sshPortRange: { problem: "sshPortRange", params: { min: 1, max: 65535 } },
      timeoutRange: { problem: "timeoutRange", params: { min: 1, max: 300 } },
      commitConfirmMinutesRange: { problem: "commitConfirmMinutesRange", params: { min: 1, max: 60 } },
    });
    // A failure of another kind names nothing.
    assert.deepEqual(validateSiteDraft(emptySiteDraft()), { problem: "siteNameRequired", params: {} });
    assert.deepEqual(validateInstanceCreate(emptyInstanceDraft(), undefined), { problem: "siteRequired", params: {} });
    assert.deepEqual(httpConfirmProblem({ protocol: "http", host: "203.0.113.7" }, false), {
      problem: "httpConfirmRequired",
      params: {},
    });
    // Each range is shown with the label of its field, and every other key has a message that writes no number.
    const hook = readFileSync("src/components/sites/useSitesProblemText.ts", "utf8");
    assert.deepEqual([...rangeLabelKeys(hook)].sort(), Object.keys(ranged).sort());
    assert.match(hook, /tc\("rangeError", \{ field: rangeLabels\[problem\], \.\.\.params \}\)\n\s*: t\(`validation\.\$\{problem\}`, params\);/);
    for (const locale of ["en", "zh-CN"]) {
      const validation: Record<string, string> = messageCatalog(locale, "sites").validation;
      for (const [key, text] of Object.entries(validation)) {
        assert.ok(!(key in ranged), `${locale} ${key}`);
        assert.doesNotMatch(text, /\d/, `${locale} ${key}`);
      }
    }
  });

  it("shows the numeric fields of the instance dialog as text, with those bounds", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.doesNotMatch(modal, /type="number"/);
    assert.equal(modal.match(/<NumberField/g)?.length, 4);
    assert.equal(modal.match(/range=\{INSTANCE_RANGES\.port\}/g)?.length, 2);
    assert.match(modal, /range=\{INSTANCE_RANGES\.commitConfirmMinutes\}/);
    assert.match(modal, /range=\{INSTANCE_RANGES\.timeout\}/);
    assert.match(modal, /problemText\(issue\)/);
    const siteModal = readFileSync("src/components/sites/SiteModal.tsx", "utf8");
    assert.match(siteModal, /problemText\(issue\)/);
  });

  it("shows the port of the first-run instance step as text with those bounds, and its error in the shared line", () => {
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(
      page,
      /<NumberField\n\s*id="port"\n\s*label=\{ts\("instanceModal\.apiPort"\)\}\n\s*value=\{instanceData\.port\}\n\s*onChange=\{\(port\) => setInstanceData\(\{ \.\.\.instanceData, port \}\)\}\n\s*range=\{INSTANCE_RANGES\.port\}\n\s*\/>/,
    );
    assert.match(page, /<FormErrorLine message=\{error\} \/>/);
    assert.doesNotMatch(page, /AlertCircle|bg-destructive/);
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
      ['openInstanceEditor = (existing: Instance | null, tab: InstanceEditorTab = "basic")', "!canManage || !selectedSite"],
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

describe("the pinned API certificate in the instance dialog", () => {
  it("is shown to an administrator editing an HTTPS instance saved without Verify SSL", () => {
    const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    // The saved row decides, not the draft: the pin is of the settings in use.
    assert.match(
      source,
      /\{isAdmin && existing && current && existing\.protocol === "https" && !existing\.verify_ssl && \(\n\s*<div className="border-t pt-4 space-y-3">\n\s*<p className="text-sm font-medium">\{t\("apiCertificate\.title"\)\}<\/p>\n\s*<ApiCertificatePin\s+key=\{existing\.id\}\s+instanceId=\{existing\.id\}\s+instanceName=\{existing\.name\}\s+setupBlocked=\{\s*setupFieldsUnsaved\(current, draft\)\s*\? t\(\"routerAccess\.saveFirst\"\)\s*: existing\.is_active\s*\? null\s*: t\(\"routerAccess\.activateFirst\"\)\s*\}\s+\/>/,
    );
    assert.equal(source.match(/<ApiCertificatePin\b/g)?.length, 1);
    assert.match(source, /const isAdmin = isEdit && isSystemAdministrator\(session\?\.user\);/);
  });

  it("has the router's own certificate offered beside it, and at the end of the first-run setup", () => {
    const pin = readFileSync("src/components/sites/ApiCertificatePin.tsx", "utf8");
    assert.match(pin, /<OwnCertificateOffer\s[^>]*blocked=\{setupBlocked\}/);
    const wizard = readFileSync("src/components/dashboard/RouterSetupWizard.tsx", "utf8");
    // Not while the rollback timer runs, and only for whom the route accepts.
    assert.match(wizard, /\{!waits && isSystemAdministrator\(session\?\.user\) && \(\s*<OwnCertificateOffer [^>]*readAtOnce \/>/);
  });

  it("reads and resets through the session service, and keeps the reset after a failed read", () => {
    const pin = readFileSync("src/components/sites/ApiCertificatePin.tsx", "utf8");
    assert.match(pin, /sessionService\s*\.getApiCertificate\(instanceId\)/);
    assert.match(
      pin,
      /run: answeredRun\(\(\) => sessionService\.resetApiCertificate\(instanceId\), t\("apiCertificate\.resetFailed"\)\)/,
    );
    assert.match(pin, /\{\(fingerprint \|\| error\) && \(\n\s*<Button type="button" variant="outline" onClick=\{\(\) => setResetOpen\(true\)\}>/);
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
      const words = messageCatalog(language, "sites");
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
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "s2", name: "Lab", instanceCount: 3, keyRemovals: [] }, view), true);
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "s9", name: "Lab", instanceCount: 3, keyRemovals: [] }, view), false);
    // An instance id is not a site id.
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "i1", name: "Lab", instanceCount: null, keyRemovals: [] }, view), false);
  });

  it("looks an instance up among the shown site's instances by its id", () => {
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "i1", name: "edge", keyRemovalOffered: false }, view), true);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "i9", name: "edge", keyRemovalOffered: false }, view), false);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "s1", name: "edge", keyRemovalOffered: false }, view), false);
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
    assert.equal(sitesConfirmSubjectPresent({ kind: "site", id: "gone", name: "s1", instanceCount: 0, keyRemovals: [] }, view), false);
    assert.equal(sitesConfirmSubjectPresent({ kind: "instance", id: "gone", name: "i1", keyRemovalOffered: false }, view), false);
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
      const words = messageCatalog(language, "sites").instanceModal;
      for (const key of ["sshKeyConnectFirst", "sshKeySaveUsernameFirst"]) {
        assert.equal(typeof words[key], "string", `${language} ${key}`);
        assert.ok(words[key].length > 0, `${language} ${key}`);
      }
    }
  });

  it("is what the instance dialog asks; the setup itself is shown with the saved username, except for the managed user", () => {
    const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(source, /sshKeyGenerationBlock\(\{\n\s*instanceId: existing\.id,\n\s*activeInstanceId,\n\s*savedUsername: sshRow\.ssh_username,\n\s*draftUsername: draft\.sshUsername,\n\s*\}\)/);
    assert.match(source, /const activeInstanceId = useSessionStore\(\(state\) => state\.activeSession\?\.instance_id\);/);
    // The reason gates nothing in the dialog: it is handed to the setup, which keeps its status, commands and resets.
    assert.match(source, /\{isAdmin \? \(\n\s*<SSHKeySetup\n\s*key=\{existing\.id\}\n\s*instanceId=\{existing\.id\}\n\s*instanceName=\{existing\.name\}\n\s*sshUsername=\{sshRow\.ssh_username\}\n\s*generationBlocked=\{keyGenerationBlock && t\(`instanceModal\.\$\{keyGenerationBlock\}`\)\}\n\s*onBusyChange=\{setKeyBusy\}\n\s*onStatusChange=\{markKeyConfigured\}\n\s*\/>/);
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
    for (const kept of ["handleMarkConfigured", "handleDelete", "handleCopy"]) {
      assert.ok(source.includes(`onClick={${kept}}`), kept);
    }
    assert.match(source, /<SshHostKeyReset\n/);
    // The dialog's own notes use the same shape.
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /<p className="text-sm text-muted-foreground">\{t\("instanceModal\.sshKeyAdminOnly"\)\}<\/p>/);
  });
});

describe("the instance dialog while it saves, or the key setup or the router setup works", () => {
  const source = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");

  it("does not close and does not save", () => {
    assert.match(source, /const busy = loading \|\| keyBusy \|\| routerBusy;/);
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
      const summary = messageCatalog(language, "admin").page.instanceSummary;
      assert.match(summary, /^\{address\} · /, language);
      assert.doesNotMatch(summary, /\{host\}|\{port\}/, language);
    }
  });
});

describe("a private host", () => {
  it("is an RFC 1918, loopback or link-local IPv4 address", () => {
    for (const host of ["10.0.0.1", "10.255.255.254", "172.16.0.1", "172.31.255.1", "192.168.1.1", "127.0.0.1", "127.5.5.5", "169.254.10.1", " 192.168.1.1 "]) {
      assert.equal(isPrivateHost(host), true, host);
    }
  });

  it("is not any other IPv4 address, the edges of the private ranges included", () => {
    for (const host of ["203.0.113.7", "8.8.8.8", "172.15.255.255", "172.32.0.1", "192.169.0.1", "11.0.0.1", "169.253.0.1", "100.64.0.1", "0.0.0.0"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });

  it("is a loopback, link-local or unique local IPv6 address, bracketed or not", () => {
    for (const host of ["::1", "[::1]", "fe80::1", "febf::1", "fc00::1", "fd12:3456:789a::1", "[fd00::2]"]) {
      assert.equal(isPrivateHost(host), true, host);
    }
  });

  it("is not any other IPv6 address", () => {
    for (const host of ["2001:db8::1", "[2001:db8::1]", "::", "::2", "fec0::1", "fe00::1", "ff02::1"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });

  it("is an IPv4 address written as IPv6 when that IPv4 address is private", () => {
    for (const host of ["::ffff:192.168.1.1", "::FFFF:10.0.0.1", "[::ffff:127.0.0.1]", "::ffff:c0a8:101", "::ffff:a00:1", "0:0:0:0:0:ffff:a9fe:1"]) {
      assert.equal(isPrivateHost(host), true, host);
    }
    for (const host of ["::ffff:203.0.113.7", "::ffff:cb00:7107", "::ffff:999.1.1.1", "::ffff:10.0.0", "::fffe:10.0.0.1", "::10.0.0.1"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });

  it("is a link-local address that names its interface, and no other address with a zone", () => {
    for (const host of ["fe80::1%eth0", "[fe80::1%eth0]", "fe80::1%25eth0"]) {
      assert.equal(isPrivateHost(host), true, host);
    }
    for (const host of ["2001:db8::1%eth0", "fd00::1%eth0", "::1%lo", "fe80::1%", "%eth0", "10.0.0.1%eth0"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });

  it("is never a name, since where it resolves is not known", () => {
    for (const host of ["vyos.example.com", "localhost", "router.lan", "10.0.0.1.example.com", "", "10.0.0", "010.0.0.1"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });
});

describe("the plain-HTTP warning", () => {
  it("is shown for HTTP to a host that is not a private address", () => {
    assert.equal(httpWarningShown({ protocol: "http", host: "203.0.113.7" }), true);
    assert.equal(httpWarningShown({ protocol: "http", host: "vyos.example.com" }), true);
    assert.equal(httpWarningShown({ protocol: "http", host: " 2001:db8::1 " }), true);
  });

  it("is not shown for HTTPS, for a private address, or before a host is typed", () => {
    assert.equal(httpWarningShown({ protocol: "https", host: "203.0.113.7" }), false);
    assert.equal(httpWarningShown({ protocol: "http", host: "192.168.1.1" }), false);
    assert.equal(httpWarningShown({ protocol: "http", host: "[fe80::1]" }), false);
    assert.equal(httpWarningShown({ protocol: "http", host: "  " }), false);
  });

  it("asks for confirmation on a new instance, and on an edit that makes the choice", () => {
    const risky = { protocol: "http", host: "203.0.113.7" };
    assert.equal(httpConfirmRequired(risky), true);
    assert.equal(httpConfirmRequired(risky, null), true);
    // The stored instance is HTTPS to a documentation address.
    assert.equal(httpConfirmRequired({ protocol: "http", host: storedInstance.host }, storedInstance), true);
    const storedHttp = { ...storedInstance, protocol: "http" };
    assert.equal(httpConfirmRequired({ protocol: "http", host: "198.51.100.9" }, storedHttp), true);
  });

  it("does not ask again for the protocol and host an instance was saved with", () => {
    const storedHttp = { ...storedInstance, protocol: "http" };
    assert.equal(httpWarningShown({ protocol: "http", host: storedHttp.host }), true);
    assert.equal(httpConfirmRequired({ protocol: "http", host: storedHttp.host }, storedHttp), false);
    assert.equal(httpConfirmRequired({ protocol: "http", host: ` ${storedHttp.host} ` }, storedHttp), false);
  });

  it("never asks when there is nothing to warn of", () => {
    assert.equal(httpConfirmRequired({ protocol: "https", host: "203.0.113.7" }), false);
    assert.equal(httpConfirmRequired({ protocol: "http", host: "10.0.0.1" }), false);
  });

  it("blocks the save until it is confirmed", () => {
    const risky = { protocol: "http", host: "203.0.113.7" };
    assert.equal(httpConfirmProblem(risky, false)?.problem, "httpConfirmRequired");
    assert.equal(httpConfirmProblem(risky, true), null);
    assert.equal(httpConfirmProblem({ protocol: "https", host: "203.0.113.7" }, false), null);
    const storedHttp = { ...storedInstance, protocol: "http" };
    assert.equal(httpConfirmProblem({ protocol: "http", host: storedHttp.host }, false, storedHttp), null);
  });

  it("is checked by the instance dialog and the onboarding instance step, for the host it was confirmed for", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /validateInstanceCreate\(draft, site\?\.id\)\) \?\?\n\s*httpConfirmProblem\(draft, httpConfirmed, existing\);/);
    assert.match(modal, /const httpConfirmed = httpConfirmedFor\(httpConfirmedHost, draft\);/);
    assert.match(modal, /setHttpConfirmedHost\(httpConfirmedHostAfter\(ticked, draft\)\)/);
    assert.match(modal, /\{httpWarningShown\(draft\) && \(\n\s*<HttpWarning\n\s*confirmRequired=\{httpConfirmRequired\(draft, existing\)\}/);
    const onboarding = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(onboarding, /const issue = validateNewInstance\(instanceData\) \?\? httpConfirmProblem\(instanceData, httpConfirmed\);\n\s*if \(issue\) \{\n\s*setError\(problemText\(issue\)\);\n\s*return;/);
    assert.match(onboarding, /const httpConfirmed = httpConfirmedFor\(httpConfirmedHost, instanceData\);/);
    assert.match(onboarding, /setHttpConfirmedHost\(httpConfirmedHostAfter\(ticked, instanceData\)\)/);
    assert.match(onboarding, /\{httpWarningShown\(instanceData\) && \(\n\s*<HttpWarning\n\s*confirmRequired=\{httpConfirmRequired\(instanceData\)\}/);
    // The host saved is the trimmed one the check read: the shared builder trims it.
    assert.match(onboarding, /sessionService\.createInstance\(buildInstanceCreate\(instanceData, siteId\)\)/);
    assert.equal(buildInstanceCreate({ ...emptyInstanceDraft(), host: " 203.0.113.9 " }, "site-1").host, "203.0.113.9");
  });

  it("has its lines in every language", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = messageCatalog(language, "sites");
      for (const text of [words.httpWarning.text, words.httpWarning.confirm, words.validation.httpConfirmRequired]) {
        assert.equal(typeof text, "string", language);
        assert.ok(text.length > 0, language);
      }
    }
  });
});

describe("Prepare the router", () => {
  const generated = { id: "vymanager-0a1b2c3d", key: "abc123" };

  it("generates a key of 64 hex digits under a key id of its own", () => {
    const made = generateApiKey((bytes) => bytes.forEach((_, index) => (bytes[index] = index)));
    assert.deepEqual(made, {
      id: "vymanager-00010203",
      key: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    });
    assert.equal(generateApiKey((bytes) => bytes.fill(255)).key, "ff".repeat(32));
  });

  it("generates a different key and key id each time from the browser's generator", () => {
    const first = generateApiKey();
    const second = generateApiKey();
    assert.match(first.key, /^[0-9a-f]{64}$/);
    assert.match(first.id, /^vymanager-[0-9a-f]{8}$/);
    assert.notEqual(first.key, second.key);
    assert.notEqual(first.id, second.id);
    // Never the id the docs and the appliance installer use: setting it would replace their key.
    assert.notEqual(first.id, "vymanager");
    assert.match(readFileSync("../install-vyos.sh", "utf8"), /^KEY_ID="vymanager"$/m);
  });

  it("shows the 1.5 commands with the REST node", () => {
    assert.deepEqual(prepareRouterCommands("1.5", generated), [
      "configure",
      "set service https api keys id vymanager-0a1b2c3d key abc123",
      "set service https api rest",
      "set service https api graphql authentication type key",
      "commit",
      "save",
      "exit",
    ]);
  });

  it("leaves the REST node out on 1.4, which has no such node", () => {
    assert.deepEqual(prepareRouterCommands("1.4", generated), [
      "configure",
      "set service https api keys id vymanager-0a1b2c3d key abc123",
      "set service https api graphql authentication type key",
      "commit",
      "save",
      "exit",
    ]);
    assert.equal(prepareRouterCommands("1.4.3", generated).includes("set service https api rest"), false);
    // Only a version containing "1.4" is 1.4.
    assert.equal(prepareRouterCommands("2026.09.23-0027-rolling", generated).includes("set service https api rest"), true);
  });

  it("is open only while the API key field holds the key it generated", () => {
    assert.equal(prepareRouterOpen("abc123", generated), true);
    assert.equal(prepareRouterOpen("my-own-key", generated), false);
    assert.equal(prepareRouterOpen("", generated), false);
    assert.equal(prepareRouterOpen("", null), false);
    assert.equal(prepareRouterOpen("abc123", null), false);
  });

  it("starts a new instance with a generated key in the API key field, and is not shown on an edit", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /useState<GeneratedApiKey \| null>\(\(\) => \(existing \? null : generateApiKey\(\)\)\);/);
    assert.match(modal, /existing \? instanceDraftFrom\(existing\) : \{ \.\.\.emptyInstanceDraft\(\), apiKey: generated\?\.key \?\? "" \},/);
    assert.match(modal, /\{!isEdit && \(\n\s*<PrepareRouterBlock\n\s*vyosVersion=\{draft\.vyosVersion\}\n\s*apiKey=\{draft\.apiKey\}\n\s*generated=\{generated\}/);
    assert.equal(modal.match(/<PrepareRouterBlock\b/g)?.length, 1);
  });

  it("gives the onboarding instance step its key when the step opens, unless one was typed", () => {
    const onboarding = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(onboarding, /if \(!instanceData\.apiKey\) fillGeneratedKey\(generateApiKey\(\)\);\n\s*setStep\(3\);/);
    assert.match(onboarding, /<PrepareRouterBlock\n\s*vyosVersion=\{instanceData\.vyosVersion\}\n\s*apiKey=\{instanceData\.apiKey\}\n\s*generated=\{generated\}\n\s*onGenerate=\{fillGeneratedKey\}/);
    // The one-command hint the block replaces is gone, with its line.
    assert.doesNotMatch(onboarding, /apiKeyHint/);
    for (const language of ["en", "zh-CN"]) {
      const words = messageCatalog(language, "onboarding").instance;
      assert.equal("apiKeyHint" in words, false, language);
    }
  });

  it("cannot be used while its form saves: both forms hold it in a disabled fieldset", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /<fieldset disabled=\{loading\}[^>]*>[\s\S]*<PrepareRouterBlock\b[\s\S]*<\/fieldset>/);
    const onboarding = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(
      onboarding,
      /<fieldset disabled=\{loading \|\| isSubmitting\}[^>]*>\n\s*<Tabs defaultValue="basic">[\s\S]*<PrepareRouterBlock\b[\s\S]*<\/Tabs>\n\s*<\/fieldset>/,
    );
  });

  it("keeps the browser's saved login out of both API key fields", () => {
    for (const path of ["src/components/sites/InstanceModal.tsx", "src/app/onboarding/page.tsx"]) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /type="password"\n\s*autoComplete="new-password"\n\s*value=\{\w+\.apiKey\}/, path);
    }
    // No password field of either form takes it: the first admin's password included.
    for (const path of ["src/components/sites/InstanceModal.tsx", "src/app/onboarding/page.tsx"]) {
      const source = readFileSync(path, "utf8");
      const fields = source.match(/type="password"\n\s*\S+/g) ?? [];
      assert.ok(fields.length > 0, path);
      for (const field of fields) assert.match(field, /autoComplete="new-password"$/, path);
    }
  });

  it("shows the commands with a copy button, and a generate button when collapsed", () => {
    const block = readFileSync("src/components/sites/PrepareRouterBlock.tsx", "utf8");
    assert.match(
      block,
      /const commands = prepareRouterOpen\(apiKey, generated\) \? prepareRouterCommands\(vyosVersion, generated\)\.join\("\\n"\) : null;/,
    );
    assert.match(block, /\{commands === null && \(\n\s*<Button type="button" variant="outline" size="sm" onClick=\{\(\) => onGenerate\(generateApiKey\(\)\)\}>/);
    assert.match(block, /\{commands !== null && \(\n\s*<div className="relative">\n\s*<pre /);
    assert.match(block, /if \(commands === null \|\| !\(await copyText\(commands\)\)\) return;/);
    for (const language of ["en", "zh-CN"]) {
      const words = messageCatalog(language, "sites").prepareRouter;
      assert.deepEqual(Object.keys(words), ["copy", "generate", "title"], language);
    }
  });
});

describe("the confirmation of the plain-HTTP warning", () => {
  const risky = { protocol: "http", host: " 203.0.113.7 " };

  it("is kept for the host the box was ticked for, trimmed", () => {
    assert.equal(httpConfirmedHostAfter(true, risky), "203.0.113.7");
    assert.equal(httpConfirmedHostAfter(false, risky), null);
  });

  it("holds for that host only: another host asks again, and going back to it does not", () => {
    const confirmedHost = httpConfirmedHostAfter(true, risky);
    assert.equal(httpConfirmedFor(confirmedHost, risky), true);
    assert.equal(httpConfirmedFor(confirmedHost, { protocol: "http", host: "203.0.113.7" }), true);
    assert.equal(httpConfirmedFor(confirmedHost, { protocol: "http", host: "198.51.100.9" }), false);
    assert.equal(httpConfirmProblem({ protocol: "http", host: "198.51.100.9" }, httpConfirmedFor(confirmedHost, { protocol: "http", host: "198.51.100.9" }))?.problem, "httpConfirmRequired");
  });

  it("is never held before the box is ticked, a blank host included", () => {
    assert.equal(httpConfirmedFor(null, risky), false);
    assert.equal(httpConfirmedFor(null, { protocol: "http", host: "" }), false);
    assert.equal(httpConfirmedFor(httpConfirmedHostAfter(false, risky), risky), false);
  });
});
