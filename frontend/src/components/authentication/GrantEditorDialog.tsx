"use client";

import { useState, type ReactNode } from "react";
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
  oauthConfigService,
  RoleMapping,
  InstanceRoleValue,
} from "@/lib/api/oauth";
import { answeredMessage } from "@/lib/api-error";
import { FeaturePermissionTree, type FeaturePermsMap } from "./FeaturePermissionTree";
import {
  TargetSelector,
  InstanceOption,
  SiteOption,
  TargetType,
} from "./TargetSelector";
import { takenTargetIds } from "./authentication-form";

export type { InstanceOption, SiteOption };

interface GrantEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providerId: string;
  claimValue: string;
  /** When set, edit this single grant; otherwise add (multi-target). */
  existing: RoleMapping | null;
  /** When set, apply one role/feature set to all of these existing grants. */
  bulkEdit?: RoleMapping[] | null;
  sites: SiteOption[];
  instances: InstanceOption[];
  /** The group's grants: an Add does not offer a target that already has one. */
  granted: RoleMapping[];
  onSaved: () => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

/** The view mounts this dialog anew per open, so its fields are seeded from the grant it opened for. */
export function GrantEditorDialog({
  open,
  onOpenChange,
  providerId,
  claimValue,
  existing,
  bulkEdit,
  sites,
  instances,
  granted,
  onSaved,
}: GrantEditorDialogProps) {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const isBulk = !!bulkEdit && bulkEdit.length > 0;
  const isEditing = !!existing;
  const seed = bulkEdit?.[0] ?? existing;
  const [targetType, setTargetType] = useState<TargetType>(() => (seed?.siteId ? "site" : "instance"));
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    seed && !isBulk ? [seed.siteId ?? seed.instanceId ?? ""] : [],
  );
  const [role, setRole] = useState<InstanceRoleValue>(() => seed?.instanceRole ?? "VIEWER");
  const [perms, setPerms] = useState<FeaturePermsMap>(() =>
    Object.fromEntries(
      (seed?.featurePermissions ?? []).map((item) => [item.feature, { canEdit: item.canEdit, canView: item.canView }]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usesPerms = role === "OPERATOR" || role === "VIEWER";

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const toggleTarget = (id: string) =>
    setSelectedIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    );

  const save = async () => {
    if (!isBulk && selectedIds.length === 0) {
      setError(targetType === "site" ? t("grant.selectSite") : t("grant.selectInstance"));
      return;
    }
    const featurePermissions = usesPerms
      ? Object.entries(perms)
          .filter(([, p]) => p.canEdit || p.canView)
          .map(([feature, p]) => ({ feature, canEdit: p.canEdit, canView: p.canView }))
      : null;

    setSaving(true);
    setError(null);
    // The targets this save already created: a retry after a part failure must not send them again.
    const created: string[] = [];
    try {
      if (isBulk && bulkEdit) {
        // Apply the same role/features to each selected grant; keep its target.
        for (const g of bulkEdit) {
          await oauthConfigService.updateMapping(providerId, g.id, {
            claimValue,
            instanceRole: role,
            featurePermissions,
          });
        }
      } else if (isEditing && existing) {
        const id = selectedIds[0];
        await oauthConfigService.updateMapping(providerId, existing.id, {
          claimValue,
          instanceId: targetType === "instance" ? id : null,
          siteId: targetType === "site" ? id : null,
          instanceRole: role,
          featurePermissions,
        });
      } else {
        // One row per selected target.
        for (const id of selectedIds) {
          await oauthConfigService.createMapping(providerId, {
            claimValue,
            instanceId: targetType === "instance" ? id : null,
            siteId: targetType === "site" ? id : null,
            instanceRole: role,
            featurePermissions,
          });
          created.push(id);
        }
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, t("grant.saveFailed")));
      if (created.length > 0) {
        setSelectedIds((ids) => ids.filter((id) => !created.includes(id)));
        onSaved();
      }
    } finally {
      setSaving(false);
    }
  };

  const roleAndFeatures = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="mapping-grant-role">{tc("role")}</Label>
        <Select value={role} onValueChange={(v) => setRole(v as InstanceRoleValue)} disabled={saving}>
          <SelectTrigger id="mapping-grant-role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ADMIN">{t("grant.roleAdmin")}</SelectItem>
            <SelectItem value="OPERATOR">{t("grant.roleOperator")}</SelectItem>
            <SelectItem value="VIEWER">{t("grant.roleViewer")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {usesPerms && (
        <div className="space-y-1.5">
          <p id="mapping-grant-features" className="text-sm font-medium leading-none">
            {t("grant.featurePermissions")}
          </p>
          <FeaturePermissionTree value={perms} onChange={setPerms} labelledBy="mapping-grant-features" disabled={saving} />
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isBulk ? t("grant.editBulkTitle", { count: bulkEdit?.length ?? 0 }) : isEditing ? t("grant.editTitle") : t("grant.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isBulk
              ? t.rich("grant.bulkDescription", { claim: claimValue, strong })
              : t.rich("grant.description", { claim: claimValue, strong })}
          </DialogDescription>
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
                excludedIds={takenTargetIds(granted, targetType)}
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
              t("grant.save")
            ) : (
              t("grant.addTitle")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
