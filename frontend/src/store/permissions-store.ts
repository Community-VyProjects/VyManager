/**
 * Permissions Store
 *
 * The one answer to "what may this user do on the active router". The app frame asks; every
 * component reads the answer through `usePermissions`, so they all wait, fail and recover together.
 */

import { create } from "zustand";
import { userManagementService } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { NO_PERMISSIONS, permissionsAfterFailure, type PermissionsState } from "@/hooks/permissions-state";
import { useSessionStore } from "./session-store";

interface PermissionsStore {
  /** The answer of the last read, and the instance it was asked for. */
  answer: PermissionsState;
  /** A retry the user asked for is running. */
  retrying: boolean;

  /** Ask for `instanceKey` (the active instance's id, "" without one). A read already running for it is joined. */
  read: (instanceKey: string) => Promise<void>;
  /** Ask again after a failed read or an answer without a router session. */
  retry: () => Promise<void>;
  /** Forget the answer: the app frame is gone, so the next one may belong to another user. */
  reset: () => void;
}

// Only the newest read may answer: one for an instance that is no longer active, or from before a reset, is dropped.
let asked = 0;
let resets = 0;
let running: { instanceKey: string; done: Promise<void> } | null = null;

export const usePermissionsStore = create<PermissionsStore>((set, get) => ({
  answer: NO_PERMISSIONS,
  retrying: false,

  read: (instanceKey) => {
    if (running?.instanceKey === instanceKey) return running.done;
    asked += 1;
    const mine = asked;
    const done = userManagementService
      .getMyPermissions()
      .then(
        (response) => {
          if (mine !== asked) return;
          set({
            answer: {
              answeredFor: instanceKey,
              permissions: response.permissions,
              hasActiveSession: response.has_active_session,
              instanceId: response.instance_id,
              error: null,
            },
          });
        },
        (err: unknown) => {
          if (mine !== asked) return;
          // The last answer stays only when it was for this instance.
          set((state) => ({
            answer: permissionsAfterFailure(state.answer, instanceKey, answeredMessage(err, "") || { key: "fetchFailed" }),
          }));
        },
      )
      .finally(() => {
        if (running?.done === done) running = null;
      });
    running = { instanceKey, done };
    return done;
  },

  retry: async () => {
    if (get().retrying) return;
    set({ retrying: true });
    const before = resets;
    // Without a router session, here or in the backend's last answer, there is nothing to ask for:
    // the session is looked for again first.
    const { answer } = get();
    const answeredWithoutSession = answer.answeredFor !== null && answer.error === null && !answer.hasActiveSession;
    if (!useSessionStore.getState().activeSession || answeredWithoutSession) await useSessionStore.getState().loadSession();
    // A reset meanwhile ended this retry.
    if (resets !== before) return;
    await get().read(useSessionStore.getState().activeSession?.instance_id ?? "");
    if (resets === before) set({ retrying: false });
  },

  reset: () => {
    asked += 1;
    resets += 1;
    running = null;
    set({ answer: NO_PERMISSIONS, retrying: false });
  },
}));
