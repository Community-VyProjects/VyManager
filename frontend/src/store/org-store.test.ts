import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { getActiveOrgId, setActiveOrgId } from "@/lib/api/org-context";
import { sessionService, type OrganizationsResponse } from "@/lib/api/session";
import { useOrgStore } from "./org-store";

// A failed read of the caller's organizations is recorded, with what the backend said about it,
// and keeps the list of the last good read: the switcher then says its list may be out of date.

const original = sessionService.listOrganizations;

afterEach(() => {
  sessionService.listOrganizations = original;
  setActiveOrgId(null);
  useOrgStore.setState({
    organizations: [],
    orgUiVisible: false,
    activeOrgId: null,
    loaded: false,
    loadFailed: false,
    loadError: null,
  });
});

const TWO: OrganizationsResponse = {
  organizations: [
    { id: "default", name: "Default", org_role: "OWNER" },
    { id: "lab", name: "Lab", org_role: "MEMBER" },
  ],
  org_ui_visible: true,
};

const answers = (response: OrganizationsResponse) => {
  sessionService.listOrganizations = async () => response;
};
const fails = (failure: unknown) => {
  sessionService.listOrganizations = async () => { throw failure; };
};
const load = () => useOrgStore.getState().loadOrganizations();

describe("the organization store", () => {
  it("keeps an answered read and says nothing failed", async () => {
    answers(TWO);
    await load();
    const { organizations, orgUiVisible, activeOrgId, loaded, loadFailed, loadError } = useOrgStore.getState();
    assert.deepEqual(
      { organizations, orgUiVisible, activeOrgId, loaded, loadFailed, loadError },
      { organizations: TWO.organizations, orgUiVisible: true, activeOrgId: "default", loaded: true, loadFailed: false, loadError: null },
    );
    assert.equal(getActiveOrgId(), "default");
  });

  it("records a failed first read with the backend's own text", async () => {
    fails({ message: "HTTP error! status: 503", status: 503, details: { detail: "Database is unavailable" } });
    await load();
    const { organizations, loaded, loadFailed, loadError } = useOrgStore.getState();
    assert.deepEqual(
      { organizations, loaded, loadFailed, loadError },
      { organizations: [], loaded: true, loadFailed: true, loadError: "Database is unavailable" },
    );
  });

  it("records a failure the backend did not word without the API client's English", async () => {
    for (const failure of [
      { message: "HTTP error! status: 502", status: 502 },
      { message: "Network error occurred" },
      { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } },
    ]) {
      fails(failure);
      await load();
      const { loadFailed, loadError } = useOrgStore.getState();
      assert.deepEqual({ loadFailed, loadError }, { loadFailed: true, loadError: null });
    }
  });

  it("keeps the list and the acting organization of the last good read when a re-read fails", async () => {
    answers(TWO);
    await load();
    useOrgStore.getState().setActiveOrg("lab");
    fails({ message: "Network error occurred" });
    await load();
    const { organizations, orgUiVisible, activeOrgId, loadFailed } = useOrgStore.getState();
    assert.deepEqual(
      { organizations, orgUiVisible, activeOrgId, loadFailed },
      { organizations: TWO.organizations, orgUiVisible: true, activeOrgId: "lab", loadFailed: true },
    );
    assert.equal(getActiveOrgId(), "lab");
  });

  it("clears the failure with the next answered read", async () => {
    fails({ message: "x", status: 503, details: { detail: "Database is unavailable" } });
    await load();
    answers(TWO);
    await load();
    const { loadFailed, loadError } = useOrgStore.getState();
    assert.deepEqual({ loadFailed, loadError }, { loadFailed: false, loadError: null });
  });

  it("never rejects, so a caller that awaits it goes on to its own read", async () => {
    fails({ message: "Network error occurred" });
    await assert.doesNotReject(load());
  });
});

describe("the organization switcher", () => {
  const switcher = readFileSync("src/components/organizations/OrgSwitcher.tsx", "utf8");
  const page = readFileSync("src/app/sites/page.tsx", "utf8");

  it("shows the failed read, in the backend's words or its own, also when it has no menu to show", () => {
    assert.match(switcher, /if \(!menuShown && !loadFailed\) return null;/);
    assert.match(switcher, /<FormErrorLine message=\{loadFailed \? loadError \?\? t\("orgs\.loadFailed"\) : null\} \/>/);
  });

  it("is rendered by the sites page whatever the store holds, so it can say a failed first read", () => {
    assert.match(page, /^ *<OrgSwitcher \/>$/m);
    assert.doesNotMatch(page, /orgUiVisible && \(\s*<(?:div[^>]*>\s*<)?OrgSwitcher/);
  });
});
