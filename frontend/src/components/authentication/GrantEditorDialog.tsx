"use client";

import { type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { oauthConfigService, type RoleMapping } from "@/lib/api/oauth";
import { GrantEditor, type GrantSaveProgress } from "./GrantEditor";
import type { InstanceOption, SiteOption } from "./TargetSelector";
import { mappingGrantSeed, type GrantChoice } from "./authentication-form";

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
  /** Called after every change to the grants, also the part of a save that failed later. */
  onSaved: () => void;
}

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

/** The grant editor for a group of the role mapping. The view mounts it anew per open. */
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
  const bulk = bulkEdit ?? [];
  const seed = bulk[0] ?? existing;

  const save = async (choice: GrantChoice, progress: GrantSaveProgress) => {
    if (bulk.length > 0) {
      // The same role and features for each selected grant; each keeps its target. An update
      // stores what it is sent, so a retry after a failure sends every grant again with the choice
      // as it is then, and none keeps an earlier one.
      for (const grant of bulk) {
        await oauthConfigService.updateMapping(providerId, grant.id, {
          claimValue,
          instanceRole: choice.role,
          featurePermissions: choice.features,
        });
        progress.changed();
      }
    } else if (existing) {
      const id = choice.targetIds[0];
      await oauthConfigService.updateMapping(providerId, existing.id, {
        claimValue,
        instanceId: choice.targetType === "instance" ? id : null,
        siteId: choice.targetType === "site" ? id : null,
        instanceRole: choice.role,
        featurePermissions: choice.features,
      });
      progress.changed();
    } else {
      // One rule per picked target.
      for (const id of choice.targetIds) {
        await oauthConfigService.createMapping(providerId, {
          claimValue,
          instanceId: choice.targetType === "instance" ? id : null,
          siteId: choice.targetType === "site" ? id : null,
          instanceRole: choice.role,
          featurePermissions: choice.features,
        });
        progress.targetSaved(id);
      }
    }
  };

  return (
    <GrantEditor
      open={open}
      onOpenChange={onOpenChange}
      seed={seed ? mappingGrantSeed(seed) : null}
      bulkCount={bulk.length}
      description={
        bulk.length > 0
          ? t.rich("grant.bulkDescription", { claim: claimValue, strong })
          : t.rich("grant.description", { claim: claimValue, strong })
      }
      sites={sites}
      instances={instances}
      granted={granted}
      save={save}
      onSaved={onSaved}
    />
  );
}
