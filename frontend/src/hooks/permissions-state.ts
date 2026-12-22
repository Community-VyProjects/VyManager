/** What `usePermissions` holds: the answer of the last read, and the instance it was asked for. */
export interface PermissionsState {
  /** The instance this answer is for ("" without one); null before the first answer. */
  answeredFor: string | null;
  permissions: Record<string, string>;
  hasActiveSession: boolean;
  instanceId?: string;
  // The backend's own message, or `{ key }` for the built-in fallback translated on render.
  error: string | { key: "fetchFailed" } | null;
}

export const NO_PERMISSIONS: PermissionsState = {
  answeredFor: null,
  permissions: {},
  hasActiveSession: false,
  error: null,
};

/** What the hook answers with for the instance that is active now. */
export interface PermissionsShown {
  permissions: Record<string, string>;
  hasActiveSession: boolean;
  instanceId?: string;
  /** A read for the active instance has not answered yet. */
  isLoading: boolean;
  error: PermissionsState["error"];
}

/**
 * What the hook exposes while `instanceKey` is the active instance. An answer counts only for the
 * instance it was asked for: until the read for a newly active instance answers, there are no
 * permissions, no session and no instance id, so the previous router's grants open nothing.
 */
export function permissionsShown(state: PermissionsState, instanceKey: string): PermissionsShown {
  if (state.answeredFor !== instanceKey) {
    return { permissions: NO_PERMISSIONS.permissions, hasActiveSession: false, isLoading: true, error: null };
  }
  return {
    permissions: state.permissions,
    hasActiveSession: state.hasActiveSession,
    instanceId: state.instanceId,
    isLoading: false,
    error: state.error,
  };
}

/**
 * The state after a read for `instanceKey` failed. The last answer stays only when it was for the
 * same instance; a failure for another instance (or the first read) leaves no permissions, so one
 * router's grants never answer for another.
 */
export function permissionsAfterFailure(
  previous: PermissionsState,
  instanceKey: string,
  error: PermissionsState["error"],
): PermissionsState {
  if (previous.answeredFor === instanceKey) return { ...previous, error };
  return { ...NO_PERMISSIONS, answeredFor: instanceKey, error };
}
