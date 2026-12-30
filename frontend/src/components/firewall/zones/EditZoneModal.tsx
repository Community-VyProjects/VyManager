"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { Loader2, Trash2 } from "lucide-react";
import { firewallZonesService } from "@/lib/api/firewall-zones";
import { zoneDraft, zoneProblem, type ZoneDraft } from "@/lib/api/firewall-zones-save-ops";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";

interface EditZoneModalProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  zone: FirewallZone;
  /** Every configured zone (peers, members in use, the local zone name). */
  zones: FirewallZone[];
  capabilities: ZonesCapabilities | null;
  /** Custom `firewall ipv4 name` / `ipv6 name` rulesets for the default-firewall pickers. */
  ipv4Rulesets: string[];
  ipv6Rulesets: string[];
  /** Deprovision writes zones and policies; only offered with write on both. */
  canDelete: boolean;
}

/** Mount with a key per zone: the form is seeded from props once. */
export function EditZoneModal({
  onOpenChange,
  onSuccess,
  zone,
  zones,
  capabilities,
  ipv4Rulesets,
  ipv6Rulesets,
  canDelete,
}: EditZoneModalProps) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState<ZoneDraft>(() => zoneDraft(zone));

  const set = <K extends keyof ZoneDraft>(key: K) => (value: ZoneDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const nonLocalZones = zones.filter((z) => !z.local_zone);
  const peerZones = nonLocalZones.filter((z) => z.name !== zone.name).map((z) => z.name);
  const isLastNonLocalZone = peerZones.length === 0;
  const localName = zones.find((z) => z.local_zone)?.name ?? null;
  const supportsDefaultFirewall = capabilities?.features.default_firewall.supported ?? false;
  const busy = loading || deleteLoading;

  // Members held by another zone are not offered.
  const otherZones = zones.filter((z) => z.name !== zone.name);
  const interfacesElsewhere = new Set(otherZones.flatMap((z) => z.interfaces));
  const vrfsElsewhere = new Set(otherZones.flatMap((z) => z.vrfs));

  const close = (open: boolean) => {
    if (!busy) onOpenChange(open);
  };

  const handleSave = async () => {
    setError(null);
    const issue = zoneProblem(zone, draft, zones);
    if (issue) {
      const { problem, params } = issue;
      setError(isDescriptionProblem(problem) ? tc(problem, params) : t(`zoneForm.${problem}`, { name: zone.name, ...params }));
      return;
    }
    setLoading(true);
    try {
      await firewallZonesService.saveZone(zone, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("editZone.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleteLoading(true);
    setError(null);
    try {
      await firewallZonesService.deprovisionZone(zone.name, peerZones, isLastNonLocalZone);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("editZone.deleteFailed")));
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("editZone.title", { name: zone.name })}</DialogTitle>
          <DialogDescription>
            {zone.local_zone
              ? t("editZone.descriptionLocal")
              : t("editZone.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Basic */}
          <div className="space-y-4">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.basic")}</p>

            <div className="space-y-2">
              <Label>{t("zoneTable.zoneName")}</Label>
              <Input value={zone.name} disabled className="font-mono bg-muted/50" />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-description">{tc("description")}</Label>
              <Input
                id="edit-description"
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                placeholder={tc("optionalDescription")}
                disabled={busy}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-default-action">{t("zoneForm.defaultAction")}</Label>
                <NamedListSelect
                  id="edit-default-action"
                  value={draft.defaultAction}
                  names={capabilities?.values.default_action || []}
                  onValueChange={set("defaultAction")}
                  noneLabel={tc("default")}
                  labels={{ drop: t("zoneForm.drop"), reject: t("zoneForm.reject") }}
                  disabled={busy}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("zoneForm.defaultLog")}</Label>
                <div className="flex items-center gap-2 h-10">
                  <Checkbox
                    id="edit-default-log"
                    checked={draft.defaultLog}
                    onCheckedChange={(v) => set("defaultLog")(!!v)}
                    disabled={busy}
                  />
                  <label htmlFor="edit-default-log" className="text-sm cursor-pointer">
                    {t("zoneForm.logDefault")}
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Default firewall (VyOS 1.5) */}
          {supportsDefaultFirewall && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.defaultFirewall")}</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="edit-default-firewall-v4">{t("policy.ipv4Ruleset")}</Label>
                  <NamedListSelect
                    id="edit-default-firewall-v4"
                    value={draft.defaultFirewallName}
                    names={ipv4Rulesets}
                    onValueChange={set("defaultFirewallName")}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-default-firewall-v6">{t("policy.ipv6Ruleset")}</Label>
                  <NamedListSelect
                    id="edit-default-firewall-v6"
                    value={draft.defaultFirewallIpv6Name}
                    names={ipv6Rulesets}
                    onValueChange={set("defaultFirewallIpv6Name")}
                    disabled={busy}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Members (only for non-local zones) */}
          {!zone.local_zone && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.members")}</p>

              <div className="space-y-2">
                <Label htmlFor="edit-interfaces">{t("zoneForm.memberInterfaces")}</Label>
                <InterfaceMultiSelect
                  id="edit-interfaces"
                  values={draft.interfaces}
                  onChange={set("interfaces")}
                  filter={(iface) => !interfacesElsewhere.has(iface.name)}
                  className="font-mono"
                  disabled={busy}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-vrfs">{t("zoneForm.memberVrfs")}</Label>
                <VrfMultiSelect
                  id="edit-vrfs"
                  values={draft.vrfs}
                  onChange={set("vrfs")}
                  filter={(vrf) => !vrfsElsewhere.has(vrf.name)}
                  className="font-mono"
                  disabled={busy}
                />
              </div>
            </div>
          )}

          {/* Delete warning for last zone */}
          {confirmDelete && isLastNonLocalZone && localName && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 text-sm text-amber-700 dark:text-amber-400">
              {t("editZone.lastZoneWarning", { local: localName })}
            </div>
          )}
        </div>

        <FormErrorLine message={error} />
        <DialogFooter className="flex justify-between">
          {/* The local zone goes with the last zone's deprovision */}
          {canDelete && !zone.local_zone && (
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={busy}
              className="mr-auto"
            >
              {deleteLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  {tc("deleting")}
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-1" />
                  {confirmDelete ? t("editZone.confirmDelete") : t("editZone.deleteZone")}
                </>
              )}
            </Button>
          )}
          <div className="flex gap-2 ml-auto">
            {confirmDelete && (
              <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={busy}>
                {t("editZone.cancelDelete")}
              </Button>
            )}
            <Button variant="outline" onClick={() => close(false)} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button onClick={handleSave} disabled={busy}>
              {loading ? tc("saving") : tc("saveChanges")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
