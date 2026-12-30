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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Loader2, Settings } from "lucide-react";
import { ipsecService, IPSecCapabilities, RAConnection } from "@/lib/api/ipsec";
import {
  settingsDraft,
  settingsProblem,
  type SettingsCurrent,
  type SettingsDraft,
} from "@/lib/api/ipsec-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPSecCapabilities;
  current: SettingsCurrent;
  /** The remote-access connections: one with the `dhcp` pool keeps the DHCP server. */
  connections: RAConnection[];
}

/** Mounted with a fresh key on every open, so the fields start from the settings on screen. */
export function SettingsModal({ open, onOpenChange, onSuccess, capabilities, current, connections }: SettingsModalProps) {
  const t = useTranslations("ipsecSettings");
  const tp = useTranslations("ipsec");
  const tc = useTranslations("common");
  const retransmission = capabilities.features.retransmission_options.supported;
  const [draft, setDraft] = useState<SettingsDraft>(() => settingsDraft(current));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SettingsDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const toggleSubsystem = (name: string, checked: boolean) =>
    setDraft((prev) => ({
      ...prev,
      log_subsystems: checked ? [...prev.log_subsystems, name] : prev.log_subsystems.filter((s) => s !== name),
    }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = settingsProblem(current, draft, capabilities.ranges, retransmission, connections);
    if (issue) {
      const { problem, params } = issue;
      const retransmission = (error: string) => tc("rowError", { name: tp("page.settings.retransmission"), error });
      switch (problem) {
        case "dhcpServerInUse": setError(tp("modal.dhcpServerInUse", params)); break;
        case "dhcpServerInvalid": setError(tp("modal.ipv4Invalid", params)); break;
        case "radiusTimeoutRange":
          setError(tc("rangeError", { field: tp("page.settings.radiusTimeout"), ...params }));
          break;
        case "retransmissionAttemptsRange":
          setError(retransmission(tc("rangeError", { field: tp("page.settings.attempts"), ...params })));
          break;
        case "retransmissionBaseRange":
          setError(retransmission(tc("decimalRangeError", { field: tp("page.settings.base"), ...params })));
          break;
        case "retransmissionTimeoutRange":
          setError(retransmission(tc("rangeError", { field: tp("page.settings.timeout"), ...params })));
          break;
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipsecService.updateSettings(current, draft, retransmission);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("settings.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  const ipsec = capabilities.features.ipsec;
  const flags: { id: string; key: keyof SettingsDraft; label: string }[] = [
    { id: "ipsec-disable-route-autoinstall", key: "disable_route_autoinstall", label: tp("page.settings.disableRouteAutoinstall") },
    { id: "ipsec-flexvpn", key: "flexvpn", label: tp("page.settings.flexvpn") },
    { id: "ipsec-virtual-ip", key: "virtual_ip", label: tp("page.settings.virtualIp") },
    { id: "ipsec-disable-uniqreqids", key: "disable_uniqreqids", label: tp("page.settings.disableUniqReqIds") },
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("settings.title")}
          </DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <fieldset disabled={loading} className="space-y-6">
            <div className="space-y-3">
              <p className="text-sm font-medium">{tp("page.settings.options")}</p>
              {flags.map(({ id, key, label }) => (
                <div key={id} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={draft[key] as boolean}
                    onCheckedChange={(c) => update({ [key]: c === true })}
                  />
                  <Label htmlFor={id} className="cursor-pointer text-sm">{label}</Label>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <Label htmlFor="ipsec-interfaces">{tp("page.settings.interfaces")}</Label>
              <InterfaceMultiSelect
                id="ipsec-interfaces"
                values={draft.interfaces}
                onChange={(interfaces) => update({ interfaces })}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipsec-options-interface">{tp("page.settings.optionsInterface")}</Label>
              <InterfaceSelect
                id="ipsec-options-interface"
                value={draft.options_interface}
                onValueChange={(options_interface) => update({ options_interface })}
                noneOption={{ label: tc("none"), value: "" }}
                disabled={loading}
              />
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium">{tp("page.settings.logging")}</p>
              <div className="space-y-2">
                <Label htmlFor="ipsec-log-level">{tp("page.settings.level")}</Label>
                <NamedListSelect
                  id="ipsec-log-level"
                  value={draft.log_level}
                  names={ipsec.log_levels}
                  onValueChange={(log_level) => update({ log_level })}
                  noneLabel={tc("default")}
                  disabled={loading}
                />
              </div>
              <div role="group" aria-labelledby="ipsec-subsystems" className="space-y-2">
                <p id="ipsec-subsystems" className="text-sm">{tp("page.settings.subsystems")}</p>
                <div className="grid grid-cols-4 gap-2">
                  {ipsec.log_subsystems.map((name) => (
                    <div key={name} className="flex items-center gap-1.5">
                      <Checkbox
                        id={`ipsec-subsystem-${name}`}
                        checked={draft.log_subsystems.includes(name)}
                        onCheckedChange={(c) => toggleSubsystem(name, c === true)}
                      />
                      <Label htmlFor={`ipsec-subsystem-${name}`} className="cursor-pointer text-xs font-mono">{name}</Label>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium">{tp("page.tabs.remoteAccess")}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="ipsec-ra-dhcp-interface">{tp("page.settings.dhcpInterface")}</Label>
                  <InterfaceSelect
                    id="ipsec-ra-dhcp-interface"
                    value={draft.dhcp_interface}
                    onValueChange={(dhcp_interface) => update({ dhcp_interface })}
                    noneOption={{ label: tc("none"), value: "" }}
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ipsec-ra-dhcp-server">{tp("page.settings.dhcpServer")}</Label>
                  <Input
                    id="ipsec-ra-dhcp-server"
                    value={draft.dhcp_server}
                    onChange={(e) => update({ dhcp_server: e.target.value })}
                    placeholder={tp("modal.examplePlaceholder", { example: "192.0.2.1" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ipsec-ra-nas-identifier">{tp("page.settings.nasIdentifier")}</Label>
                  <Input
                    id="ipsec-ra-nas-identifier"
                    value={draft.nas_identifier}
                    onChange={(e) => update({ nas_identifier: e.target.value })}
                  />
                </div>
                <NumberField
                  id="ipsec-ra-radius-timeout"
                  label={tp("page.settings.radiusTimeout")}
                  value={draft.radius_timeout}
                  onChange={(radius_timeout) => update({ radius_timeout })}
                  range={capabilities.ranges.radius_timeout}
                />
              </div>
            </div>

            {retransmission && (
              <div className="space-y-3">
                <p className="text-sm font-medium">{tp("page.settings.retransmission")}</p>
                <div className="grid grid-cols-3 gap-3">
                  <NumberField
                    id="ipsec-retransmission-attempts"
                    label={tp("page.settings.attempts")}
                    value={draft.retransmission_attempts}
                    onChange={(retransmission_attempts) => update({ retransmission_attempts })}
                    range={capabilities.ranges.retransmission_attempts}
                  />
                  <NumberField
                    id="ipsec-retransmission-base"
                    label={tp("page.settings.base")}
                    value={draft.retransmission_base}
                    onChange={(retransmission_base) => update({ retransmission_base })}
                    range={capabilities.ranges.retransmission_base}
                    decimal
                  />
                  <NumberField
                    id="ipsec-retransmission-timeout"
                    label={tp("page.settings.timeout")}
                    value={draft.retransmission_timeout}
                    onChange={(retransmission_timeout) => update({ retransmission_timeout })}
                    range={capabilities.ranges.retransmission_timeout}
                  />
                </div>
              </div>
            )}
          </fieldset>
        </form>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
