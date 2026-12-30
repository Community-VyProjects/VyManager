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
import { zoneDraft, zoneProblem, NEW_LOCAL_ZONE, provisionCreatesLocal, type ZoneDraft } from "@/lib/api/firewall-zones-save-ops";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";

interface CreateZoneModalProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: ZonesCapabilities | null;
  existingZones: FirewallZone[];
  /** Custom `firewall ipv4 name` / `ipv6 name` rulesets for the default-firewall pickers. */
  ipv4Rulesets: string[];
  ipv6Rulesets: string[];
}

/** Mount with a key per opening: the form is seeded once. */
export function CreateZoneModal({
  onOpenChange,
  onSuccess,
  capabilities,
  existingZones,
  ipv4Rulesets,
  ipv6Rulesets,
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
  const createsLocal = provisionCreatesLocal(existingZones);
  const localName = existingZones.find((z) => z.local_zone)?.name ?? NEW_LOCAL_ZONE;
  const supportsDefaultFirewall = capabilities?.features.default_firewall.supported ?? false;
  const zoneName = draft.name;

  // Members already assigned to another zone are not offered.
  const usedInterfaces = new Set(existingZones.flatMap((z) => z.interfaces));
  const usedVrfs = new Set(existingZones.flatMap((z) => z.vrfs));

  const close = (open: boolean) => {
    if (loading) return;
    if (!open && done) onSuccess();
    onOpenChange(open);
  };

  const handleSubmit = async () => {
    setError(null);
    const issue = zoneProblem(null, draft, existingZones);
    if (issue) {
      const { problem, params } = issue;
      setError(isDescriptionProblem(problem) ? tc(problem, params) : t(`zoneForm.${problem}`, { name: draft.name, ...params }));
      return;
    }
    setLoading(true);
    try {
      await firewallZonesService.provisionZone(
        draft,
        nonLocalPeers.map((z) => z.name),
        isFirstZone,
        capabilities
      );
      setDone(true);
    } catch (err) {
      setError(caughtMessage(err, t("createZone.createFailed")));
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
              <p className="text-sm font-medium">{tc("inlineLabel", { label: t("createZone.provisionedChains") })}</p>
              {chainBadges("secondary")}
              <p className="text-xs text-muted-foreground">{t("createZone.chainsHelp")}</p>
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

          {/* Default firewall (VyOS 1.5) */}
          {supportsDefaultFirewall && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.defaultFirewall")}</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="default-firewall-v4">{t("policy.ipv4Ruleset")}</Label>
                  <NamedListSelect
                    id="default-firewall-v4"
                    value={draft.defaultFirewallName}
                    names={ipv4Rulesets}
                    onValueChange={set("defaultFirewallName")}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="default-firewall-v6">{t("policy.ipv6Ruleset")}</Label>
                  <NamedListSelect
                    id="default-firewall-v6"
                    value={draft.defaultFirewallIpv6Name}
                    names={ipv6Rulesets}
                    onValueChange={set("defaultFirewallIpv6Name")}
                    disabled={loading}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Members */}
          <div className="space-y-3">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{t("zoneForm.members")}</p>

            <div className="space-y-2">
              <Label htmlFor="zone-interfaces">{t("zoneForm.memberInterfaces")}</Label>
              <InterfaceMultiSelect
                id="zone-interfaces"
                values={draft.interfaces}
                onChange={set("interfaces")}
                filter={(iface) => !usedInterfaces.has(iface.name)}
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
                filter={(vrf) => !usedVrfs.has(vrf.name)}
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
              <p className="text-xs text-muted-foreground">{t("createZone.chainsHelp")}</p>
            </div>
          )}
        </div>

        <FormErrorLine message={error} />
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
