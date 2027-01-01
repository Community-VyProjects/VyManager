"use client";

import { useState } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Network } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEConfigResponse, IPoEInterface } from "@/lib/api/ipoe-server";
import { interfaceProblem, type IPoEInterfaceDraft } from "@/lib/api/ipoe-server-save-ops";
import { isModeProblem } from "@/lib/api/accel-ppp-rules";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { caughtMessage } from "@/lib/api-error";

interface InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingInterface: IPoEInterface | null;
  capabilities: IPoECapabilities;
  config: IPoEConfigResponse;
}

/** Mounted with a fresh key on every open, so the fields start from the interface on screen. */
export function InterfaceModal({
  open,
  onOpenChange,
  onSuccess,
  existingInterface,
  capabilities,
  config,
}: InterfaceModalProps) {
  const t = useTranslations("ipoeServer");
  const ta = useTranslations("accelPpp");
  const tc = useTranslations("common");
  const isEdit = !!existingInterface;
  // Already under the server: the Add picker leaves them out.
  const configuredInterfaces = config.interfaces.map((iface) => iface.interface);

  const [ifaceName, setIfaceName] = useState(existingInterface?.interface || "");
  // Empty mode, network and start-session leave the leaf unset (lab default).
  const [mode, setMode] = useState(existingInterface?.mode || "");
  const [network, setNetwork] = useState(existingInterface?.network || "");
  const [startSession, setStartSession] = useState(existingInterface?.start_session || "");
  const [clientSubnet, setClientSubnet] = useState(existingInterface?.client_subnet || "");
  const [vlans, setVlans] = useState<string[]>(existingInterface?.vlans || []);
  // Text still in the VLAN add box; saved with the list so a typed VLAN is not lost.
  const [vlanDraft, setVlanDraft] = useState("");
  const [vlanMon, setVlanMon] = useState(existingInterface?.vlan_mon || false);
  const [luaUsername, setLuaUsername] = useState(existingInterface?.lua_username || "");
  const [dhcpRelay, setDhcpRelay] = useState(existingInterface?.external_dhcp?.dhcp_relay || "");
  const [giaddr, setGiaddr] = useState(existingInterface?.external_dhcp?.giaddr || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const vlanMonSupported = capabilities.features.vlan_mon;
  const values = capabilities.values;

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
      vlans: withDraftValue(vlans, vlanDraft),
      vlan_mon: vlanMonSupported && vlanMon,
      lua_username: luaUsername,
      dhcp_relay: dhcpRelay,
      giaddr,
    };
    const issue = interfaceProblem(existingInterface, draft, capabilities.ranges, config);
    if (issue) {
      const { problem, params } = issue;
      // "Interface name is required" is the shared common text.
      if (problem === "interfaceRequired") setError(tc("interfaceNameRequired"));
      else setError(isModeProblem(problem) ? ta(problem, params) : t(`interfaceModal.${problem}`, params));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.saveInterface(existingInterface, draft, vlanMonSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("interfaceModal.saveFailed")));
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

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-interface">{t("interfaceModal.interfaceName")}</Label>
            {isEdit ? (
              <Input id="ipoe-interface" value={ifaceName} disabled />
            ) : (
              <InterfaceSelect
                id="ipoe-interface"
                value={ifaceName}
                onValueChange={setIfaceName}
                filter={(iface) => !configuredInterfaces.includes(iface.name)}
                disabled={loading}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-interface-mode">{t("interfaces.mode")}</Label>
              <NamedListSelect
                id="ipoe-interface-mode"
                value={mode}
                names={values.interface_modes}
                onValueChange={setMode}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-interface-network">{t("interfaces.network")}</Label>
              <NamedListSelect
                id="ipoe-interface-network"
                value={network}
                names={values.interface_networks}
                onValueChange={setNetwork}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ipoe-start-session">{t("interfaces.startSession")}</Label>
            <NamedListSelect
              id="ipoe-start-session"
              value={startSession}
              names={values.start_session}
              onValueChange={setStartSession}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ipoe-client-subnet">{t("interfaces.clientSubnet")}</Label>
            <Input
              id="ipoe-client-subnet"
              value={clientSubnet}
              onChange={(e) => setClientSubnet(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "192.168.100.0/24" })}
            />
          </div>

          <MultiValueInput
            id="ipoe-interface-vlans"
            label={tc("shown.vlans")}
            values={vlans}
            placeholder={t("interfaceModal.vlanPlaceholder")}
            onChange={editList(setVlans)}
            draft={vlanDraft}
            onDraftChange={editList(setVlanDraft)}
          />

          {vlanMonSupported && (
            <div className="flex items-center gap-2">
              <Checkbox id="ipoe-vlan-mon" checked={vlanMon} onCheckedChange={(v) => setVlanMon(!!v)} />
              <Label htmlFor="ipoe-vlan-mon" className="cursor-pointer">{t("interfaceModal.vlanMonitoring")}</Label>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="ipoe-lua-username">{t("interfaceModal.luaUsername")}</Label>
            <Input
              id="ipoe-lua-username"
              value={luaUsername}
              onChange={(e) => setLuaUsername(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "getUsername" })}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("interfaceModal.externalDhcp")}</h4>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-dhcp-relay">{t("interfaceModal.dhcpRelay")}</Label>
              <Input
                id="ipoe-dhcp-relay"
                value={dhcpRelay}
                onChange={(e) => setDhcpRelay(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-giaddr">{t("interfaceModal.giaddr")}</Label>
              <Input
                id="ipoe-giaddr"
                value={giaddr}
                onChange={(e) => setGiaddr(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "10.0.0.2" })}
              />
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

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
