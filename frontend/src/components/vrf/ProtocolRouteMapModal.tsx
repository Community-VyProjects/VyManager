"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { vrfService, type VrfCapabilities, type VrfInstance } from "@/lib/api/vrf";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";

const PICKS = ["routeMaps"] as const;

export type RouteMapFamily = "ip" | "ipv6";

export const FAMILY_LABEL: Record<RouteMapFamily, string> = { ip: "IPv4", ipv6: "IPv6" };

/** The entry being edited, or the family an Add starts on. */
export interface ProtocolRouteMapTarget {
  family: RouteMapFamily;
  protocol: string;
  routeMap: string;
}

interface ProtocolRouteMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** An empty protocol opens the modal in Add mode. */
  target: ProtocolRouteMapTarget;
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  onSaved: () => void;
}

/** The tab passes a `key` that changes per open, so the form is seeded from props here. */
export function ProtocolRouteMapModal({
  open,
  onOpenChange,
  target,
  vrf,
  capabilities,
  onSaved,
}: ProtocolRouteMapModalProps) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  const editing = target.protocol !== "";

  const [family, setFamily] = useState<RouteMapFamily>(target.family);
  const [protocol, setProtocol] = useState(target.protocol);
  const [routeMap, setRouteMap] = useState(target.routeMap);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { lists, error: listError } = usePickLists(PICKS, open);

  const flag = capabilities.features.protocol_route_maps;
  const allowed = (family === "ip" ? flag.ip_protocols : flag.ipv6_protocols) || [];
  const configured = vrf[family].protocol_route_maps.map((rm) => rm.protocol);
  // Add offers only protocols with no route-map yet; edit keeps its own.
  const protocolOptions = editing ? [protocol] : allowed.filter((p) => !configured.includes(p));

  // A save in flight keeps the modal open so its result is shown.
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleFamilyChange = (next: string) => {
    setFamily(next as RouteMapFamily);
    setProtocol("");
  };

  const handleSave = async () => {
    if (!protocol) {
      setError(t("settings.protocolRequired"));
      return;
    }
    if (!routeMap) {
      setError(t("settings.routeMapRequired"));
      return;
    }
    if (editing && routeMap === target.routeMap) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await vrfService.setIpProtocolRouteMap(vrf.name, family, protocol, routeMap);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(caughtMessage(err, t("settings.setRouteMapFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? t("settings.editRouteMap") : t("settings.addRouteMap")}
          </DialogTitle>
        </DialogHeader>

        <FormErrorLine message={listError} />

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rm-family">{t("settings.family")}</Label>
            <Select value={family} onValueChange={handleFamilyChange} disabled={editing || saving}>
              <SelectTrigger id="rm-family">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FAMILY_LABEL) as RouteMapFamily[]).map((f) => (
                  <SelectItem key={f} value={f}>
                    {FAMILY_LABEL[f]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="rm-protocol">{t("settings.protocol")}</Label>
            <NamedListSelect
              id="rm-protocol"
              value={protocol}
              names={protocolOptions}
              onValueChange={setProtocol}
              disabled={editing || saving}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="rm-route-map">{t("settings.routeMap")}</Label>
            <NamedListSelect
              id="rm-route-map"
              value={routeMap}
              names={lists.routeMaps}
              onValueChange={setRouteMap}
              disabled={saving}
            />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
