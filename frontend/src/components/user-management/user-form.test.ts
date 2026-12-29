import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  UserManagementService,
  FeatureGroup,
  InstanceRole,
  SiteRole,
  type CreateUserRequest,
  type UpdateUserRequest,
  type UserDetail,
  type UserListItem,
} from "@/lib/api/user-management";
import { existsSync, readFileSync } from "node:fs";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/account-rules";
import {
  accessConfirmSubjectPresent,
  assignmentGrantSeed,
  assignmentTargets,
  buildUserUpdate,
  changeTouchesCaller,
  emptyUserDraft,
  grantsLeftToSave,
  isSsoGrant,
  roleValueKey,
  saveRefusalKey,
  shownSiteRole,
  siteRoleHintKey,
  submitUserCreate,
  submitUserUpdate,
  demotionQuestionKey,
  searchMatches,
  shownUserManagementTab,
  siteRoleChangeAsks,
  siteRoleLocked,
  userDeletable,
  userDraftFrom,
  userManagementTabs,
  validateUserCreate,
  validateUserShared,
  viewedInstance,
} from "./user-form";

class RecordingUserService extends UserManagementService {
  created: CreateUserRequest[] = [];
  updated: { id: string; data: UpdateUserRequest }[] = [];

  async createUser(data: CreateUserRequest): Promise<UserDetail> {
    this.created.push(data);
    return storedDetail;
  }

  async updateUser(userId: string, data: UpdateUserRequest): Promise<UserDetail> {
    this.updated.push({ id: userId, data });
    return storedDetail;
  }
}

const storedUser: UserListItem = {
  id: "user-1",
  name: "Jane Doe",
  email: "jane@example.com",
  email_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  site_role: SiteRole.VIEWER,
  instance_count: 1,
};

const storedDetail: UserDetail = {
  id: storedUser.id,
  name: storedUser.name,
  email: storedUser.email,
  email_verified: storedUser.email_verified,
  created_at: storedUser.created_at,
  updated_at: storedUser.created_at,
};

describe("user create", () => {
  it("rejects a missing password on create only", () => {
    const draft = emptyUserDraft();
    draft.email = "jane@example.com";
    assert.equal(validateUserCreate(draft), "form.passwordTooShort");
    assert.equal(validateUserShared(draft), null);
  });

  it("emits only the fields the operator filled in", async () => {
    const service = new RecordingUserService();
    const draft = emptyUserDraft();
    draft.name = "Jane Doe";
    draft.email = "jane@example.com";
    draft.password = "secret123";
    draft.confirmPassword = "secret123";
    draft.siteRole = SiteRole.ADMIN;
    await submitUserCreate(draft, service);
    assert.equal(service.created.length, 1);
    assert.deepEqual(service.created[0], {
      name: "Jane Doe",
      email: "jane@example.com",
      password: "secret123",
      site_role: SiteRole.ADMIN,
    });
  });
});

