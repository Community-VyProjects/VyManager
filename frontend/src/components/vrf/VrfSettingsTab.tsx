"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Loader2,
  Pencil,
  Plus,
  Save,
  X,
  Trash2,
} from "lucide-react";
import {
  VrfInstance,
  VrfCapabilities,
  vrfService,
} from "@/lib/api/vrf";
import {
  vrfInstanceForm,
  vrfInstanceProblem,
  vrfTableLocked,
  type VrfInstanceForm,
} from "@/lib/api/vrf-save-ops";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { useVrfProblemText } from "./useVrfProblemText";
import {
  FAMILY_LABEL,
  ProtocolRouteMapModal,
  type ProtocolRouteMapTarget,
  type RouteMapFamily,
} from "./ProtocolRouteMapModal";

interface VrfSettingsTabProps {
  vrf: VrfInstance;
  /** Every configured instance (the VNI is unique). */
  instances: VrfInstance[];
  capabilities: VrfCapabilities;
  canWrite: boolean;
  /** The host's commit tracker: the VRF screen is locked while the settings save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => Promise<void>;
}

/** The host keys this tab by VRF, so an open edit never carries over to another VRF. */
export function VrfSettingsTab({
  vrf,
  instances,
  capabilities,
  canWrite,
  run,
  onRefresh,
}: VrfSettingsTabProps) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  const problemText = useVrfProblemText();
  // Edit state
  // The instance the edit started from: the save is a diff against it, so a re-read during the edit
  // does not turn someone else's change into one of this form's.
  const [original, setOriginal] = useState<VrfInstance | null>(null);
  const editing = original !== null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<VrfInstanceForm>(() => vrfInstanceForm(vrf));
  const patch = (next: Partial<VrfInstanceForm>) => setForm((prev) => ({ ...prev, ...next }));

  // Protocol route-map add/edit, and the delete confirm. Each subject stays set after close so the
  // dialog's text does not change while it animates out; the key reseeds the form on every open.
  const [routeMapKey, setRouteMapKey] = useState(0);
  const [routeMapOpen, setRouteMapOpen] = useState(false);
  const [routeMapTarget, setRouteMapTarget] = useState<ProtocolRouteMapTarget>({ family: "ip", protocol: "", routeMap: "" });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<ProtocolRouteMapTarget | null>(null);

  const handleStartEdit = () => {
    setForm(vrfInstanceForm(vrf));
    setOriginal(vrf);
    setError(null);
  };

