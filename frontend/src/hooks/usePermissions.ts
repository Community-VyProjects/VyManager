"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useSessionStore } from "@/store/session-store";
import { userManagementService, FeatureGroup, PermissionLevel } from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";

interface PermissionsState {
  /** The instance this answer is for ("" without one); null before the first answer. */
  answeredFor: string | null;
  permissions: Record<string, string>;
  hasActiveSession: boolean;
  instanceId?: string;
  // The backend's own message, or `{ key }` for the built-in fallback translated on render.
  error: string | { key: "fetchFailed" } | null;
}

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
  const [state, setState] = useState<PermissionsState>({
    answeredFor: null,
    permissions: {},
    hasActiveSession: false,
    error: null,
  });

  // Read when the component mounts and again when the active instance changes.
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
        // The permissions of the last answer stay; only the failure is added.
        setState((previous) => ({
          ...previous,
          answeredFor: instanceKey,
          error: answeredMessage(err, "") || { key: "fetchFailed" },
        }));
      });
    return () => {
      stale = true;
    };
  }, [instanceKey]);

  const isLoading = state.answeredFor !== instanceKey;
  const error = isLoading ? null : state.error;

  /**
   * Check if user has a specific permission level for a feature
   */
  const hasPermission = (
    feature: FeatureGroup,
    requiredLevel: PermissionLevel
  ): boolean => {
    const userLevel = state.permissions[feature];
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
    const level = state.permissions[feature];
    return (level as PermissionLevel) || PermissionLevel.NONE;
  };

  return {
    permissions: state.permissions,
    hasActiveSession: state.hasActiveSession,
    instanceId: state.instanceId,
    isLoading,
    error: error !== null && typeof error === "object" ? t(`permissions.${error.key}`) : error,
    hasPermission,
    canRead,
    canWrite,
    getPermissionLevel,
  };
}