describe("user update", () => {
  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingUserService();
    const result = await submitUserUpdate(storedUser, userDraftFrom(storedUser), service);
    assert.equal(result, null);
    assert.equal(service.updated.length, 0);
  });

  it("clears a cleared name with null; the backend keeps the stored one only for a field left out", async () => {
    const service = new RecordingUserService();
    const draft = userDraftFrom(storedUser);
    draft.name = "  ";
    await submitUserUpdate(storedUser, draft, service);
    assert.equal(service.updated.length, 1);
    assert.deepEqual(service.updated[0].data, { name: null });
  });

  it("does not emit a delete for an already-empty name", async () => {
    const service = new RecordingUserService();
    const current = { ...storedUser, name: null };
    const result = await submitUserUpdate(current, userDraftFrom(current), service);
    assert.equal(result, null);
    assert.equal(service.updated.length, 0);
  });

  it("never carries a password: the backend refuses every update that has one", async () => {
    const service = new RecordingUserService();
    const draft = userDraftFrom(storedUser);
    draft.name = "changed";
    draft.email = "changed@example.com";
    draft.siteRole = SiteRole.ADMIN;
    draft.password = "newsecret";
    draft.confirmPassword = "newsecret";
    await submitUserUpdate(storedUser, draft, service);
    assert.equal(service.updated.length, 1);
    assert.equal("password" in service.updated[0].data, false);
    assert.deepEqual(service.updated[0].data, { name: "changed", email: "changed@example.com", site_role: SiteRole.ADMIN });
    // A draft that differs only by a password sends nothing.
    const passwordOnly = { ...userDraftFrom(storedUser), password: "newsecret", confirmPassword: "newsecret" };
    assert.equal(await submitUserUpdate(storedUser, passwordOnly, service), null);
    assert.equal(service.updated.length, 1);
  });

  it("never sends the site role of a user whose role the SSO mapping sets", async () => {
    const service = new RecordingUserService();
    const managed = { ...storedUser, sso_role_managed: true };
    const draft = { ...userDraftFrom(managed), siteRole: SiteRole.ADMIN, name: "changed" };
    await submitUserUpdate(managed, draft, service);
    assert.deepEqual(service.updated[0].data, { name: "changed" });
    assert.equal(siteRoleLocked(managed), true);
    assert.equal(siteRoleLocked(storedUser), false);
    assert.equal(siteRoleLocked({ sso_role_managed: false }), false);
    assert.equal(siteRoleLocked(null), false);
  });

  it("writes the stored id when the draft name was altered", async () => {
    const service = new RecordingUserService();
    const draft = userDraftFrom(storedUser);
    draft.name = "tampered";
    await submitUserUpdate(storedUser, draft, service);
    assert.equal(service.updated.length, 1);
    assert.equal(service.updated[0].id, storedUser.id);
    assert.deepEqual(service.updated[0].data, { name: "tampered" });
  });
});
describe("the password rule", () => {
  const draft = (password: string, confirmPassword = password) => ({
    ...emptyUserDraft(),
    email: "jane@example.com",
    password,
    confirmPassword,
  });

  it("takes a password of the shortest length and refuses one shorter", () => {
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MIN))), null);
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MIN - 1))), "form.passwordTooShort");
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MIN), "other")), "form.passwordMismatch");
    assert.equal(validateUserCreate(draft("")), "form.passwordTooShort");
  });

  it("takes a password of the longest length and refuses one longer", () => {
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MAX))), null);
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MAX + 1))), "form.passwordTooLong");
    assert.equal(validateUserCreate(draft("x".repeat(PASSWORD_MAX + 1), "other")), "form.passwordTooLong");
  });

  it("is not checked on an edit, which has no password fields", () => {
    assert.equal(validateUserShared(draft("short", "other")), null);
    assert.equal(validateUserShared({ ...draft(""), email: "  " }), "form.emailRequired");
    assert.equal(validateUserCreate({ ...draft("x".repeat(PASSWORD_MIN)), email: "" }), "form.emailRequired");
  });

  it("refuses an email the backend or the sign-in would refuse", () => {
    const withEmail = (email: string) => ({ ...draft("x".repeat(PASSWORD_MIN)), email });
    for (const email of ["jane", "jane@", "@example.com", "jane@example", "jane@@example.com", "jane doe@example.com", "jane@example..com", "jane@.com", "jane@example.", "jane@example.c", ".jane@example.com", "a!b@example.com", "用户@例子.中国"]) {
      assert.equal(validateUserShared(withEmail(email)), "form.emailInvalid", email);
      assert.equal(validateUserCreate(withEmail(email)), "form.emailInvalid", email);
    }
    for (const email of ["jane@example.com", "  jane@example.com  ", "j.doe+lab@mail.example.co.uk", "o'brien@example.com"]) {
      assert.equal(validateUserShared(withEmail(email)), null, email);
    }
  });

  it("never blocks an edit on the email the user already has", async () => {
    // An SSO sign-in stores the provider's email as it came, such as one with no dot in its domain.
    const sso = { ...storedUser, email: "root@localhost" };
    const edited = { ...userDraftFrom(sso), name: "Root" };
    assert.equal(validateUserShared(edited, sso.email), null);
    const service = new RecordingUserService();
    await submitUserUpdate(sso, edited, service);
    assert.deepEqual(service.updated[0].data, { name: "Root" });
    // A changed email is checked, also when it is changed to another one without a dot.
    assert.equal(validateUserShared({ ...edited, email: "admin@localhost" }, sso.email), "form.emailInvalid");
    assert.equal(validateUserShared({ ...edited, email: "root@example.com" }, sso.email), null);
    assert.equal(validateUserShared({ ...edited, email: " " }, sso.email), "form.emailRequired");
  });

  it("mirrors the backend's request models", { skip: !existsSync("../backend") }, () => {
    const models = readFileSync("../backend/routers/user_management.py", "utf8");
    assert.match(models, new RegExp(`password: str = Field\\(\\.\\.\\., min_length=${PASSWORD_MIN}, max_length=${PASSWORD_MAX}\\)`));
    // An update has no password field, and a request that carries a password is refused, which is why the edit dialog has none.
    const update = models.slice(models.indexOf("class UpdateUserRequest("), models.indexOf("class FeaturePermissionItem("));
    assert.doesNotMatch(update, /^\s+password:/m);
    assert.match(models, /if \(body\.model_extra or \{\}\)\.get\("password"\) is not None:[\s\S]{0,120}?status_code=400,\s*detail="Password updates not supported/);
    // A name is cleared with null: only a field that is left out is kept.
    assert.match(models, /if "name" in body\.model_fields_set:/);
  });
});