  const handleCancel = () => {
    setOriginal(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!original) return;
    const problem = vrfInstanceProblem(original, form, instances, capabilities);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await run(() => vrfService.updateVrf(original, form));
      await onRefresh();
      setOriginal(null);
    } catch (err) {
      setError(caughtMessage(err, t("settings.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const openRouteMap = (target: ProtocolRouteMapTarget) => {
    if (!canWrite) return;
    setRouteMapTarget(target);
    setRouteMapKey((k) => k + 1);
    setRouteMapOpen(true);
  };

  const openDelete = (target: ProtocolRouteMapTarget) => {
    if (!canWrite) return;
    setConfirmSubject(target);
    setConfirmOpen(true);
  };

  /** The confirm for a route-map delete; a refused commit keeps it open with the device error. */
  const pageConfirm = ({ family, protocol, routeMap }: ProtocolRouteMapTarget): PageConfirmAction => ({
    title: t("settings.deleteRouteMapTitle"),
    description: t("settings.deleteRouteMapDescription", { routeMap, family: FAMILY_LABEL[family], protocol }),
    confirmLabel: tc("delete"),
    failedMessage: t("settings.deleteRouteMapFailed"),
    destructive: true,
    run: answeredRun(
      () => vrfService.deleteIpProtocolRouteMap(vrf.name, family, protocol),
      t("settings.deleteRouteMapFailed"),
    ),
    onSuccess: () => void onRefresh(),
  });

  const routeMapRows = (["ip", "ipv6"] as RouteMapFamily[]).flatMap((family) =>
    vrf[family].protocol_route_maps.map((rm) => ({
      family,
      protocol: rm.protocol,
      routeMap: rm.route_map,
    }))
  );

  // A refresh that drops the entry closes its confirm instead of offering a delete the device would refuse.
  const subjectPresent =
    !!confirmSubject &&
    routeMapRows.some((row) => row.family === confirmSubject.family && row.protocol === confirmSubject.protocol);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  return (
    <div className="space-y-6">
      <FormErrorLine message={error} />

      {/* Core Settings */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t("settings.coreSettings")}</CardTitle>
            {canWrite && !editing && (
              <Button variant="outline" size="sm" onClick={handleStartEdit}>
                <Pencil className="h-3.5 w-3.5 mr-1.5" />
                {tc("edit")}
              </Button>
            )}
            {editing && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleCancel} disabled={saving}>
                  <X className="h-3.5 w-3.5 mr-1.5" />
                  {tc("cancel")}
                </Button>
                <Button size="sm" onClick={handleSave} disabled={saving}>
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  {tc("save")}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {editing ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="settings-description">{tc("description")}</Label>
                <Input
                  id="settings-description"
                  placeholder={tc("optionalDescription")}
                  value={form.description}
                  onChange={(e) => patch({ description: e.target.value })}
                  disabled={saving}
                />
              </div>
              <NumberField
                id="settings-table"
                label={t("tableId")}
                value={form.table}
                onChange={(table) => patch({ table })}
                range={capabilities.ranges.table}
                disabled={vrfTableLocked(original) || saving}
              />
              <NumberField
                id="settings-vni"
                label="VNI"
                value={form.vni}
                onChange={(vni) => patch({ vni })}
                range={capabilities.ranges.vni}
                disabled={saving}
              />
              <div className="flex items-center gap-2 pt-6">
                <Checkbox
                  id="settings-disabled"
                  checked={form.disabled}
                  onCheckedChange={(checked) => patch({ disabled: checked === true })}
                  disabled={saving}
                />
                <Label htmlFor="settings-disabled" className="text-sm font-normal">
                  {t("settings.disableVrf")}
                </Label>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground mb-1">{tc("description")}</p>
                <p className="text-sm">{vrf.description || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("tableId")}</p>
                <p className="text-sm">{vrf.table ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">VNI</p>
                <p className="text-sm">{vrf.vni ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{tc("status")}</p>
                <Badge variant={vrf.disabled ? "outline" : "secondary"}>
                  {vrf.disabled ? tc("disabled") : tc("enabled")}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* IP Settings */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("settings.ipv4Settings")}</CardTitle>
        </CardHeader>
        <CardContent>
          {editing ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ip-disable-fwd"
                  checked={form.ipDisableForwarding}
                  onCheckedChange={(checked) => patch({ ipDisableForwarding: checked === true })}
                  disabled={saving}
                />
                <Label htmlFor="ip-disable-fwd" className="text-sm font-normal">
                  {t("settings.disableIpv4Forwarding")}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ip-nht"
                  checked={form.ipNhtNoResolve}
                  onCheckedChange={(checked) => patch({ ipNhtNoResolve: checked === true })}
                  disabled={saving}
                />
                <Label htmlFor="ip-nht" className="text-sm font-normal">
                  {t("settings.nhtNoResolve")}
                </Label>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("settings.forwarding")}</p>
                <Badge variant={vrf.ip.disable_forwarding ? "outline" : "secondary"}>
                  {vrf.ip.disable_forwarding ? tc("disabled") : tc("enabled")}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("settings.nhtResolveViaDefault")}</p>
                <Badge variant={vrf.ip.nht_no_resolve_via_default ? "outline" : "secondary"}>
                  {vrf.ip.nht_no_resolve_via_default ? tc("disabled") : tc("enabled")}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* IPv6 Settings */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("settings.ipv6Settings")}</CardTitle>
        </CardHeader>
        <CardContent>
          {editing ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ipv6-disable-fwd"
                  checked={form.ipv6DisableForwarding}
                  onCheckedChange={(checked) => patch({ ipv6DisableForwarding: checked === true })}
                  disabled={saving}
                />
                <Label htmlFor="ipv6-disable-fwd" className="text-sm font-normal">
                  {t("settings.disableIpv6Forwarding")}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="ipv6-nht"
                  checked={form.ipv6NhtNoResolve}
                  onCheckedChange={(checked) => patch({ ipv6NhtNoResolve: checked === true })}
                  disabled={saving}
                />
                <Label htmlFor="ipv6-nht" className="text-sm font-normal">
                  {t("settings.nhtNoResolve")}
                </Label>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("settings.forwarding")}</p>
                <Badge variant={vrf.ipv6.disable_forwarding ? "outline" : "secondary"}>
                  {vrf.ipv6.disable_forwarding ? tc("disabled") : tc("enabled")}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t("settings.nhtResolveViaDefault")}</p>
                <Badge variant={vrf.ipv6.nht_no_resolve_via_default ? "outline" : "secondary"}>
                  {vrf.ipv6.nht_no_resolve_via_default ? tc("disabled") : tc("enabled")}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Protocol Route Maps */}
      {(canWrite || routeMapRows.length > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{t("settings.protocolRouteMaps")}</CardTitle>
              {canWrite && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openRouteMap({ family: "ip", protocol: "", routeMap: "" })}
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  {t("settings.addRouteMap")}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {routeMapRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("settings.noRouteMaps")}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("settings.family")}</TableHead>
                    <TableHead>{t("settings.protocol")}</TableHead>
                    <TableHead>{t("settings.routeMap")}</TableHead>
                    {canWrite && <TableHead className="w-[100px]" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {routeMapRows.map((row) => (
                    <TableRow key={`${row.family}-${row.protocol}`}>
                      <TableCell>
                        <Badge variant="outline">{FAMILY_LABEL[row.family]}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-sm">{row.protocol}</TableCell>
                      <TableCell className="font-mono text-sm">{row.routeMap}</TableCell>
                      {canWrite && (
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tc("edit")}
                              onClick={() => openRouteMap(row)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tc("delete")}
                              onClick={() => openDelete(row)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <ProtocolRouteMapModal
        key={routeMapKey}
        open={routeMapOpen}
        onOpenChange={setRouteMapOpen}
        target={routeMapTarget}
        vrf={vrf}
        capabilities={capabilities}
        onSaved={onRefresh}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />

      {/* Configured Protocols Overview */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("settings.configuredProtocols")}</CardTitle>
        </CardHeader>
        <CardContent>
          {vrf.protocols.length === 0 && vrf.services.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("settings.noProtocols")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {vrf.protocols.map((p) => (
                <Badge key={p} variant="secondary">
                  {p}
                </Badge>
              ))}
              {vrf.services.map((s) => (
                <Badge key={s} variant="outline">
                  {s}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
