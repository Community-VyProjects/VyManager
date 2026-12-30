"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Filter, Pencil } from "lucide-react";
import { mplsService, type MplsLdpConfig, type MplsLdpFilter, type MplsRanges } from "@/lib/api/mpls";
import {
  FAMILY_LABELS,
  MPLS_FAMILIES,
  mplsLdpFiltersDraft,
  mplsLdpFiltersProblem,
  mplsLdpFiltersSaveOps,
  normalizeLdpFiltersDraft,
  type MplsFamily,
  type MplsFilterDraft,
  type MplsLdpFiltersDraft,
  type MplsLdpFiltersProblem,
} from "@/lib/api/mpls-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { MplsEditFooter } from "./MplsFields";

/** Access-list names offered per family (`policy access-list` / `access-list6`). */
export type MplsAccessListNames = Record<MplsFamily, string[]>;

interface Props {
  ldp: MplsLdpConfig;
  ranges: MplsRanges;
  /** Names the pickers offer, loaded once by the page. */
  accessLists: MplsAccessListNames;
  hasWrite: boolean;
  /** A page-wide save or reload is running. */
  busy: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: () => void;
}

const TITLE = "text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-2";
const LISTS = ["filter_access_list", "neighbor_access_list"] as const;
const LIST_LABELS = { filter_access_list: "filters.filterAccessList", neighbor_access_list: "filters.neighborAccessList" } as const;

