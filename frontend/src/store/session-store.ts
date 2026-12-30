/**
 * Session Store - Zustand State Management
 *
 * Manages the user's active VyOS instance session across the application.
 * Provides methods to connect, disconnect, and track the current session.
 */

import { create } from "zustand";
import { ActiveSession, sessionService } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { ApiError } from "@/lib/types/api";
import { isApplianceMode } from "@/lib/appliance";
import { Answers, type AnswerRead } from "@/lib/overlapping-reads";

interface SessionState {
  // Current active session (null if not connected)
  activeSession: ActiveSession | null;

  // Loading state
  isLoading: boolean;

  // What the backend itself said about a failed call, else null and `errorKey` is set.
  error: string | null;

  // `miscLib` message key for a failure the backend gave no text for.
  errorKey: SessionErrorKey | null;

  appliance: boolean;

  // Actions
  loadSession: () => Promise<void>;
  connectToInstance: (instanceId: string) => Promise<void>;
  connectLocal: () => Promise<void>;
  disconnectFromInstance: () => Promise<void>;
  clearError: () => void;
}

export type SessionErrorKey =
  | "session.connectRouterFailed"
  | "session.loadFailed"
  | "session.connectInstanceFailed"
  | "session.disconnectFailed";

/** The backend's own text, otherwise the key of the text to show. */
function sessionError(error: unknown, key: SessionErrorKey) {
  const said = answeredMessage(error, "") || null;
  return { error: said, errorKey: said ? null : key };
}

function apiStatus(error: unknown): number | undefined {
  return (error as ApiError).status;
}

// The session is read by several parts of the frame at once, and changed by connecting: an answer
// from before a newer one, or from before the router was changed, is dropped.
const answers = new Answers();

export const useSessionStore = create<SessionState>((set, get) => ({
  activeSession: null,
  isLoading: false,
  error: null,
  errorKey: null,
  appliance: false,

  /**
   * Load the current active session from the backend.
   * Onboarding-status and current session are independent: a status failure
   * must not skip VPS session load. Appliance auto-connect uses connect-local
   * (404 means not appliance).
   */
  loadSession: async () => {
    const read = answers.begin();
    set({ isLoading: true, error: null, errorKey: null });
    const [statusResult, sessionResult] = await Promise.allSettled([
      sessionService.getOnboardingStatus(),
      sessionService.getCurrentSession(),
    ]);

    let appliance =
      statusResult.status === "fulfilled" && isApplianceMode(statusResult.value);
    let session =
      sessionResult.status === "fulfilled" ? sessionResult.value : null;
    let failure = sessionResult.status === "rejected" ? sessionResult.reason : null;

    const statusFailed = statusResult.status === "rejected";
    // Without an answer about the mode, a known session keeps the mode it came with.
    let modeKnown = !statusFailed;
    if (!session && (appliance || statusFailed)) {
      try {
        await sessionService.connectLocal();
        session = await sessionService.getCurrentSession();
        failure = null;
        appliance = true;
      } catch (error) {
        const notAppliance = apiStatus(error) === 404 && !appliance;
        modeKnown ||= notAppliance;
        const keepsKnown = !modeKnown && failure !== null && get().activeSession !== null;
        if (!notAppliance && !keepsKnown) {
          if (read.overtaken()) return;
          set({
            activeSession: null,
            isLoading: false,
            ...sessionError(error, "session.connectRouterFailed"),
            appliance: true,
          });
          return;
        }
      }
    }

    // Not knowing the session is not the answer that there is none.
    if (failure !== null) {
      if (read.overtaken()) return;
      set({ ...sessionError(failure, "session.loadFailed"), isLoading: false, ...(modeKnown && { appliance }) });
      return;
    }
    if (!read.answered()) return;
    set({ activeSession: session, isLoading: false, appliance, error: null, errorKey: null });
  },

  /**
   * Connect to a VyOS instance
   */
  connectToInstance: async (instanceId: string) => {
    set({ isLoading: true, error: null, errorKey: null });
    let read: AnswerRead | null = null;
    try {
      await sessionService.connect(instanceId);
      answers.supersede();
      read = answers.begin();
      const session = await sessionService.getCurrentSession();
      if (!read.answered()) return;
      set({ activeSession: session, isLoading: false });
    } catch (error) {
      // Connected, and a session read since has said to what.
      if (read?.overtaken()) return;
      set({
        ...sessionError(error, "session.connectInstanceFailed"),
        isLoading: false,
      });
      throw error;
    }
  },

  connectLocal: async () => {
    set({ isLoading: true, error: null, errorKey: null });
    let read: AnswerRead | null = null;
    try {
      await sessionService.connectLocal();
      answers.supersede();
      read = answers.begin();
      const session = await sessionService.getCurrentSession();
      if (!read.answered()) return;
      set({ activeSession: session, isLoading: false, appliance: true });
    } catch (error) {
      // Connected, and a session read since has said to what.
      if (read?.overtaken()) return;
      set({
        ...sessionError(error, "session.connectRouterFailed"),
        isLoading: false,
      });
      throw error;
    }
  },

  /**
   * Disconnect from the current instance
   */
  disconnectFromInstance: async () => {
    set({ isLoading: true, error: null, errorKey: null });
    try {
      await sessionService.disconnect();
      answers.supersede();
      set({ activeSession: null, isLoading: false });
    } catch (error) {
      set({
        ...sessionError(error, "session.disconnectFailed"),
        isLoading: false,
      });
      throw error;
    }
  },

  /**
   * Clear error state
   */
  clearError: () => {
    set({ error: null, errorKey: null });
  },
}));
