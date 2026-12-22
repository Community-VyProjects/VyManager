"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import {
  userManagementService,
  UserInstanceAssignment,
  InstanceRole,
  FeaturePermission,
} from "@/lib/api/user-management";
import { answeredMessage } from "@/lib/api-error";
import {
  FeaturePermissionTree,
  FeaturePermsMap,
} from "@/components/authentication/FeaturePermissionTree";
import {
  TargetSelector,
  InstanceOption,
  SiteOption,
  TargetType,
} from "@/components/authentication/TargetSelector";
import { takenTargetIds } from "@/components/authentication/authentication-form";
import { assignmentTargets } from "./user-form";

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

function permsToList(perms: FeaturePermsMap): FeaturePermission[] {
  return Object.entries(perms)
    .filter(([, p]) => p.canEdit || p.canView)
    .map(([feature, p]) => ({ feature: feature as FeaturePermission["feature"], can_edit: p.canEdit, can_view: p.canView }));
}

/** The view mounts this dialog anew per open, so its fields are seeded from the grant it opened for. */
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
  // The grant editor's own words are the role mapping editor's.
  const ta = useTranslations("authentication");
  const tc = useTranslations("common");
  const isBulk = !!bulkEdit && bulkEdit.length > 0;
  const isEditing = !!existing;
  const seed = bulkEdit?.[0] ?? existing;
  const [targetType, setTargetType] = useState<TargetType>(() => (seed?.is_site_grant ? "site" : "instance"));
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    seed && !isBulk ? [seed.is_site_grant ? seed.site_id : seed.instance_id ?? ""] : [],
  );
  const [role, setRole] = useState<InstanceRole>(() => seed?.role ?? InstanceRole.VIEWER);
  const [perms, setPerms] = useState<FeaturePermsMap>(() =>
    Object.fromEntries(
      (seed?.feature_permissions ?? []).map((item) => [item.feature, { canEdit: item.can_edit, canView: item.can_view }]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The backend has no update for a grant: an edit removes the row and creates it again. The rows
  // already removed are remembered, so a retry after a failed create does not remove them twice.
  const [removedIds, setRemovedIds] = useState<string[]>([]);

  const usesPerms = role === InstanceRole.OPERATOR || role === InstanceRole.VIEWER;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const toggleTarget = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const save = async () => {
    if (!isBulk && selectedIds.length === 0) {
      setError(targetType === "site" ? ta("grant.selectSite") : ta("grant.selectInstance"));
      return;
    }
    const feature_permissions = usesPerms ? permsToList(perms) : undefined;

    setSaving(true);
    setError(null);
    const removed = [...removedIds];
    let changed = false;
    try {
      const reassign = async (a: UserInstanceAssignment) => {
        if (!removed.includes(a.id)) {
          await userManagementService.removeAssignment(a.id);
          removed.push(a.id);
          changed = true;
        }
        await userManagementService.assignUser({
          user_id: userId,
          instance_ids: a.is_site_grant ? [] : [a.instance_id!],
          site_ids: a.is_site_grant ? [a.site_id] : [],
          role,
          feature_permissions,
        });
      };

      if (isBulk && bulkEdit) {
        for (const a of bulkEdit) await reassign(a);
      } else if (isEditing && existing) {
        await reassign(existing);
      } else {
        await userManagementService.assignUser({
          user_id: userId,
          instance_ids: targetType === "instance" ? selectedIds : [],
          site_ids: targetType === "site" ? selectedIds : [],
          role,
          feature_permissions,
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, ta("grant.saveFailed")));
      setRemovedIds(removed);
      if (changed) onSaved();
    } finally {
      setSaving(false);
    }
  };

  const roleAndFeatures = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="user-grant-role">{tc("role")}</Label>
        <Select value={role} onValueChange={(v) => setRole(v as InstanceRole)} disabled={saving}>
          <SelectTrigger id="user-grant-role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={InstanceRole.ADMIN}>{ta("grant.roleAdmin")}</SelectItem>
            <SelectItem value={InstanceRole.OPERATOR}>{ta("grant.roleOperator")}</SelectItem>
            <SelectItem value={InstanceRole.VIEWER}>{ta("grant.roleViewer")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {usesPerms && (
        <div className="space-y-1.5">
          <p id="user-grant-features" className="text-sm font-medium leading-none">
            {ta("grant.featurePermissions")}
          </p>
          <FeaturePermissionTree value={perms} onChange={setPerms} labelledBy="user-grant-features" disabled={saving} />
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isBulk ? ta("grant.editBulkTitle", { count: bulkEdit?.length ?? 0 }) : isEditing ? ta("grant.editTitle") : ta("grant.addTitle")}
          </DialogTitle>
          <DialogDescription>{isBulk ? t("grant.bulkDescription") : t("grant.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <FormErrorLine message={error} />

          {isBulk ? (
            roleAndFeatures
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <TargetSelector
                targetType={targetType}
                onTargetTypeChange={(t) => {
                  setTargetType(t);
                  setSelectedIds([]);
                }}
                selectedIds={selectedIds}
                onToggle={toggleTarget}
                sites={sites}
                instances={instances}
                lockedToId={isEditing ? selectedIds[0] : null}
                excludedIds={takenTargetIds(assignmentTargets(granted), targetType)}
                disabled={saving}
              />
              {roleAndFeatures}
            </div>
          )}
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("saving")}
              </>
            ) : isBulk || isEditing ? (
              ta("grant.save")
            ) : (
              ta("grant.addTitle")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