/** LDP allocation, export and import access lists, edited inline. */
export function MplsLdpFiltersSection({ ldp, ranges, accessLists, hasWrite, busy, onSavingChange, onSaved }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<MplsLdpFiltersDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = draft ? mplsLdpFiltersProblem(ldp, draft, ranges) : null;
  const hasChanges = draft ? mplsLdpFiltersSaveOps(ldp, normalizeLdpFiltersDraft(draft)).length > 0 : false;

  /** One access-list picker: none clears the leaf. */
  const aclField = (id: string, label: string, family: MplsFamily, value: string, onChange: (value: string) => void) => (
    <div key={id} className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NamedListSelect id={id} value={value} names={accessLists[family]} onValueChange={onChange} disabled={saving} />
    </div>
  );

  const listLabel = (family: MplsFamily, list: (typeof LISTS)[number]) =>
    t(LIST_LABELS[list], { family: FAMILY_LABELS[family] });
  const allocationLabel = (family: MplsFamily) =>
    family === "ipv4" ? t("filters.ipv4AccessList") : t("filters.ipv6AccessList");
  /** The card and the label of each list a problem names. */
  const problemLabels: Record<MplsLdpFiltersProblem["problem"], [card: string, label: string]> = {
    allocationIpv4Range: [t("filters.allocation"), allocationLabel("ipv4")],
    allocationIpv6Range: [t("filters.allocation"), allocationLabel("ipv6")],
    exportIpv4FilterRange: [t("filters.export"), listLabel("ipv4", "filter_access_list")],
    exportIpv4NeighborRange: [t("filters.export"), listLabel("ipv4", "neighbor_access_list")],
    exportIpv6FilterRange: [t("filters.export"), listLabel("ipv6", "filter_access_list")],
    exportIpv6NeighborRange: [t("filters.export"), listLabel("ipv6", "neighbor_access_list")],
    importIpv4FilterRange: [t("filters.import"), listLabel("ipv4", "filter_access_list")],
    importIpv4NeighborRange: [t("filters.import"), listLabel("ipv4", "neighbor_access_list")],
    importIpv6FilterRange: [t("filters.import"), listLabel("ipv6", "filter_access_list")],
    importIpv6NeighborRange: [t("filters.import"), listLabel("ipv6", "neighbor_access_list")],
  };
  /** A list is named with its card, which its own label does not name. */
  const problemText = ({ problem, params }: MplsLdpFiltersProblem) => {
    const [section, field] = problemLabels[problem];
    return tc("rowError", { name: section, error: tc("rangeError", { field, ...params }) });
  };

  const update = (fn: (prev: MplsLdpFiltersDraft) => MplsLdpFiltersDraft) => {
    setDraft((prev) => (prev ? fn(prev) : prev));
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || problem || !hasChanges) return;
    setSaving(true);
    onSavingChange(true);
    setError(null);
    try {
      await mplsService.saveLdpFilters(ldp, normalizeLdpFiltersDraft(draft));
      setDraft(null);
      onSaved();
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveLdpFilters")));
    } finally {
      setSaving(false);
      onSavingChange(false);
    }
  };

  const shown = (value: string | null) =>
    value ?? <span className="font-sans font-normal text-muted-foreground">{tc("none")}</span>;

  const listFields = (
    section: "export" | "import",
    family: MplsFamily,
    values: MplsFilterDraft,
    onChange: (list: (typeof LISTS)[number], value: string) => void,
  ) =>
    LISTS.map((list) =>
      aclField(
        `${section}-${family}-${list}`,
        listLabel(family, list),
        family,
        values[list],
        (value) => onChange(list, value),
      ),
    );

  const listRows = (family: MplsFamily, filter: MplsLdpFilter) =>
    LISTS.map((list) => (
      <div key={list} className="contents">
        <dt className="text-muted-foreground">{listLabel(family, list)}</dt>
        <dd className="font-mono font-medium">{shown(filter[list])}</dd>
      </div>
    ));

  const exportFilter = (family: MplsFamily) =>
    family === "ipv4" ? ldp.export.ipv4_export_filter : ldp.export.ipv6_export_filter;
  const explicitNull = (family: MplsFamily) =>
    family === "ipv4" ? ldp.export.ipv4_explicit_null : ldp.export.ipv6_explicit_null;
  const importFilter = (family: MplsFamily) =>
    family === "ipv4" ? ldp.ldp_import.ipv4_import_filter : ldp.ldp_import.ipv6_import_filter;
  const allocation = (family: MplsFamily) =>
    family === "ipv4" ? ldp.allocation.ipv4_access_list : ldp.allocation.ipv6_access_list;

  return (
    <div className="space-y-4">
      {hasWrite && draft === null && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setDraft(mplsLdpFiltersDraft(ldp));
              setError(null);
            }}
          >
            <Pencil className="h-4 w-4 mr-2" />
            {tc("edit")}
          </Button>
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className={TITLE}>
            <Filter className="h-4 w-4" />
            {t("filters.allocation")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="grid grid-cols-2 gap-4">
              {MPLS_FAMILIES.map((family) =>
                aclField(`allocation-${family}`, allocationLabel(family), family, draft.allocation[family], (value) =>
                  update((prev) => ({ ...prev, allocation: { ...prev.allocation, [family]: value } })),
                ),
              )}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {MPLS_FAMILIES.map((family) => (
                <div key={family} className="contents">
                  <dt className="text-muted-foreground">{allocationLabel(family)}</dt>
                  <dd className="font-mono font-medium">{shown(allocation(family))}</dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className={TITLE}>
            <Filter className="h-4 w-4" />
            {t("filters.export")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="space-y-4">
              {MPLS_FAMILIES.map((family) => (
                <div key={family} className="space-y-3">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={`export-${family}-explicit-null`}
                      checked={draft.export[family].explicit_null}
                      onCheckedChange={(checked) =>
                        update((prev) => ({
                          ...prev,
                          export: { ...prev.export, [family]: { ...prev.export[family], explicit_null: checked === true } },
                        }))
                      }
                      disabled={saving}
                    />
                    <Label htmlFor={`export-${family}-explicit-null`} className="cursor-pointer">
                      {t("filters.explicitNull", { family: FAMILY_LABELS[family] })}
                    </Label>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    {listFields("export", family, draft.export[family], (list, value) =>
                      update((prev) => ({
                        ...prev,
                        export: { ...prev.export, [family]: { ...prev.export[family], [list]: value } },
                      })),
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {MPLS_FAMILIES.map((family) => (
                <div key={family} className="contents">
                  <dt className="text-muted-foreground">{t("filters.explicitNull", { family: FAMILY_LABELS[family] })}</dt>
                  <dd>
                    {explicitNull(family) ? (
                      <Badge variant="secondary">{tc("enabled")}</Badge>
                    ) : (
                      <span className="text-muted-foreground">{tc("disabled")}</span>
                    )}
                  </dd>
                  {listRows(family, exportFilter(family))}
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className={TITLE}>
            <Filter className="h-4 w-4" />
            {t("filters.import")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="space-y-4">
              {MPLS_FAMILIES.map((family) => (
                <div key={family} className="grid grid-cols-2 gap-4">
                  {listFields("import", family, draft.import[family], (list, value) =>
                    update((prev) => ({
                      ...prev,
                      import: { ...prev.import, [family]: { ...prev.import[family], [list]: value } },
                    })),
                  )}
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {MPLS_FAMILIES.map((family) => (
                <div key={family} className="contents">
                  {listRows(family, importFilter(family))}
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      {draft && (
        <MplsEditFooter
          message={problem ? problemText(problem) : error}
          saving={saving}
          canSave={!busy && !problem && hasChanges}
          onSave={handleSave}
          onCancel={() => {
            setDraft(null);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
