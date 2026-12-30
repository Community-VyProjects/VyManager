import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { getActiveOrgId } from "@/lib/api/org-context";
import { sessionService, type ActiveSession, type OrganizationMembership } from "@/lib/api/session";
import { useOrgStore } from "@/store/org-store";
import { useSessionStore } from "@/store/session-store";
import { forgetLogin, readOtherLogin } from "./login-state";

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
const session = (instance_id: string) => ({ instance_id }) as ActiveSession;
const organizations = (id: string) => ({ organizations: [{ id } as OrganizationMembership], org_ui_visible: true });
const kept = () => {
  const { activeSession, appliance, isLoading } = useSessionStore.getState();
  const { organizations: known, activeOrgId, loaded } = useOrgStore.getState();
  return { on: activeSession?.instance_id ?? null, appliance, isLoading, organizations: known.map(({ id }) => id), activeOrgId, asked: getActiveOrgId(), loaded };
};
const NOTHING = { on: null, appliance: false, isLoading: false, organizations: [], activeOrgId: null, asked: null, loaded: false };

describe("the end of a login", () => {
  beforeEach(async () => {
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as Awaited<ReturnType<typeof sessionService.getOnboardingStatus>>;
    sessionService.getCurrentSession = async () => session("first");
    sessionService.listOrganizations = async () => organizations("first") as Awaited<ReturnType<typeof sessionService.listOrganizations>>;
    await useSessionStore.getState().loadSession();
    await useOrgStore.getState().loadOrganizations();
    assert.equal(kept().on, "first");
    assert.equal(kept().asked, "first");
  });

  it("leaves nothing for the next login, also when its reads fail", async () => {
    forgetLogin();
    assert.deepEqual(kept(), NOTHING);
    sessionService.getCurrentSession = async () => { throw { message: "x", status: 502 }; };
    sessionService.listOrganizations = async () => { throw { message: "x", status: 502 }; };
    await useSessionStore.getState().loadSession();
    await useOrgStore.getState().loadOrganizations();
    assert.deepEqual(kept(), { ...NOTHING, loaded: true });
  });

  it("drops the reads begun before it", async () => {
    const answer: (() => void)[] = [];
    sessionService.getCurrentSession = () => new Promise((resolve) => { answer.push(() => resolve(session("late"))); });
    sessionService.listOrganizations = () => new Promise((resolve) => { answer.push(() => resolve(organizations("late") as Awaited<ReturnType<typeof sessionService.listOrganizations>>)); });
    const reads = [useSessionStore.getState().loadSession(), useOrgStore.getState().loadOrganizations()];
    forgetLogin();
    answer.forEach((run) => run());
    await Promise.all(reads);
    assert.deepEqual(kept(), NOTHING);
  });

  it("is read again as the other user's when one signed in under an open page", async () => {
    sessionService.getCurrentSession = async () => session("second");
    sessionService.listOrganizations = async () => organizations("second") as Awaited<ReturnType<typeof sessionService.listOrganizations>>;
    // Also when the first user's own read had not answered yet: the page waits for one to.
    useOrgStore.setState({ loaded: false });
    readOtherLogin();
    // Still loading, so the frame does not take "no session yet" for "no session" (AppLayout).
    assert.deepEqual([kept().on, kept().isLoading], [null, true]);
    await settled();
    assert.deepEqual([kept().on, kept().asked, kept().loaded], ["second", "second", true]);
    const frame = readFileSync("src/components/layout/AppLayout.tsx", "utf8");
    assert.match(frame, /if \(\s*!isChecking &&\s*!isLoading &&\s*!allowWithoutInstance &&\s*shouldRedirectToSites\(appliance, !!activeSession\)\s*\) \{\s*router\.push\("\/sites"\);/);
  });
});
