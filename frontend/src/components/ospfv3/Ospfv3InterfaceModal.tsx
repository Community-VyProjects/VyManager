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
import type { Ospfv3Interface, Ospfv3Capabilities } from "@/lib/api/ospfv3";
import { ospfv3InterfaceProblem, ospfv3Range } from "@/lib/api/ospfv3-save-ops";
import { parseWhole } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { useTranslations } from "next-intl";
import { text, textOrNull } from "@/lib/save-ops";
import { useOspfv3ProblemText } from "./useOspfv3ProblemText";

interface Ospfv3InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (config: Ospfv3Interface) => Promise<void>;
  existingInterface?: Ospfv3Interface | null;
  capabilities?: Ospfv3Capabilities | null;
  bfdProfileNames: string[];
  /** Area IDs the area leaf can name (protocols ospfv3 area). */
  areaIds: string[];
  /** Interfaces already under protocols ospfv3; Add does not offer them. */
  configuredInterfaces: string[];
  /** When set (a VRF), Add offers only these interfaces: the VRF's members. */
  memberInterfaces?: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function Ospfv3InterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  capabilities,
  bfdProfileNames,
  areaIds,
  configuredInterfaces,
  memberInterfaces,
}: Ospfv3InterfaceModalProps) {
  const t = useTranslations("ospfv3");
  const tc = useTranslations("common");
  const problemText = useOspfv3ProblemText();
  const isEditMode = !!existingInterface;
  const networkTypes = capabilities?.features?.interfaces?.network_types || [];

  const [name, setName] = useState(existingInterface?.name ?? "");
  const [area, setArea] = useState(existingInterface?.area ?? "");
  const [cost, setCost] = useState(text(existingInterface?.cost));
  const [priority, setPriority] = useState(text(existingInterface?.priority));
  const [helloInterval, setHelloInterval] = useState(text(existingInterface?.hello_interval));
  const [deadInterval, setDeadInterval] = useState(text(existingInterface?.dead_interval));
  const [retransmitInterval, setRetransmitInterval] = useState(text(existingInterface?.retransmit_interval));
  const [transmitDelay, setTransmitDelay] = useState(text(existingInterface?.transmit_delay));
  const [network, setNetwork] = useState(existingInterface?.network ?? "");
  const [passive, setPassive] = useState(existingInterface?.passive ?? false);
  const [bfd, setBfd] = useState(existingInterface?.bfd ?? false);
  const [bfdProfile, setBfdProfile] = useState(existingInterface?.bfd_profile ?? "");
  const [mtuIgnore, setMtuIgnore] = useState(existingInterface?.mtu_ignore ?? false);
  const [ifmtu, setIfmtu] = useState(text(existingInterface?.ifmtu));
  const [instanceId, setInstanceId] = useState(text(existingInterface?.instance_id));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => onOpenChange(false);

  // Closing mid-save would drop the commit result; wait for it.
  const handleOpenChange = (next: boolean) => {
    if (!next && !loading) handleClose();
  };

  const buildConfig = (): Ospfv3Interface => ({
    name: name.trim(),
    area: textOrNull(area),
    cost: parseWhole(cost),
    priority: parseWhole(priority),
    hello_interval: parseWhole(helloInterval),
    dead_interval: parseWhole(deadInterval),
    retransmit_interval: parseWhole(retransmitInterval),
    transmit_delay: parseWhole(transmitDelay),
    network: network || null,
    passive,
    bfd,
    bfd_profile: bfd ? bfdProfile || null : null,
    mtu_ignore: mtuIgnore,
    ifmtu: parseWhole(ifmtu),
    instance_id: parseWhole(instanceId),
  });

  const handleSubmit = async () => {
    const config = buildConfig();
    const problem = ospfv3InterfaceProblem(config, capabilities);
    if (problem) {
      setError(problemText(problem));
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
                <Label htmlFor="ospfv3-iface-name">{t("fields.interface")}</Label>
                <InterfaceSelect
                  value={name}
                  onValueChange={setName}
                  disabled={isEditMode}
                  id="ospfv3-iface-name"
                  className={isEditMode ? "bg-muted" : ""}
                  filter={(iface) =>
                    isEditMode ||
                    (!configuredInterfaces.includes(iface.name) &&
                      (memberInterfaces === undefined || memberInterfaces.includes(iface.name)))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ospfv3-iface-area">{t("fields.area")}</Label>
                <NamedListSelect id="ospfv3-iface-area" value={area} names={areaIds} onValueChange={setArea} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ospfv3-iface-network">{t("fields.networkType")}</Label>
                <Select value={network || NONE_SENTINEL} onValueChange={(v) => setNetwork(v === NONE_SENTINEL ? "" : v)}>
                  <SelectTrigger id="ospfv3-iface-network">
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
                  id="ospfv3-iface-cost"
                  label={t("fields.cost")}
                  value={cost}
                  onChange={setCost}
                  range={ospfv3Range(capabilities, "cost")}
                />
                <NumberField
                  id="ospfv3-iface-priority"
                  label={t("fields.priority")}
                  value={priority}
                  onChange={setPriority}
                  range={ospfv3Range(capabilities, "priority")}
                />
                <NumberField
                  id="ospfv3-iface-ifmtu"
                  label={t("interfaceModal.interfaceMtu")}
                  value={ifmtu}
                  onChange={setIfmtu}
                  range={ospfv3Range(capabilities, "ifmtu")}
                  placeholder={t("interfaceModal.interfaceMtuPlaceholder")}
                />
                <NumberField
                  id="ospfv3-iface-instance-id"
                  label={t("fields.instanceId")}
                  value={instanceId}
                  onChange={setInstanceId}
                  range={ospfv3Range(capabilities, "instance_id")}
                />
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("interfaceModal.timers")}</h4>
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  id="ospfv3-iface-hello"
                  label={t("interfaceModal.helloInterval")}
                  value={helloInterval}
                  onChange={setHelloInterval}
                  range={ospfv3Range(capabilities, "hello_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                <NumberField
                  id="ospfv3-iface-dead"
                  label={t("interfaceModal.deadInterval")}
                  value={deadInterval}
                  onChange={setDeadInterval}
                  range={ospfv3Range(capabilities, "dead_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                <NumberField
                  id="ospfv3-iface-retransmit"
                  label={t("interfaceModal.retransmitInterval")}
                  value={retransmitInterval}
                  onChange={setRetransmitInterval}
                  range={ospfv3Range(capabilities, "retransmit_interval")}
                  placeholder={t("interfaceModal.seconds")}
                />
                <NumberField
                  id="ospfv3-iface-transmit-delay"
                  label={t("interfaceModal.transmitDelay")}
                  value={transmitDelay}
                  onChange={setTransmitDelay}
                  range={ospfv3Range(capabilities, "transmit_delay")}
                  placeholder={t("interfaceModal.seconds")}
                />
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("fields.options")}</h4>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center space-x-3 rounded-lg border p-3">
                  <Checkbox
                    id="ospfv3-iface-passive"
                    checked={passive}
                    onCheckedChange={(checked) => setPassive(checked === true)}
                  />
                  <Label htmlFor="ospfv3-iface-passive" className="cursor-pointer text-sm">
                    {t("fields.passive")}
                  </Label>
                </div>
                <div className="flex items-center space-x-3 rounded-lg border p-3">
                  <Checkbox
                    id="ospfv3-iface-mtu-ignore"
                    checked={mtuIgnore}
                    onCheckedChange={(checked) => setMtuIgnore(checked === true)}
                  />
                  <Label htmlFor="ospfv3-iface-mtu-ignore" className="cursor-pointer text-sm">
                    {t("interfaceModal.mtuIgnore")}
                  </Label>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-medium">{t("interfaceModal.bfdTitle")}</h4>
              <div className="flex items-center space-x-3 rounded-lg border p-3">
                <Checkbox
                  id="ospfv3-iface-bfd"
                  checked={bfd}
                  onCheckedChange={(checked) => setBfd(checked === true)}
                />
                <Label htmlFor="ospfv3-iface-bfd" className="cursor-pointer text-sm">
                  {t("interfaceModal.enableBfd")}
                </Label>
              </div>
              {bfd && (
                <div className="space-y-2 pl-4 border-l-2 border-muted">
                  <Label htmlFor="ospfv3-iface-bfd-profile">{t("interfaceModal.bfdProfile")}</Label>
                  <NamedListSelect
                    id="ospfv3-iface-bfd-profile"
                    value={bfdProfile}
                    names={bfdProfileNames}
                    onValueChange={setBfdProfile}
                  />
                </div>
              )}
            </div>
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