describe("a refused save", () => {
  const refused = (detail: unknown, status = 400) => ({ message: "refused", status, details: { detail } });

  it("has the form's own message for a taken or refused email, and none for anything else", () => {
    assert.equal(saveRefusalKey(refused("Email already exists")), "form.emailTaken");
    // The body FastAPI answers for `jane@lab.local`, which the form lets through.
    const onField = (field: string) => [{ type: "value_error", loc: ["body", field], msg: "refused" }];
    assert.equal(saveRefusalKey(refused(onField("email"), 422)), "form.emailInvalid");
    assert.equal(saveRefusalKey(refused([...onField("name"), ...onField("email")], 422)), "form.emailInvalid");
    for (const err of [
      refused("Failed to create user", 500),
      refused(onField("password"), 422),
      refused(onField("email"), 500),
      refused([{ msg: "Email already exists" }, null], 422),
      refused(""),
      { status: 422, details: null },
      new Error("Email already exists"),
      null,
    ]) {
      assert.equal(saveRefusalKey(err), null);
    }
  });

  it("is what the dialog shows, before the backend's own text", () => {
    const modal = readFileSync("src/components/user-management/UserModal.tsx", "utf8");
    assert.match(modal, /const refusal = saveRefusalKey\(err\);\s*setError\(refusal \? t\(refusal\) : answeredMessage\(err,/);
  });

  it("reads the text both save routes answer with", { skip: !existsSync("../backend") }, () => {
    assert.match(readFileSync("../backend/routers/user_management.py", "utf8"), /detail="Email already exists"/);
    assert.match(readFileSync("src/app/api/internal/create-user/route.ts", "utf8"), /error: "Email already exists"/);
  });
});

describe("role labels", () => {
  it("has a key for every role value and none for an unknown one", () => {
    assert.equal(roleValueKey("ADMIN"), "roleValues.ADMIN");
    assert.equal(roleValueKey("OPERATOR"), "roleValues.OPERATOR");
    assert.equal(roleValueKey("VIEWER"), "roleValues.VIEWER");
    // The old name of OPERATOR, which stored grants and rules can still carry.
    assert.equal(roleValueKey("EDITOR"), "roleValues.OPERATOR");
    assert.equal(roleValueKey("ROOT"), null);
  });

  it("explains the chosen site role", () => {
    assert.equal(siteRoleHintKey(SiteRole.ADMIN), "form.adminHint");
    assert.equal(siteRoleHintKey(SiteRole.VIEWER), "form.viewerHint");
  });

  // The access view saved a role while read 3 of the user list was the last one asked for.
  const promoted = { to: SiteRole.ADMIN, request: 3 };

  it("shows the stored site role when the view saved none", () => {
    assert.equal(shownSiteRole(SiteRole.VIEWER, null, 3), SiteRole.VIEWER);
    assert.equal(shownSiteRole(SiteRole.ADMIN, null, -1), SiteRole.ADMIN);
  });

  it("shows the saved site role while the list is still the one from before the save", () => {
    assert.equal(shownSiteRole(SiteRole.VIEWER, promoted, 3), SiteRole.ADMIN);
    // The read after the save failed, or an earlier read was the last to succeed.
    assert.equal(shownSiteRole(SiteRole.VIEWER, promoted, 2), SiteRole.ADMIN);
    assert.equal(shownSiteRole(SiteRole.VIEWER, { to: SiteRole.ADMIN, request: 0 }, -1), SiteRole.ADMIN);
    assert.equal(shownSiteRole(SiteRole.ADMIN, { to: SiteRole.VIEWER, request: 3 }, 3), SiteRole.VIEWER);
  });

  it("shows what a later read says: the saved role when it was read back", () => {
    assert.equal(shownSiteRole(SiteRole.ADMIN, promoted, 4), SiteRole.ADMIN);
  });

  it("shows what a later read says when another administrator changed the role back", () => {
    assert.equal(shownSiteRole(SiteRole.VIEWER, promoted, 5), SiteRole.VIEWER);
    // The view shows Viewer again, so a next change is a promotion, and after it a demotion is asked.
    assert.equal(siteRoleChangeAsks(shownSiteRole(SiteRole.VIEWER, promoted, 5), SiteRole.ADMIN), false);
    assert.equal(siteRoleChangeAsks(shownSiteRole(SiteRole.ADMIN, promoted, 6), SiteRole.VIEWER), true);
  });
});

describe("a user row", () => {
  it("offers no delete on the caller's own row, which the backend refuses", () => {
    assert.equal(userDeletable("user-1", "user-1"), false);
    assert.equal(userDeletable("user-2", "user-1"), true);
    // Before the session is known every row keeps its delete; the backend still refuses the own one.
    assert.equal(userDeletable("user-1", null), true);
    assert.equal(userDeletable("user-1", undefined), true);
  });

  it("is found by any of its shown texts, also the translated role", () => {
    const texts = ["Jane Doe", "jane@example.com", "ADMIN", "管理员"];
    assert.equal(searchMatches("jane", texts), true);
    assert.equal(searchMatches("  EXAMPLE.com ", texts), true);
    assert.equal(searchMatches("admin", texts), true);
    assert.equal(searchMatches("管理", texts), true);
    assert.equal(searchMatches("viewer", texts), false);
    assert.equal(searchMatches("", texts), true);
    assert.equal(searchMatches("jane", [null, undefined, ""]), false);
  });
});

describe("a change to the caller's own account", () => {
  it("touches the session when it changes the role, the name or the email", () => {
    assert.equal(changeTouchesCaller("user-1", "user-1", { site_role: SiteRole.VIEWER }), true);
    assert.equal(changeTouchesCaller("user-1", "user-1", { name: null }), true);
    assert.equal(changeTouchesCaller("user-1", "user-1", { email: "new@example.com" }), true);
  });

  it("does not when nothing was sent, or the user is someone else, or the caller is not known", () => {
    assert.equal(changeTouchesCaller("user-1", "user-1", null), false);
    assert.equal(changeTouchesCaller("user-1", "user-1", {}), false);
    assert.equal(changeTouchesCaller("user-2", "user-1", { site_role: SiteRole.VIEWER }), false);
    assert.equal(changeTouchesCaller("user-1", null, { site_role: SiteRole.VIEWER }), false);
    assert.equal(changeTouchesCaller("user-1", undefined, { name: "A" }), false);
  });

  it("is decided from what the edit dialog sends", () => {
    const same = buildUserUpdate(storedUser, userDraftFrom(storedUser));
    assert.equal(changeTouchesCaller(storedUser.id, storedUser.id, same), false);
    const renamed = buildUserUpdate(storedUser, { ...userDraftFrom(storedUser), name: "Renamed" });
    assert.equal(changeTouchesCaller(storedUser.id, storedUser.id, renamed), true);
    assert.equal(changeTouchesCaller(storedUser.id, "someone-else", renamed), false);
  });
});

describe("the instance of the access sheet", () => {
  const sites = [
    { site: { name: "Lab" }, instances: [{ id: "i1", name: "r1" }] },
    { site: { name: "Edge" }, instances: [{ id: "i2", name: "r2" }, { id: "i3", name: "r3" }] },
  ];

  it("is found by id with its site's name, from the rows as they are now", () => {
    assert.deepEqual(viewedInstance(sites, "i3"), { id: "i3", name: "r3", siteName: "Edge" });
    assert.deepEqual(viewedInstance(sites, "i1"), { id: "i1", name: "r1", siteName: "Lab" });
  });

  it("is none once the rows no longer list it, or before one was opened", () => {
    assert.equal(viewedInstance(sites, "gone"), null);
    assert.equal(viewedInstance(sites, null), null);
    assert.equal(viewedInstance([], "i1"), null);
  });
});

describe("what a save of edited grants still has to send", () => {
  const grants = [{ id: "g1" }, { id: "g2" }, { id: "g3" }];

  it("is every grant, removed and created again, on the first attempt", () => {
    assert.deepEqual(grantsLeftToSave(grants, { removedIds: [], recreatedIds: [] }), [
      { grant: grants[0], remove: true },
      { grant: grants[1], remove: true },
      { grant: grants[2], remove: true },
    ]);
  });

  it("leaves alone the grants a failed attempt already created again", () => {
    // The first of three was saved; the remove of the second failed.
    assert.deepEqual(grantsLeftToSave(grants, { removedIds: ["g1"], recreatedIds: ["g1"] }), [
      { grant: grants[1], remove: true },
      { grant: grants[2], remove: true },
    ]);
  });

  it("creates, without a second remove, the grant whose create failed after its remove", () => {
    assert.deepEqual(grantsLeftToSave(grants, { removedIds: ["g1", "g2"], recreatedIds: ["g1"] }), [
      { grant: grants[1], remove: false },
      { grant: grants[2], remove: true },
    ]);
    // A single edit whose create failed.
    assert.deepEqual(grantsLeftToSave([grants[0]], { removedIds: ["g1"], recreatedIds: [] }), [
      { grant: grants[0], remove: false },
    ]);
  });

  it("is nothing once every grant was created again", () => {
    const all = ["g1", "g2", "g3"];
    assert.deepEqual(grantsLeftToSave(grants, { removedIds: all, recreatedIds: all }), []);
    assert.deepEqual(grantsLeftToSave([], { removedIds: [], recreatedIds: [] }), []);
  });
});

describe("the user management tabs", () => {
  it("offer users and instances to a System Administrator only, two-factor to everyone", () => {
    assert.deepEqual(userManagementTabs({ administrator: true, showInstances: true }), ["users", "two-factor", "instances"]);
    assert.deepEqual(userManagementTabs({ administrator: true, showInstances: false }), ["users", "two-factor"]);
    assert.deepEqual(userManagementTabs({ administrator: false, showInstances: true }), ["two-factor"]);
    assert.deepEqual(userManagementTabs({ administrator: false, showInstances: false }), ["two-factor"]);
  });

  it("show the picked tab while it is offered, else the first offered one", () => {
    const all = userManagementTabs({ administrator: true, showInstances: true });
    const own = userManagementTabs({ administrator: false, showInstances: true });
    assert.equal(shownUserManagementTab(null, all), "users");
    assert.equal(shownUserManagementTab("instances", all), "instances");
    assert.equal(shownUserManagementTab(null, own), "two-factor");
    // The session arrived, or the role was taken away, after a tab was picked.
    assert.equal(shownUserManagementTab("users", own), "two-factor");
    assert.equal(shownUserManagementTab("instances", ["users", "two-factor"]), "users");
  });
});

describe("a site role change", () => {
  it("asks first only when it takes the administrator role away", () => {
    assert.equal(siteRoleChangeAsks(SiteRole.ADMIN, SiteRole.VIEWER), true);
    assert.equal(siteRoleChangeAsks(SiteRole.VIEWER, SiteRole.ADMIN), false);
    assert.equal(siteRoleChangeAsks(SiteRole.ADMIN, SiteRole.ADMIN), false);
    assert.equal(siteRoleChangeAsks(SiteRole.VIEWER, SiteRole.VIEWER), false);
  });

  it("has its own question for the caller's own account", () => {
    assert.equal(demotionQuestionKey(false), "access.demoteConfirm");
    assert.equal(demotionQuestionKey(true), "access.demoteSelfConfirm");
  });
});

describe("a user's grants", () => {
  it("name an instance or a whole site, never both", () => {
    assert.deepEqual(
      assignmentTargets([
        { is_site_grant: false, site_id: "s1", instance_id: "i1" },
        { is_site_grant: true, site_id: "s2", instance_id: null },
      ]),
      [
        { instanceId: "i1", siteId: null },
        { instanceId: null, siteId: "s2" },
      ],
    );
  });

  it("seed the grant editor with their target, role and features", () => {
    assert.deepEqual(
      assignmentGrantSeed({
        is_site_grant: false,
        site_id: "s1",
        instance_id: "i1",
        role: InstanceRole.OPERATOR,
        feature_permissions: [{ feature: FeatureGroup.FIREWALL, can_edit: true, can_view: true }],
      }),
      {
        targetType: "instance",
        targetId: "i1",
        role: "OPERATOR",
        features: [{ feature: FeatureGroup.FIREWALL, canEdit: true, canView: true }],
      },
    );
    assert.deepEqual(
      assignmentGrantSeed({ is_site_grant: true, site_id: "s2", instance_id: null, role: InstanceRole.ADMIN, feature_permissions: [] }),
      { targetType: "site", targetId: "s2", role: "ADMIN", features: [] },
    );
    // EDITOR is the stored old name of OPERATOR: the editor has no item for it, and a save under
    // it would remove the grant and have the create refused.
    const old = assignmentGrantSeed({
      is_site_grant: false,
      site_id: "s1",
      instance_id: "i1",
      role: "EDITOR" as InstanceRole,
      feature_permissions: [{ feature: FeatureGroup.FIREWALL, can_edit: true, can_view: true }],
    });
    assert.equal(old.role, "OPERATOR");
    assert.equal(old.features.length, 1);
  });

  it("are read-only when the SSO group mapping made them", () => {
    assert.equal(isSsoGrant({ assigned_by: "sso" }), true);
    assert.equal(isSsoGrant({ assigned_by: "user-1" }), false);
  });

  it("keep their confirm while the grant, or one of the selected grants, is listed", () => {
    const shown = { grantIds: ["g1", "g2"], siteRole: SiteRole.VIEWER };
    assert.equal(accessConfirmSubjectPresent({ kind: "grant", id: "g1", target: "r1" }, shown), true);
    assert.equal(accessConfirmSubjectPresent({ kind: "grant", id: "g3", target: "r1" }, shown), false);
    assert.equal(accessConfirmSubjectPresent({ kind: "grants", ids: ["g3", "g2"] }, shown), true);
    assert.equal(accessConfirmSubjectPresent({ kind: "grants", ids: ["g3"] }, shown), false);
    assert.equal(accessConfirmSubjectPresent({ kind: "grants", ids: [] }, shown), false);
  });

  it("keep the demotion's confirm while the user is still a System Administrator", () => {
    assert.equal(accessConfirmSubjectPresent({ kind: "demote", self: false }, { grantIds: [], siteRole: SiteRole.ADMIN }), true);
    assert.equal(accessConfirmSubjectPresent({ kind: "demote", self: true }, { grantIds: [], siteRole: SiteRole.VIEWER }), false);
  });
});
