"use client";

import { NONE_SENTINEL } from "@/lib/named-list-select-options";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { OspfArea, OspfInterface, OspfCapabilities } from "@/lib/api/ospf";
import {
  ospfAreaModeProblem,
  ospfAuthDraft,
  ospfAuthFromDraft,
  ospfAuthProblem,
  ospfInterfaceProblem,
  ospfPassiveMode,
  ospfRange,
  type OspfAuthDraft,
  type OspfPassiveMode,
} from "@/lib/api/ospf-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { text, textOrNull } from "@/lib/save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { OspfAuthFields } from "./OspfAuthFields";
import { useOspfAuthProblemText } from "./useOspfAuthProblemText";
import { useOspfProblemText } from "./useOspfProblemText";
import { useTranslations } from "next-intl";

interface OspfInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (config: OspfInterface) => Promise<void>;
  existingInterface?: OspfInterface | null;
  capabilities?: OspfCapabilities | null;
  bfdProfileNames: string[];
  /** Areas of this OSPF instance; the area leaf names one of them. */
  areas: OspfArea[];
  /** Interfaces already under this OSPF instance; Add does not offer them. */
  interfaces: OspfInterface[];
  /** When set (a VRF), Add offers only these interfaces: the VRF's members. */
  memberInterfaces?: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function OspfInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  capabilities,
  bfdProfileNames,
  areas,
  interfaces,
  memberInterfaces,
}: OspfInterfaceModalProps) {
  const t = useTranslations("ospf");
  const tc = useTranslations("common");
  const authProblemText = useOspfAuthProblemText();
  const problemText = useOspfProblemText();
  const isEditMode = !!existingInterface;
  const showRetransmitWindow = capabilities?.features?.interfaces?.retransmit_window === true;
  // Interface ldp-sync runs only in the default VRF.
  const ldpSyncSupported = capabilities?.features?.ldp_sync?.supported === true;
  const areaIds = areas.map((a) => a.area_id);
  const configuredInterfaces = interfaces.map((i) => i.name);
  const networkTypes = capabilities?.features?.interfaces?.network_types || [];
  const authModes = capabilities?.features?.interfaces?.authentication_modes || [];

  const [name, setName] = useState(existingInterface?.name ?? "");
  const [area, setArea] = useState(existingInterface?.area ?? "");
  const [cost, setCost] = useState(text(existingInterface?.cost));
  const [priority, setPriority] = useState(text(existingInterface?.priority));
  const [helloInterval, setHelloInterval] = useState(text(existingInterface?.hello_interval));
  const [deadInterval, setDeadInterval] = useState(text(existingInterface?.dead_interval));
  const [helloMultiplier, setHelloMultiplier] = useState(text(existingInterface?.hello_multiplier));
  const [retransmitInterval, setRetransmitInterval] = useState(text(existingInterface?.retransmit_interval));
  const [retransmitWindow, setRetransmitWindow] = useState(text(existingInterface?.retransmit_window));
  const [transmitDelay, setTransmitDelay] = useState(text(existingInterface?.transmit_delay));
  const [network, setNetwork] = useState(existingInterface?.network ?? "");
  const [passive, setPassive] = useState<OspfPassiveMode>(ospfPassiveMode(existingInterface));
  const [bfd, setBfd] = useState(existingInterface?.bfd ?? false);
  const [bfdProfile, setBfdProfile] = useState(existingInterface?.bfd_profile ?? "");
  const [mtuIgnore, setMtuIgnore] = useState(existingInterface?.mtu_ignore ?? false);
  const [ldpSync, setLdpSync] = useState(existingInterface?.ldp_sync ?? false);
  const [ldpSyncDisable, setLdpSyncDisable] = useState(existingInterface?.ldp_sync_disable ?? false);
  const [ldpSyncHolddown, setLdpSyncHolddown] = useState(text(existingInterface?.ldp_sync_holddown));
  const [bandwidth, setBandwidth] = useState(text(existingInterface?.bandwidth));
  const [auth, setAuth] = useState<OspfAuthDraft>(ospfAuthDraft(existingInterface?.authentication));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => onOpenChange(false);

  // Closing mid-save would drop the commit result; wait for it.
  const handleOpenChange = (next: boolean) => {
    if (!next && !loading) handleClose();
  };

  const buildConfig = (): OspfInterface => ({
    name: name.trim(),
    area: area.trim() || null,
    cost: textOrNull(cost),
    priority: textOrNull(priority),
    hello_interval: textOrNull(helloInterval),
    dead_interval: textOrNull(deadInterval),
    hello_multiplier: textOrNull(helloMultiplier),
    retransmit_interval: textOrNull(retransmitInterval),
    retransmit_window: showRetransmitWindow ? textOrNull(retransmitWindow) : null,
    transmit_delay: textOrNull(transmitDelay),
    network: network || null,
    passive: passive === "passive",
    passive_disable: passive === "disable",
    bfd,
    bfd_profile: bfd ? bfdProfile || null : null,
    mtu_ignore: mtuIgnore,
    bandwidth: textOrNull(bandwidth),
    authentication: ospfAuthFromDraft(auth),
    ldp_sync: ldpSync,
    ldp_sync_disable: ldpSync && ldpSyncDisable,
    ldp_sync_holddown: ldpSync ? textOrNull(ldpSyncHolddown) : null,
  });

  const validateForm = (config: OspfInterface): string | null => {
    if (!config.name) return t("interfaceModal.selectInterface");
    const ifaceProblem = ospfInterfaceProblem(config, capabilities, {
      retransmitWindow: showRetransmitWindow,
      ldpSync: ldpSyncSupported,
    });
    if (ifaceProblem) return problemText(ifaceProblem);
    const authProblem = ospfAuthProblem(existingInterface?.authentication, auth, capabilities);
    if (authProblem) return authProblemText(authProblem);
    const modeProblem = ospfAreaModeProblem(areas, [...interfaces.filter((i) => i.name !== config.name), config]);
    if (modeProblem) return t(`validation.${modeProblem}`);
    return null;
  };

  const handleSubmit = async () => {
    const config = buildConfig();
    const validationError = validateForm(config);
    if (validationError) {
      setError(validationError);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(config);
      handleClose();
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("interfaceModal.titleEdit") : t("interfaceModal.titleAdd")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("interfaceModal.descriptionEdit", { name: existingInterface?.name ?? "" })
              : t("interfaceModal.descriptionAdd")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto pr-4">
          <div className="space-y-6 pb-2">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="ospf-iface-name">{t("fields.interface")}</Label>
                <InterfaceSelect
                  value={name}
                  onValueChange={setName}
                  disabled={isEditMode}
                  id="ospf-iface-name"
                  className={isEditMode ? "bg-muted" : ""}
                  filter={(iface) =>
                    isEditMode ||
                    (!configuredInterfaces.includes(iface.name) &&
                      (memberInterfaces === undefined || memberInterfaces.includes(iface.name)))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ospf-iface-area">{t("fields.area")}</Label>
                <NamedListSelect id="ospf-iface-area" value={area} names={areaIds} onValueChange={setArea} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ospf-iface-network">{t("fields.networkType")}</Label>
                <Select value={network || NONE_SENTINEL} onValueChange={(v) => setNetwork(v === NONE_SENTINEL ? "" : v)}>
                  <SelectTrigger id="ospf-iface-network">
                    <SelectValue placeholder={tc("default")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                    {networkTypes.map((nt) => (
                      <SelectItem key={nt} value={nt}>{nt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("interfaceModal.costAndPriority")}</h4>
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  id="ospf-iface-cost"
                  label={t("fields.cost")}
                  value={cost}
                  onChange={setCost}
                  range={ospfRange(capabilities, "cost")}
                />
                <NumberField
                  id="ospf-iface-priority"
                  label={t("fields.priority")}
                  value={priority}
                  onChange={setPriority}
                  range={ospfRange(capabilities, "priority")}
                />
                <NumberField
                  id="ospf-iface-bandwidth"
                  label={t("interfaceModal.bandwidth")}
                  value={bandwidth}
                  onChange={setBandwidth}
                  range={ospfRange(capabilities, "bandwidth")}
                  placeholder={t("interfaceModal.bandwidthPlaceholder")}
                />
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("interfaceModal.timers")}</h4>
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  id="ospf-iface-hello"
                  label={t("interfaceModal.helloInterval")}
                  value={helloInterval}
                  onChange={setHelloInterval}
                  range={ospfRange(capabilities, "hello_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                <NumberField
                  id="ospf-iface-dead"
                  label={t("interfaceModal.deadInterval")}
                  value={deadInterval}
                  onChange={setDeadInterval}
                  range={ospfRange(capabilities, "dead_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                <NumberField
                  id="ospf-iface-hello-multiplier"
                  label={t("interfaceModal.helloMultiplier")}
                  value={helloMultiplier}
                  onChange={setHelloMultiplier}
                  range={ospfRange(capabilities, "hello_multiplier")}
                />
                <NumberField
                  id="ospf-iface-retransmit"
                  label={t("interfaceModal.retransmitInterval")}
                  value={retransmitInterval}
                  onChange={setRetransmitInterval}
                  range={ospfRange(capabilities, "retransmit_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                {showRetransmitWindow && (
                  <NumberField
                    id="ospf-iface-retransmit-window"
                    label={t("interfaceModal.retransmitWindow")}
                    value={retransmitWindow}
                    onChange={setRetransmitWindow}
                    range={ospfRange(capabilities, "retransmit_window")}
                    placeholder={t("interfaceModal.packets")}
                  />
                )}
                <NumberField
                  id="ospf-iface-transmit-delay"
                  label={t("interfaceModal.transmitDelay")}
                  value={transmitDelay}
                  onChange={setTransmitDelay}
                  range={ospfRange(capabilities, "transmit_delay")}
                  placeholder={t("interfaceModal.seconds")}
                />
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("fields.options")}</h4>
              <div className="space-y-2">
                <Label htmlFor="ospf-iface-passive">{t("fields.passive")}</Label>
                <Select value={passive || NONE_SENTINEL} onValueChange={(v) => setPassive(v === NONE_SENTINEL ? "" : (v as OspfPassiveMode))}>
                  <SelectTrigger id="ospf-iface-passive">
                    <SelectValue placeholder={tc("default")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                    <SelectItem value="passive">{t("fields.passive")}</SelectItem>
                    <SelectItem value="disable">{t("interfaceModal.passiveDisable")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center space-x-3 rounded-lg border p-3">
                  <Checkbox id="ospf-iface-bfd" checked={bfd} onCheckedChange={(checked) => setBfd(checked === true)} />
                  <Label htmlFor="ospf-iface-bfd" className="cursor-pointer text-sm">{t("fields.bfd")}</Label>
                </div>
                <div className="flex items-center space-x-3 rounded-lg border p-3">
                  <Checkbox id="ospf-iface-mtu-ignore" checked={mtuIgnore} onCheckedChange={(checked) => setMtuIgnore(checked === true)} />
                  <Label htmlFor="ospf-iface-mtu-ignore" className="cursor-pointer text-sm">{t("interfaceModal.mtuIgnore")}</Label>
                </div>
                {ldpSyncSupported && (
                  <div className="flex items-center space-x-3 rounded-lg border p-3">
                    <Checkbox id="ospf-iface-ldp-sync" checked={ldpSync} onCheckedChange={(checked) => setLdpSync(checked === true)} />
                    <Label htmlFor="ospf-iface-ldp-sync" className="cursor-pointer text-sm">{t("interfaceModal.ldpSync")}</Label>
                  </div>
                )}
                {ldpSyncSupported && ldpSync && (
                  <div className="flex items-center space-x-3 rounded-lg border p-3">
                    <Checkbox
                      id="ospf-iface-ldp-sync-disable"
                      checked={ldpSyncDisable}
                      onCheckedChange={(checked) => setLdpSyncDisable(checked === true)}
                    />
                    <Label htmlFor="ospf-iface-ldp-sync-disable" className="cursor-pointer text-sm">
                      {t("interfaceModal.disableLdpSync")}
                    </Label>
                  </div>
                )}
              </div>
              {bfd && (
                <div className="space-y-2">
                  <Label htmlFor="ospf-iface-bfd-profile">{t("interfaceModal.bfdProfile")}</Label>
                  <NamedListSelect
                    id="ospf-iface-bfd-profile"
                    value={bfdProfile}
                    names={bfdProfileNames}
                    onValueChange={setBfdProfile}
                  />
                </div>
              )}
              {ldpSyncSupported && ldpSync && (
                <NumberField
                  id="ospf-iface-ldp-sync-holddown"
                  label={t("interfaceModal.ldpSyncHolddown")}
                  value={ldpSyncHolddown}
                  onChange={setLdpSyncHolddown}
                  range={ospfRange(capabilities, "ldp_sync_holddown")}
                  placeholder={t("interfaceModal.seconds")}
                />
              )}
            </div>

            <OspfAuthFields idPrefix="ospf-iface" draft={auth} onChange={setAuth} modes={authModes} />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : tc("creating")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              tc("addInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
