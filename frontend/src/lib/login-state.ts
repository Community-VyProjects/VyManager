import { useOrgStore } from "@/store/org-store";
import { useSessionStore } from "@/store/session-store";

/** The login is gone: the next one starts without its router session and organizations. */
export function forgetLogin(): void {
  useSessionStore.getState().reset();
  useOrgStore.getState().reset();
}

/** Another user's login took the place of this one under an open page: it is read again as theirs. */
export function readOtherLogin(): void {
  forgetLogin();
  void useSessionStore.getState().loadSession();
  void useOrgStore.getState().loadOrganizations();
}
