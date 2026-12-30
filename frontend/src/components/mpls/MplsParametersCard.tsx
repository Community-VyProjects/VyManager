"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Pencil } from "lucide-react";
import { mplsService, type MplsParameters, type MplsRanges } from "@/lib/api/mpls";
import {
  mplsParametersDraft,
  mplsParametersProblem,
  mplsParametersSaveOps,
  normalizeParametersDraft,
  type MplsParametersDraft,
} from "@/lib/api/mpls-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { NumberField } from "@/components/ui/number-field";
import { MplsEditFooter } from "./MplsFields";

interface Props {
  parameters: MplsParameters;
  ranges: MplsRanges;
  hasWrite: boolean;
  /** A page-wide save or reload is running. */
  busy: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: () => void;
}

/** `protocols mpls parameters`, edited inline. */
export function MplsParametersCard({ parameters, ranges, hasWrite, busy, onSavingChange, onSaved }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<MplsParametersDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = draft ? mplsParametersProblem(parameters, draft, ranges) : null;
  const hasChanges = draft ? mplsParametersSaveOps(parameters, normalizeParametersDraft(draft)).length > 0 : false;

  const update = (patch: Partial<MplsParametersDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || problem || !hasChanges) return;
    setSaving(true);
    onSavingChange(true);
    setError(null);
    try {
      await mplsService.saveParameters(parameters, normalizeParametersDraft(draft));
      setDraft(null);
      onSaved();
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveParameters")));
    } finally {
      setSaving(false);
      onSavingChange(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">{t("overview.parameters")}</CardTitle>
          {hasWrite && draft === null && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setDraft(mplsParametersDraft(parameters));
                setError(null);
              }}
            >
              <Pencil className="h-4 w-4 mr-1" />
              {tc("edit")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {draft ? (
          <div className="space-y-4">
            <div className="max-w-xs">
              <NumberField
                className="space-y-1.5"
                id="params-max-ttl"
                label={t("overview.maximumTtl")}
                value={draft.maximum_ttl}
                onChange={(value) => update({ maximum_ttl: value })}
                range={ranges.maximum_ttl}
                placeholder={tc("default")}
                disabled={saving}
              />
            </div>
            <div className="flex items-center gap-3">
              <Checkbox
                id="params-no-prop-ttl"
                checked={draft.no_propagate_ttl}
                onCheckedChange={(checked) => update({ no_propagate_ttl: checked === true })}
                disabled={saving}
              />
              <Label htmlFor="params-no-prop-ttl" className="cursor-pointer">
                {t("overview.noPropagateTtl")}
              </Label>
            </div>
            <MplsEditFooter
              message={problem ? tc("rangeError", { field: t("overview.maximumTtl"), ...problem.values }) : error}
              saving={saving}
              canSave={!busy && !problem && hasChanges}
              onSave={handleSave}
              onCancel={() => {
                setDraft(null);
                setError(null);
              }}
            />
          </div>
        ) : (
          <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t("overview.maximumTtl")}</dt>
            <dd className="font-medium">
              {parameters.maximum_ttl ?? <span className="text-muted-foreground">{tc("default")}</span>}
            </dd>
            <dt className="text-muted-foreground">{t("overview.noPropagateTtl")}</dt>
            <dd className="font-medium">
              {parameters.no_propagate_ttl ? (
                <Badge variant="secondary">{tc("enabled")}</Badge>
              ) : (
                <span className="text-muted-foreground">{tc("disabled")}</span>
              )}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
