"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pencil } from "lucide-react";
import { mplsService, type MplsLdpConfig, type MplsRanges } from "@/lib/api/mpls";
import {
  DISCOVERY_TIMERS,
  DISCOVERY_TIMER_RANGES,
  LDP_PARAMETER_FLAGS,
  mplsLdpGeneralDraft,
  mplsLdpGeneralProblem,
  mplsLdpGeneralSaveOps,
  normalizeLdpGeneralDraft,
  type MplsLdpGeneralDraft,
  type MplsLdpGeneralProblem,
} from "@/lib/api/mpls-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { NumberField } from "@/components/ui/number-field";
import { MplsEditFooter } from "./MplsFields";
import { isFieldRange } from "@/lib/save-issue";

interface Props {
  ldp: MplsLdpConfig;
  ranges: MplsRanges;
  hasWrite: boolean;
  /** A page-wide save or reload is running. */
  busy: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: () => void;
}

const TITLE = "text-sm font-medium text-muted-foreground uppercase tracking-wide";

/** Router id, discovery timers and transport addresses, and LDP parameters, edited inline. */
export function MplsLdpGeneralSection({ ldp, ranges, hasWrite, busy, onSavingChange, onSaved }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const rangeLabels = {
    helloIpv4HoldtimeRange: t("general.timers.hello_ipv4_holdtime"),
    helloIpv4IntervalRange: t("general.timers.hello_ipv4_interval"),
    helloIpv6HoldtimeRange: t("general.timers.hello_ipv6_holdtime"),
    helloIpv6IntervalRange: t("general.timers.hello_ipv6_interval"),
    sessionIpv4HoldtimeRange: t("general.timers.session_ipv4_holdtime"),
    sessionIpv6HoldtimeRange: t("general.timers.session_ipv6_holdtime"),
  };
  const problemText = (p: MplsLdpGeneralProblem) =>
    isFieldRange(rangeLabels, p.problem)
      ? tc("rangeError", { field: rangeLabels[p.problem], ...p.params })
      : t(`problems.${p.problem}`, p.params);
  const [draft, setDraft] = useState<MplsLdpGeneralDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = draft ? mplsLdpGeneralProblem(ldp, draft, ranges) : null;
  const hasChanges = draft ? mplsLdpGeneralSaveOps(ldp, normalizeLdpGeneralDraft(draft)).length > 0 : false;

  const update = (fn: (prev: MplsLdpGeneralDraft) => MplsLdpGeneralDraft) => {
    setDraft((prev) => (prev ? fn(prev) : prev));
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || problem || !hasChanges) return;
    setSaving(true);
    onSavingChange(true);
    setError(null);
    try {
      await mplsService.saveLdpGeneral(ldp, normalizeLdpGeneralDraft(draft));
      setDraft(null);
      onSaved();
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveLdpGeneral")));
    } finally {
      setSaving(false);
      onSavingChange(false);
    }
  };

  const unset = <span className="font-sans font-normal text-muted-foreground">{tc("notSet")}</span>;
  const onOff = (on: boolean) =>
    on ? <Badge variant="secondary">{tc("enabled")}</Badge> : <span className="text-muted-foreground">{tc("disabled")}</span>;

  return (
    <div className="space-y-4">
      {hasWrite && draft === null && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setDraft(mplsLdpGeneralDraft(ldp));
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
          <CardTitle id="ldp-router-id-title" className={TITLE}>
            {t("general.routerId")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="max-w-xs">
              <Input
                id="ldp-router-id"
                aria-labelledby="ldp-router-id-title"
                value={draft.router_id}
                onChange={(e) => update((prev) => ({ ...prev, router_id: e.target.value }))}
                placeholder={t("general.ipv4Placeholder")}
                className="font-mono"
                disabled={saving}
              />
            </div>
          ) : (
            <p className="font-mono text-sm">{ldp.router_id ?? unset}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className={TITLE}>{t("general.discoveryTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="grid grid-cols-2 gap-4">
              {DISCOVERY_TIMERS.map((key) => (
                <NumberField
                  className="space-y-1.5"
                  key={key}
                  id={`ldp-discovery-${key}`}
                  label={t(`general.timers.${key}`)}
                  value={draft.timers[key]}
                  onChange={(value) => update((prev) => ({ ...prev, timers: { ...prev.timers, [key]: value } }))}
                  range={ranges[DISCOVERY_TIMER_RANGES[key]]}
                  placeholder={tc("default")}
                  disabled={saving}
                />
              ))}
              <div className="space-y-1.5">
                <Label htmlFor="ldp-transport-ipv4">{t("general.transportIpv4Address")}</Label>
                <Input
                  id="ldp-transport-ipv4"
                  value={draft.transport_ipv4_address}
                  onChange={(e) => update((prev) => ({ ...prev, transport_ipv4_address: e.target.value }))}
                  placeholder={t("general.ipv4Placeholder")}
                  className="font-mono"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ldp-transport-ipv6">{t("general.transportIpv6Address")}</Label>
                <Input
                  id="ldp-transport-ipv6"
                  value={draft.transport_ipv6_address}
                  onChange={(e) => update((prev) => ({ ...prev, transport_ipv6_address: e.target.value }))}
                  placeholder={t("general.ipv6Placeholder")}
                  className="font-mono"
                  disabled={saving}
                />
              </div>
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {DISCOVERY_TIMERS.map((key) => (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{t(`general.timers.${key}`)}</dt>
                  <dd className="font-medium font-mono">
                    {ldp.discovery[key] ?? (
                      <span className="font-sans font-normal text-muted-foreground">{tc("default")}</span>
                    )}
                  </dd>
                </div>
              ))}
              <dt className="text-muted-foreground">{t("general.transportIpv4Address")}</dt>
              <dd className="font-medium font-mono">{ldp.discovery.transport_ipv4_address ?? unset}</dd>
              <dt className="text-muted-foreground">{t("general.transportIpv6Address")}</dt>
              <dd className="font-medium font-mono">{ldp.discovery.transport_ipv6_address ?? unset}</dd>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className={TITLE}>{t("general.ldpParameters")}</CardTitle>
        </CardHeader>
        <CardContent>
          {draft ? (
            <div className="space-y-3">
              {LDP_PARAMETER_FLAGS.map((key) => (
                <div key={key} className="flex items-center gap-3">
                  <Checkbox
                    id={`ldp-param-${key}`}
                    checked={draft.parameters[key]}
                    onCheckedChange={(checked) =>
                      update((prev) => ({ ...prev, parameters: { ...prev.parameters, [key]: checked === true } }))
                    }
                    disabled={saving}
                  />
                  <Label htmlFor={`ldp-param-${key}`} className="cursor-pointer">
                    {t(`general.flags.${key}`)}
                  </Label>
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {LDP_PARAMETER_FLAGS.map((key) => (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{t(`general.flags.${key}`)}</dt>
                  <dd>{onOff(ldp.parameters[key])}</dd>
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
