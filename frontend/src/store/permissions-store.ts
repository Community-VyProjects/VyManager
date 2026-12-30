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
import { Loads } from "@/lib/overlapping-reads";
import { useSessionStore } from "./session-store";

interface PermissionsStore {
  /** The answer of the last read, and the instance it is for. */
  answer: PermissionsState;
  /** A read is running, or a retry is looking for the session before its read. */
  asking: boolean;

  /**
   * Ask for `instanceKey` (the active instance's id, "" without one) as `userId` (the login's user,
   * "" when not known). Every call sends a request, and only the newest one answers.
   */
  read: (instanceKey: string, userId?: string) => Promise<void>;
  /** Ask again after a failed read or an answer without a router session. Nothing while one is asking. */
  retry: () => Promise<void>;
  /** Forget the answer: the app frame is gone, so the next one may belong to another user. */
  reset: () => void;
}

// Only the newest asking may answer: one for an instance that is no longer active, one a page
// opened since has replaced, or one from before a reset, is dropped.
const asks = new Loads();
// The user the kept answer was asked as.
let askedAs = "";

export const usePermissionsStore = create<PermissionsStore>((set, get) => ({
  answer: NO_PERMISSIONS,
  asking: false,

  read: async (instanceKey, userId = "") => {
    const overtaken = asks.begin();
    // Another login in the same frame (a tab that slept through a sign-out): the last user's answer is not its own.
    const otherUser = userId !== "" && askedAs !== "" && userId !== askedAs;
    if (userId !== "") askedAs = userId;
    set(otherUser ? { answer: NO_PERMISSIONS, asking: true } : { asking: true });
    try {
      const response = await userManagementService.getMyPermissions();
      if (overtaken()) return;
      // The backend answers for the router its own session is on. When that is another one than
      // the session held here (another tab connected elsewhere), the answer is kept for the router
      // it is for, so it opens nothing under this one's name, and the session is read again.
      // An answer without a session names no router: it is the answer for the one asked for.
      const answeredFor = (instanceKey !== "" && response.has_active_session && response.instance_id) || instanceKey;
      const elsewhere = answeredFor !== instanceKey;
      set({
        answer: {
          answeredFor,
          permissions: response.permissions,
          hasActiveSession: response.has_active_session,
          instanceId: response.instance_id ?? undefined,
          error: null,
        },
        asking: false,
      });
      if (elsewhere) void useSessionStore.getState().loadSession();
    } catch (err) {
      if (overtaken()) return;
      // The last answer stays only when it was for this instance.
      set((state) => ({
        answer: permissionsAfterFailure(state.answer, instanceKey, answeredMessage(err, "") || { key: "fetchFailed" }),
        asking: false,
      }));
    }
  },

  retry: async () => {
    if (get().asking) return;
    const overtaken = asks.begin();
    set({ asking: true });
    // Without a router session, here or in the backend's last answer, there is nothing to ask for:
    // the session is looked for again first.
    const { answer } = get();
    const answeredWithoutSession = answer.answeredFor !== null && answer.error === null && !answer.hasActiveSession;
    if (!useSessionStore.getState().activeSession || answeredWithoutSession) await useSessionStore.getState().loadSession();
    // A reset ended this retry, or the frame already asked for the session that was found.
    if (overtaken()) return;
    await get().read(useSessionStore.getState().activeSession?.instance_id ?? "");
  },

  reset: () => {
    asks.begin();
    askedAs = "";
    set({ answer: NO_PERMISSIONS, asking: false });
  },
}));
