"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { AlertCircle, Loader2, Network } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEInterface } from "@/lib/api/ipoe-server";
import {
  interfaceProblem,
  invalidVlan,
  IPOE_RANGES,
  type IPoEInterfaceContext,
  type IPoEInterfaceDraft,
} from "@/lib/api/ipoe-server-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { ApiError } from "@/lib/types/api";

interface InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingInterface: IPoEInterface | null;
  capabilities: IPoECapabilities | null;
  /** Interfaces already under the server; the Add picker leaves them out. */
  configuredInterfaces: string[];
  /** Global lua-file and effective auth mode, which lua-username needs. */
  context: IPoEInterfaceContext;
}

export function InterfaceModal({
  open,
  onOpenChange,
  onSuccess,
  existingInterface,
  capabilities,
  configuredInterfaces,
  context,
}: InterfaceModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const isEdit = !!existingInterface;

  const [ifaceName, setIfaceName] = useState("");
  // Empty mode, network and start-session leave the leaf unset (lab default).
  const [mode, setMode] = useState("");
  const [network, setNetwork] = useState("");
  const [startSession, setStartSession] = useState("");
  const [clientSubnet, setClientSubnet] = useState("");
  const [vlans, setVlans] = useState<string[]>([]);
  // Text still in the VLAN add box; saved with the list so a typed VLAN is not lost.
  const [pendingVlan, setPendingVlan] = useState("");
  const [vlanMon, setVlanMon] = useState(false);
  const [luaUsername, setLuaUsername] = useState("");
  const [dhcpRelay, setDhcpRelay] = useState("");
  const [giaddr, setGiaddr] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vlanMonSupported = capabilities?.features.vlan_mon ?? false;
  const values = capabilities?.values;

  useEffect(() => {
    if (open) {
      setIfaceName(existingInterface?.interface || "");
      setMode(existingInterface?.mode || "");
      setNetwork(existingInterface?.network || "");
      setStartSession(existingInterface?.start_session || "");
      setClientSubnet(existingInterface?.client_subnet || "");
      setVlans(existingInterface?.vlans || []);
      setVlanMon(existingInterface?.vlan_mon || false);
      setLuaUsername(existingInterface?.lua_username || "");
      setDhcpRelay(existingInterface?.external_dhcp?.dhcp_relay || "");
      setGiaddr(existingInterface?.external_dhcp?.giaddr || "");
      setPendingVlan("");
      setError(null);
    }
  }, [open, existingInterface]);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: IPoEInterfaceDraft = {
      interface: ifaceName,
      mode,
      network,
      start_session: startSession,
      client_subnet: clientSubnet,
      vlans: withPendingValue(vlans, pendingVlan),
      vlan_mon: vlanMonSupported && vlanMon,
      lua_username: luaUsername,
      dhcp_relay: dhcpRelay,
      giaddr,
    };
    const problem = interfaceProblem(existingInterface, draft, configuredInterfaces, context);
    if (problem === "interfaceRequired") {
      setError(tc("interfaceNameRequired"));
      return;
    }
    if (problem === "vlanInvalid") {
      setError(t("interfaceModal.vlanInvalid", { vlan: invalidVlan(draft.vlans) ?? "", ...IPOE_RANGES.vlan }));
      return;
    }
    if (problem) {
      setError(t(`interfaceModal.${problem}`));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await ipoeServerService.saveInterface(existingInterface, draft, vlanMonSupported);
      if (result.success) {
        onOpenChange(false);
        onSuccess();
      } else {
        setError(result.error || t("interfaceModal.saveFailed"));
      }
    } catch (err) {
      setError((err as ApiError).message || t("interfaceModal.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-primary" />
            {isEdit ? t("interfaceModal.editTitle") : tc("addInterface")}
          </DialogTitle>
          <DialogDescription>{t("interfaceModal.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-interface">{t("interfaceModal.interfaceName")}</Label>
            <InterfaceSelect
              id="ipoe-interface"
              value={ifaceName}
              onValueChange={setIfaceName}
              disabled={isEdit}
              filter={isEdit ? undefined : (iface) => !configuredInterfaces.includes(iface.name)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-interface-mode">{t("interfaceModal.mode")}</Label>
              <NamedListSelect
                id="ipoe-interface-mode"
                value={mode}
                names={values?.interface_modes || []}
                onValueChange={setMode}
                noneLabel={tc("default")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-interface-network">{t("interfaceModal.network")}</Label>
              <NamedListSelect
                id="ipoe-interface-network"
                value={network}
                names={values?.interface_networks || []}
                onValueChange={setNetwork}
                noneLabel={tc("default")}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ipoe-start-session">{t("interfaceModal.startSession")}</Label>
            <NamedListSelect
              id="ipoe-start-session"
              value={startSession}
              names={values?.start_session || []}
              onValueChange={setStartSession}
              noneLabel={tc("default")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ipoe-client-subnet">{t("interfaceModal.clientSubnet")}</Label>
            <Input id="ipoe-client-subnet" value={clientSubnet} onChange={(e) => setClientSubnet(e.target.value)} placeholder="192.168.100.0/24" />
          </div>

          <MultiValueInput
            id="ipoe-interface-vlans"
            label={tc("shown.vlans")}
            values={vlans}
            placeholder={t("interfaceModal.vlanPlaceholder")}
            onChange={setVlans}
            draft={pendingVlan}
            onDraftChange={setPendingVlan}
          />

          {vlanMonSupported && (
            <div className="flex items-center gap-2">
              <Checkbox id="vlan-mon" checked={vlanMon} onCheckedChange={(v) => setVlanMon(!!v)} />
              <Label htmlFor="vlan-mon" className="cursor-pointer">{t("interfaceModal.vlanMonitoring")}</Label>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="ipoe-lua-username">{t("interfaceModal.luaUsername")}</Label>
            <Input id="ipoe-lua-username" value={luaUsername} onChange={(e) => setLuaUsername(e.target.value)} placeholder="getUsername" />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("interfaceModal.externalDhcp")}</h4>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-dhcp-relay">{t("interfaceModal.dhcpRelay")}</Label>
              <Input id="ipoe-dhcp-relay" value={dhcpRelay} onChange={(e) => setDhcpRelay(e.target.value)} placeholder="10.0.0.1" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-giaddr">{t("interfaceModal.giaddr")}</Label>
              <Input id="ipoe-giaddr" value={giaddr} onChange={(e) => setGiaddr(e.target.value)} placeholder="10.0.0.2" />
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{isEdit ? tc("saving") : t("adding")}</> : isEdit ? tc("saveChanges") : tc("addInterface")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
