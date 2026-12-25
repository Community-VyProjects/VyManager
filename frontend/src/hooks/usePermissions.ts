"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useSessionStore } from "@/store/session-store";
import { userManagementService, FeatureGroup, PermissionLevel } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import { NO_PERMISSIONS, permissionsAfterFailure, permissionsShown, type PermissionsState } from "./permissions-state";

/**
 * usePermissions Hook
 *
 * Fetches and manages the current user's permissions for their active instance.
 * Automatically refetches when the active instance changes.
 *
 * @example
 * const { hasPermission, canRead, canWrite, isLoading } = usePermissions();
 *
 * if (canWrite(FeatureGroup.FIREWALL_GROUPS)) {
 *   // Show edit button
 * }
 *
 * if (canRead(FeatureGroup.FIREWALL_POLICIES)) {
 *   // Show navigation item
 * }
 */
export function usePermissions() {
  const t = useTranslations("miscLib");
  const { activeSession } = useSessionStore();
  const instanceKey = activeSession?.instance_id ?? "";
  const [state, setState] = useState<PermissionsState>(NO_PERMISSIONS);
  // Bumped by `retry`, so a failed read is asked again without a page reload.
  const [attempt, setAttempt] = useState(0);

  // Read when the component mounts, when the active instance changes, and on a retry.
  useEffect(() => {
    let stale = false;
    userManagementService
      .getMyPermissions()
      .then((response) => {
        if (stale) return;
        setState({
          answeredFor: instanceKey,
          permissions: response.permissions,
          hasActiveSession: response.has_active_session,
          instanceId: response.instance_id,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (stale) return;
        // The last answer stays only when it was for this instance.
        setState((previous) =>
          permissionsAfterFailure(previous, instanceKey, answeredMessage(err, "") || { key: "fetchFailed" }),
        );
      });
    return () => {
      stale = true;
    };
  }, [instanceKey, attempt]);

  // An answer for another instance than the active one counts for nothing.
  const shown = permissionsShown(state, instanceKey);
  const { isLoading, error } = shown;

  /**
   * Check if user has a specific permission level for a feature
   */
  const hasPermission = (
    feature: FeatureGroup,
    requiredLevel: PermissionLevel
  ): boolean => {
    const userLevel = shown.permissions[feature];
    if (!userLevel) return false;

    // WRITE includes READ
    if (requiredLevel === PermissionLevel.READ) {
      return (
        userLevel === PermissionLevel.READ ||
        userLevel === PermissionLevel.WRITE
      );
    }

    if (requiredLevel === PermissionLevel.WRITE) {
      return userLevel === PermissionLevel.WRITE;
    }

    return false;
  };

  /**
   * Check if user can read a feature (READ or WRITE permission)
   */
  const canRead = (feature: FeatureGroup): boolean => {
    return hasPermission(feature, PermissionLevel.READ);
  };

  /**
   * Check if user can write to a feature (WRITE permission)
   */
  const canWrite = (feature: FeatureGroup): boolean => {
    return hasPermission(feature, PermissionLevel.WRITE);
  };

  /**
   * Get the raw permission level for a feature
   */
  const getPermissionLevel = (feature: FeatureGroup): PermissionLevel => {
    const level = shown.permissions[feature];
    return (level as PermissionLevel) || PermissionLevel.NONE;
  };

  /** Ask again after a failed read. Until the answer, the hook waits as it does for a first read. */
  const retry = () => {
    setState(NO_PERMISSIONS);
    setAttempt((count) => count + 1);
  };

  return {
    permissions: shown.permissions,
    hasActiveSession: shown.hasActiveSession,
    instanceId: shown.instanceId,
    isLoading,
    error: error !== null && typeof error === "object" ? t(`permissions.${error.key}`) : error,
    hasPermission,
    canRead,
    canWrite,
    getPermissionLevel,
    retry,
  };
}
