"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import {
  userManagementService,
  type FeaturePermission,
  type InstanceRole,
  type UserInstanceAssignment,
} from "@/lib/api/user-management";
import { GrantEditor, type GrantSaveProgress } from "@/components/authentication/GrantEditor";
import type { InstanceOption, SiteOption } from "@/components/authentication/TargetSelector";
import type { GrantChoice } from "@/components/authentication/authentication-form";
import { assignmentGrantSeed, assignmentTargets } from "./user-form";

interface UserGrantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  /** Edit this single grant; otherwise add (multi-target). */
  existing: UserInstanceAssignment | null;
  /** Apply one role/feature set to all of these existing grants. */
  bulkEdit?: UserInstanceAssignment[] | null;
  sites: SiteOption[];
  instances: InstanceOption[];
  /** The user's grants: an Add does not offer a target that already has one. */
  granted: UserInstanceAssignment[];
  /** Called after every change to the grants, also the part of a save that failed later. */
  onSaved: () => void;
}

/** The grant editor for a user's access. The view mounts it anew per open. */
export function UserGrantDialog({
  open,
  onOpenChange,
  userId,
  existing,
  bulkEdit,
  sites,
  instances,
  granted,
  onSaved,
}: UserGrantDialogProps) {
  const t = useTranslations("userManagement");
  const bulk = bulkEdit ?? [];
  const seed = bulk[0] ?? existing;
  // The backend has no update for a grant: an edit removes the row and creates it again. The rows
  // already removed are remembered, so a retry after a failed create does not remove them twice.
  const removedIds = useRef<string[]>([]);

  const save = async (choice: GrantChoice, progress: GrantSaveProgress) => {
    const role = choice.role as InstanceRole;
    const feature_permissions = choice.features.map((item) => ({
      feature: item.feature as FeaturePermission["feature"],
      can_edit: item.canEdit,
      can_view: item.canView,
    }));

    const reassign = async (grant: UserInstanceAssignment) => {
      if (!removedIds.current.includes(grant.id)) {
        await userManagementService.removeAssignment(grant.id);
        removedIds.current.push(grant.id);
        progress.changed();
      }
      await userManagementService.assignUser({
        user_id: userId,
        instance_ids: grant.is_site_grant || !grant.instance_id ? [] : [grant.instance_id],
        site_ids: grant.is_site_grant ? [grant.site_id] : [],
        role,
        feature_permissions,
      });
      progress.changed();
    };

    if (bulk.length > 0) {
      for (const grant of bulk) await reassign(grant);
    } else if (existing) {
      await reassign(existing);
    } else {
      await userManagementService.assignUser({
        user_id: userId,
        instance_ids: choice.targetType === "instance" ? choice.targetIds : [],
        site_ids: choice.targetType === "site" ? choice.targetIds : [],
        role,
        feature_permissions,
      });
      progress.changed();
    }
  };

  return (
    <GrantEditor
      open={open}
      onOpenChange={onOpenChange}
      seed={seed ? assignmentGrantSeed(seed) : null}
      bulkCount={bulk.length}
      description={bulk.length > 0 ? t("grant.bulkDescription") : t("grant.description")}
      sites={sites}
      instances={instances}
      granted={assignmentTargets(granted)}
      save={save}
      onSaved={onSaved}
    />
  );
}
