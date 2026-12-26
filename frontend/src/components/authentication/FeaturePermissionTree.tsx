"use client";

import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronRight, Search } from "lucide-react";
import {
  getFlatFeatureCategories,
  getFeatureAndDescendants,
} from "@/lib/feature-permissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { allowTicked, grantOffersFeature, presetFeaturePerms, viewTicked } from "./authentication-form";

const FLAT_CATEGORIES = getFlatFeatureCategories();

// Category names come from lib/feature-permissions; map them to message keys for display.
const CATEGORY_KEYS: Record<string, "categories.vyosConfiguration" | "categories.systemGeneral"> = {
  "VyOS Configuration": "categories.vyosConfiguration",
  "System & General": "categories.systemGeneral",
};

export type FeaturePermsMap = Record<string, { canEdit: boolean; canView: boolean }>;

interface FeaturePermissionTreeProps {
  value: FeaturePermsMap;
  onChange: (next: FeaturePermsMap) => void;
  /** The id of the text that names this picker in the dialog. */
  labelledBy: string;
  /**
   * The choice may not change: the dialog is saving, or part of it is already applied. It locks
   * every control that changes the value (the checkboxes and the presets). The filter and the
   * category triggers change nothing and stay usable; while saving the caller's `fieldset` locks
   * those as well.
   */
  disabled?: boolean;
  /**
   * The grant's role is read-only: the tree offers view alone, so neither the edit column, the
   * "all edit" preset nor an "Allow" feature. What was ticked under another role stays in `value`
   * and comes back with that role; `grantFeatures` decides what a save sends.
   */
  readOnly?: boolean;
}

/**
 * Compact feature-permission picker: quick presets (all view / all edit /
 * clear), a search filter, and a collapsible category tree (view/edit, or a
 * single "Allow" for binary features). Checking a parent cascades to children.
 * For a read-only role it offers view alone.
 * Shared by the SSO and user-access grant editors.
 */
export function FeaturePermissionTree({
  value,
  onChange,
  labelledBy,
  disabled = false,
  readOnly = false,
}: FeaturePermissionTreeProps) {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const featureName = (f: FeatureGroup) => t(`features.${f}` as const);
  const categoryName = (name: string) => (CATEGORY_KEYS[name] ? t(CATEGORY_KEYS[name]) : name);
  const [openCats, setOpenCats] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();

  const filtered = useMemo(
    () =>
      FLAT_CATEGORIES.map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (i) =>
            grantOffersFeature(i.feature, readOnly) &&
            (!q || t(`features.${i.feature}` as const).toLowerCase().includes(q))
        ),
      })).filter((cat) => cat.items.length > 0),
    [q, t, readOnly]
  );

  const applyAll = (mode: "view" | "edit" | "clear") => onChange(mode === "clear" ? {} : presetFeaturePerms(mode));

  const togglePerm = (feature: string, key: "canEdit" | "canView") => {
    // What the box shows is what a click turns over.
    const shown = key === "canView" ? viewTicked(value[feature], readOnly) : value[feature]?.canEdit ?? false;
    const newVal = !shown;
    const next: FeaturePermsMap = { ...value };
    for (const f of getFeatureAndDescendants(feature as FeatureGroup)) {
      const cur = next[f] ?? { canEdit: false, canView: false };
      const updated = { ...cur, [key]: newVal };
      if (key === "canEdit" && newVal) updated.canView = true;
      if (key === "canView" && !newVal) updated.canEdit = false;
      next[f] = updated;
    }
    onChange(next);
  };

  const toggleBinary = (feature: string) => {
    const allowed = allowTicked(value[feature]);
    onChange({
      ...value,
      [feature]: allowed
        ? { canEdit: false, canView: false }
        : { canEdit: true, canView: true },
    });
  };

  return (
    <div className="space-y-2" role="group" aria-labelledby={labelledBy}>
      <div className="flex items-center gap-2">
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => applyAll("view")} disabled={disabled}>
            {t("tree.allView")}
          </Button>
          {!readOnly && (
            <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => applyAll("edit")} disabled={disabled}>
              {t("tree.allEdit")}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => applyAll("clear")} disabled={disabled}>
            {tc("clear")}
          </Button>
        </div>
        <div className="relative flex-1">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("tree.filterPlaceholder")}
            placeholder={t("tree.filterPlaceholder")}
            className="h-7 pl-7 text-xs"
          />
        </div>
      </div>

      <div className="rounded-lg border border-border divide-y divide-border max-h-72 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">{t("tree.noMatches")}</p>
        ) : (
          filtered.map((cat) => {
            const isOpen = q !== "" || openCats.includes(cat.name);
            return (
              <Collapsible
                key={cat.name}
                open={isOpen}
                onOpenChange={(o) =>
                  setOpenCats((c) => (o ? [...c, cat.name] : c.filter((n) => n !== cat.name)))
                }
              >
                <CollapsibleTrigger className="flex items-center gap-2 w-full px-3 py-2 text-sm font-medium hover:bg-muted/50">
                  <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                  {categoryName(cat.name)}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  {cat.items.map((item) => {
                    const key = item.feature as string;
                    const p = value[key] ?? { canEdit: false, canView: false };
                    const feature = featureName(item.feature);
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between py-1.5 text-sm border-t border-border/50"
                        style={{ paddingLeft: `${28 + (q ? 0 : item.depth * 16)}px`, paddingRight: "12px" }}
                      >
                        <span className="text-foreground">{feature}</span>
                        {item.binary ? (
                          <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground">
                            <Checkbox
                              checked={allowTicked(p)}
                              onCheckedChange={() => toggleBinary(key)}
                              disabled={disabled}
                              aria-label={t("tree.allowNamed", { feature })}
                            />
                            {t("tree.allow")}
                          </label>
                        ) : (
                          <div className="flex items-center gap-4">
                            <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground">
                              <Checkbox
                                checked={viewTicked(p, readOnly)}
                                onCheckedChange={() => togglePerm(key, "canView")}
                                disabled={disabled}
                                aria-label={t("tree.viewNamed", { feature })}
                              />
                              {t("tree.view")}
                            </label>
                            {!readOnly && (
                              <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground">
                                <Checkbox
                                  checked={p.canEdit}
                                  onCheckedChange={() => togglePerm(key, "canEdit")}
                                  disabled={disabled}
                                  aria-label={t("tree.editNamed", { feature })}
                                />
                                {tc("edit")}
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            );
          })
        )}
      </div>
    </div>
  );
}
