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
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfMultiSelect } from "@/components/ui/vrf-multi-select";
import { CheckCircle2, Loader2 } from "lucide-react";
import { firewallZonesService } from "@/lib/api/firewall-zones";
import { zoneDraft, zoneProblem, type ZoneDraft } from "@/lib/api/firewall-zones-save-ops";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import type { ApiError } from "@/lib/types/api";

/** The name /provision gives the local zone when the device has none. */
const NEW_LOCAL_ZONE = "LOCAL";

interface CreateZoneModalProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: ZonesCapabilities | null;
  existingZones: FirewallZone[];
}

/** Mount with a key per opening: the form is seeded once. */
export function CreateZoneModal({
  onOpenChange,
  onSuccess,
  capabilities,
  existingZones,
}: CreateZoneModalProps) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ZoneDraft>(() => zoneDraft(null));

  const set = <K extends keyof ZoneDraft>(key: K) => (value: ZoneDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const nonLocalPeers = existingZones.filter((z) => !z.local_zone);
  const isFirstZone = nonLocalPeers.length === 0;
  const deviceLocal = existingZones.find((z) => z.local_zone)?.name ?? null;
  const localName = deviceLocal ?? NEW_LOCAL_ZONE;
  const createsLocal = isFirstZone && !deviceLocal;
  const zoneName = draft.name;

  // Interfaces already assigned to another zone are not offered.
  const usedMembers = new Set(existingZones.flatMap((z) => [...z.interfaces, ...z.vrfs]));

  const close = (open: boolean) => {
    if (loading) return;
    if (!open && done) onSuccess();
    onOpenChange(open);
  };

  const handleSubmit = async () => {
    setError(null);
    const check = zoneProblem(null, draft, existingZones);
    if (check) {
      setError(t(`zoneForm.${check.problem}`, { name: check.name ?? draft.name }));
      return;
    }
    setLoading(true);
    try {
      await firewallZonesService.provisionZone(draft, nonLocalPeers.map((z) => z.name), isFirstZone);
      setDone(true);
    } catch (err) {
      setError((err as ApiError).message || t("createZone.createFailed"));
    } finally {
      setLoading(false);
    }
  };

  const chainBadges = (variant: "secondary" | "outline") => (
    <div className="flex flex-wrap gap-1">
      <Badge variant={variant} className="font-mono text-xs">{zoneName}-{zoneName}</Badge>
      {nonLocalPeers.map((peer) => (
        <Badge key={`a-${peer.name}`} variant={variant} className="font-mono text-xs">
          {zoneName}-{peer.name}
        </Badge>
      ))}
      {nonLocalPeers.map((peer) => (
        <Badge key={`b-${peer.name}`} variant={variant} className="font-mono text-xs">
          {peer.name}-{zoneName}
        </Badge>
      ))}
      <Badge variant={variant} className="font-mono text-xs">{localName}-{zoneName}</Badge>
      <Badge variant={variant} className="font-mono text-xs">{zoneName}-{localName}</Badge>
    </div>
  );

  // Success summary screen
  if (done) {
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              {t("createZone.createdTitle")}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <p className="text-sm">
              {t.rich("createZone.createdMessage", {
                name: zoneName,
                code: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
              })}
            </p>

            {createsLocal && (
              <p className="text-sm text-muted-foreground">
                {t.rich("createZone.localCreated", {
                  code: (chunks) => <span className="font-mono">{chunks}</span>,
                })}
              </p>
            )}

            <div className="space-y-1">
              <p className="text-sm font-medium">
                {isFirstZone ? t("createZone.provisionedChains") : t("createZone.autoChains")}
              </p>
              {chainBadges("secondary")}
              <p className="text-xs text-muted-foreground">
                {isFirstZone ? t("createZone.provisionedChainsHelp") : t("createZone.autoChainsHelp")}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button onClick={() => close(false)}>{t("createZone.done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("createZone.title")}</DialogTitle>
          <DialogDescription>
            {t("createZone.description")}
            {createsLocal && t("createZone.descriptionFirst")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <FormErrorLine message={error} />

          {/* Basic */}
          <div className="space-y-4">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.basic")}</p>

            <div className="space-y-2">
              <Label htmlFor="zone-name">
                {t("zoneTable.zoneName")} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="zone-name"
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                placeholder={t("zoneForm.namePlaceholder")}
                className="font-mono"
                disabled={loading}
              />
              <p className="text-xs text-muted-foreground">
                {t("zoneForm.nameHelp")}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{tc("description")}</Label>
              <Input
                id="description"
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                placeholder={tc("optionalDescription")}
                disabled={loading}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="default-action">{t("zoneForm.defaultAction")}</Label>
                <NamedListSelect
                  id="default-action"
                  value={draft.defaultAction}
                  names={capabilities?.values.default_action || []}
                  onValueChange={set("defaultAction")}
                  noneLabel={tc("default")}
                  labels={{ drop: t("zoneForm.drop"), reject: t("zoneForm.reject") }}
                  disabled={loading}
                />
              </div>

              <div className="space-y-2">
                <Label>{t("zoneForm.defaultLog")}</Label>
                <div className="flex items-center gap-2 h-10">
                  <Checkbox
                    id="default-log"
                    checked={draft.defaultLog}
                    onCheckedChange={(v) => set("defaultLog")(!!v)}
                    disabled={loading}
                  />
                  <label htmlFor="default-log" className="text-sm cursor-pointer">
                    {t("zoneForm.logDefault")}
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Members */}
          <div className="space-y-3">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.interfaces")}</p>

            <div className="space-y-2">
              <Label htmlFor="zone-interfaces">{t("zoneForm.memberInterfaces")}</Label>
              <InterfaceMultiSelect
                id="zone-interfaces"
                values={draft.interfaces}
                onChange={set("interfaces")}
                filter={(iface) => !usedMembers.has(iface.name)}
                className="font-mono"
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="zone-vrfs">{t("zoneForm.memberVrfs")}</Label>
              <VrfMultiSelect
                id="zone-vrfs"
                values={draft.vrfs}
                onChange={set("vrfs")}
                placeholder={t("zoneForm.addVrf")}
                className="font-mono"
                disabled={loading}
              />
            </div>
          </div>

          {/* Chain preview */}
          {zoneName && (
            <div className="rounded-lg border bg-muted/20 p-4 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t("createZone.willProvision")}
              </p>
              {chainBadges("outline")}
              <p className="text-xs text-muted-foreground">
                {t("createZone.willProvisionHelp")}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {t("createZone.provisioning")}
              </>
            ) : (
              t("zoneTable.createZone")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
