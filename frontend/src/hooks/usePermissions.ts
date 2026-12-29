"use client";

import { useTranslations } from "next-intl";
import { useSessionStore } from "@/store/session-store";
import { usePermissionsStore } from "@/store/permissions-store";
import { FeatureGroup, PermissionLevel } from "@/lib/api/user-management";
import { permissionsShown } from "./permissions-state";

/**
 * usePermissions Hook
 *
 * The current user's permissions on the active instance, from the one answer the permissions
 * store holds. The hook asks for nothing itself: the app frame does, once for every component.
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
  const instanceKey = useSessionStore((state) => state.activeSession?.instance_id ?? "");
  const answer = usePermissionsStore((state) => state.answer);
  const retry = usePermissionsStore((state) => state.retry);
  const isRetrying = usePermissionsStore((state) => state.retrying);

  // An answer for another instance than the active one counts for nothing.
  const shown = permissionsShown(answer, instanceKey);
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
    isRetrying,
  };
}
