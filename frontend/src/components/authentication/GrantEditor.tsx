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
import type { InstanceRoleValue } from "@/lib/api/oauth";
import { answeredMessage } from "@/lib/api-error";
import { FeaturePermissionTree, type FeaturePermsMap } from "./FeaturePermissionTree";
import { TargetSelector, type InstanceOption, type SiteOption, type TargetType } from "./TargetSelector";
import {
  featurePermsFrom,
  grantFeatures,
  grantIsReadOnly,
  grantUsesFeatures,
  takenTargetIds,
  type GrantChoice,
  type GrantSeed,
} from "./authentication-form";

/** What a save reports while it runs, so a save that fails partway still leaves the lists right. */
export interface GrantSaveProgress {
  /** The backend took a change. */
  changed: () => void;
  /** A picked target of an Add has its grant: a retry does not send it again. */
  targetSaved: (targetId: string) => void;
  /**
   * Some grants of a bulk edit hold the choice now, and a retry cannot give them another one. When
   * the save then fails, the role and the features are locked: the retry completes the same change.
   */
  choiceApplied: () => void;
}

interface GrantEditorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The grant an edit opened for, or the first one of a bulk edit; null for an Add. */
  seed: GrantSeed | null;
  /** How many grants a bulk edit gives one role and feature set; 0 for an Add or a single edit. */
  bulkCount: number;
  /** Who the grant is for: a group claim in the role mapping, a user in user management. */
  description: ReactNode;
  sites: SiteOption[];
  instances: InstanceOption[];
  /** The targets that already hold a grant: an Add does not offer them. */
  granted: { instanceId: string | null; siteId: string | null }[];
  /** Sends the choice. A throw keeps the dialog open with its message. */
  save: (choice: GrantChoice, progress: GrantSaveProgress) => Promise<void>;
  /** Called after every save that changed something, also one that failed partway. */
  onSaved: () => void;
}

/**
 * The grant editor of the role mapping view and of the user access view: target, role and feature
 * set. Its caller mounts it anew per open, so its fields are seeded from the grant it opened for.
 */
export function GrantEditor({
  open,
  onOpenChange,
  seed,
  bulkCount,
  description,
  sites,
  instances,
  granted,
  save,
  onSaved,
}: GrantEditorProps) {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const isBulk = bulkCount > 0;
  const isEditing = !isBulk && seed !== null;
  const [targetType, setTargetType] = useState<TargetType>(() => seed?.targetType ?? "instance");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => (seed && !isBulk ? [seed.targetId] : []));
  const [role, setRole] = useState<InstanceRoleValue>(() => seed?.role ?? "VIEWER");
  const [perms, setPerms] = useState<FeaturePermsMap>(() => featurePermsFrom(seed?.features ?? []));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A bulk edit that failed partway, where the grants already saved cannot take another choice.
  const [choiceLocked, setChoiceLocked] = useState(false);

  const usesPerms = grantUsesFeatures(role);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const toggleTarget = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));

  const handleSave = async () => {
    if (!isBulk && selectedIds.length === 0) {
      setError(targetType === "site" ? t("grant.selectSite") : t("grant.selectInstance"));
      return;
    }
    setSaving(true);
    setError(null);
    let changed = false;
    let applied = false;
    const saved: string[] = [];
    try {
      await save(
        { targetType, targetIds: selectedIds, role, features: grantFeatures(role, perms) },
        {
          changed: () => {
            changed = true;
          },
          targetSaved: (targetId) => {
            saved.push(targetId);
            changed = true;
          },
          choiceApplied: () => {
            applied = true;
          },
        },
      );
    } catch (err) {
      setError(answeredMessage(err, t("grant.saveFailed")));
      // What the backend already took is on the lists at once, also when the dialog is cancelled next.
      if (saved.length > 0) setSelectedIds((ids) => ids.filter((id) => !saved.includes(id)));
      if (applied) setChoiceLocked(true);
      if (changed) onSaved();
      return;
    } finally {
      setSaving(false);
    }
    onSaved();
    onOpenChange(false);
  };

  const roleAndFeatures = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="grant-role">{tc("role")}</Label>
        <Select
          value={role}
          onValueChange={(value) => setRole(value as InstanceRoleValue)}
          disabled={saving || choiceLocked}
        >
          <SelectTrigger id="grant-role">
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
          <p id="grant-features" className="text-sm font-medium leading-none">
            {t("grant.featurePermissions")}
          </p>
          <FeaturePermissionTree
            value={perms}
            onChange={setPerms}
            labelledBy="grant-features"
            disabled={saving || choiceLocked}
            readOnly={grantIsReadOnly(role)}
          />
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isBulk ? t("grant.editBulkTitle", { count: bulkCount }) : isEditing ? t("grant.editTitle") : t("grant.addTitle")}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <FormErrorLine message={error} />
          {choiceLocked && <p className="text-sm text-muted-foreground">{t("grant.partApplied")}</p>}

          {isBulk ? (
            roleAndFeatures
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <TargetSelector
                targetType={targetType}
                onTargetTypeChange={(type) => {
                  setTargetType(type);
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
          <Button type="button" onClick={handleSave} disabled={saving}>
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
