"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { Loader2 } from "lucide-react";
import type { IsisCapabilities, IsisInterface } from "@/lib/api/isis";
import type { InterfaceName } from "@/lib/api/show";
import { caughtMessage } from "@/lib/api-error";
import {
  ISIS_FRR_LEVELS,
  ISIS_HELLO_INTERVAL,
  ISIS_HELLO_MULTIPLIER,
  ISIS_INTERFACE_METRIC,
  ISIS_LDP_SYNC_HOLDDOWN,
  ISIS_PRIORITY,
  ISIS_PSNP_INTERVAL,
  ISIS_REMOTE_LFA_MAX_METRIC,
  isisInterfaceForm,
  isisInterfaceProblem,
  isisNetProblem,
  type IsisFrrLevelForm,
  type IsisInterfaceForm,
} from "@/lib/api/isis-save-ops";
import { isisInterfaceFastRerouteSupported } from "@/lib/isis-feature-flags";
import { useIsisProblemText } from "./useIsisProblemText";
import { useTranslations } from "next-intl";

interface IsisInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Commits the form (with the NET when ``needsNet``); the caller reloads.
   * A rejection keeps the modal open.
   */
  onSubmit: (form: IsisInterfaceForm, net: string | null) => Promise<void>;
  existingInterface: IsisInterface | null;
  capabilities: IsisCapabilities | null;
  interfaces: InterfaceName[];
  /** Interfaces already under protocols isis; Add does not offer them. */
  configuredInterfaces: string[];
  /** When set (a VRF), Add offers only these interfaces: the VRF's members. */
  memberInterfaces?: string[];
  bfdProfileNames: string[];
  /** IS-IS has no NET yet: verify needs one in the same commit as the first interface. */
  needsNet: boolean;
}

/** Mount with a fresh ``key`` per open: the form is read once from ``existingInterface``. */
export function IsisInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  capabilities,
  interfaces,
  configuredInterfaces,
  memberInterfaces,
  bfdProfileNames,
  needsNet,
}: IsisInterfaceModalProps) {
  const t = useTranslations("isis");
  const tc = useTranslations("common");
  const problemText = useIsisProblemText();
  const isEdit = !!existingInterface;
  const askNet = needsNet && !isEdit;
  const fastReroute = isisInterfaceFastRerouteSupported(capabilities?.features);

  const [form, setForm] = useState<IsisInterfaceForm>(() => isisInterfaceForm(existingInterface));
  const [net, setNet] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof IsisInterfaceForm>(key: K, value: IsisInterfaceForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setLevel = (key: "level1" | "level2", patch: Partial<IsisFrrLevelForm>) =>
    setForm((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  // LFA excludes name other circuits of this instance: in a VRF, its members only.
  const otherInterfaces = interfaces.filter(
    (i) => i.name !== form.name && (memberInterfaces === undefined || memberInterfaces.includes(i.name)),
  );

  const handleSubmit = async () => {
    const problem = (askNet ? isisNetProblem(net, true) : null)
      ?? isisInterfaceProblem(existingInterface, form, { fastReroute });
    if (problem) {
      setError(problemText(problem));
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await onSubmit(form, askNet ? net : null);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("interfaceModal.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const check = (id: string, label: string, checked: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("interfaceModal.titleEdit") : t("interfaceModal.titleAdd")}</DialogTitle>
          <DialogDescription>{t("interfaceModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="min-w-0">
          <Tabs defaultValue="basic">
            <TabsList className="w-full">
              <TabsTrigger value="basic" className="flex-1">{t("interfaceModal.tabBasic")}</TabsTrigger>
              <TabsTrigger value="timers" className="flex-1">{t("interfaceModal.tabTimers")}</TabsTrigger>
              <TabsTrigger value="auth" className="flex-1">{t("interfaceModal.tabAuthentication")}</TabsTrigger>
              {fastReroute && (
                <TabsTrigger value="frr" className="flex-1">{t("interfaceModal.tabFastReroute")}</TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="basic" className="space-y-4 mt-4">
              {askNet && (
                <div className="space-y-2">
                  <Label htmlFor="isis-iface-net">{t("overview.net")}</Label>
                  <Input
                    id="isis-iface-net"
                    value={net}
                    onChange={(e) => setNet(e.target.value)}
                    placeholder={t("overview.netPlaceholder")}
                    className="font-mono"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="isis-iface-name">{t("fields.interface")}</Label>
                <InterfaceSelect
                  id="isis-iface-name"
                  value={form.name}
                  onValueChange={(v) => set("name", v)}
                  disabled={isEdit || saving}
                  className={isEdit ? "bg-muted" : ""}
                  interfaces={
                    isEdit
                      ? interfaces
                      : interfaces.filter(
                          (i) =>
                            !configuredInterfaces.includes(i.name) &&
                            (memberInterfaces === undefined || memberInterfaces.includes(i.name)),
                        )
                  }
                  placeholder={tc("selectInterface")}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="isis-iface-circuit">{t("fields.circuitType")}</Label>
                <NamedListSelect
                  id="isis-iface-circuit"
                  value={form.circuit_type}
                  names={capabilities?.circuit_type_values || []}
                  disabled={saving}
                  onValueChange={(v) => set("circuit_type", v)}
                  noneLabel={t("interfaceModal.circuitTypePlaceholder")}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  id="isis-iface-metric"
                  label={t("fields.metric")}
                  value={form.metric}
                  onChange={(v) => set("metric", v)}
                  range={ISIS_INTERFACE_METRIC}
                  placeholder={tc("default")}
                />
                <NumberField
                  id="isis-iface-priority"
                  label={t("interfaceModal.priorityDr")}
                  value={form.priority}
                  onChange={(v) => set("priority", v)}
                  range={ISIS_PRIORITY}
                  placeholder={t("fields.defaultValue", { value: "64" })}
                />
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-3">
                {check("isis-iface-passive", t("interfaceModal.passiveSuppress"), form.passive, (v) => set("passive", v))}
                {check("isis-iface-p2p", t("interfaceModal.pointToPoint"), form.point_to_point, (v) => set("point_to_point", v))}
                {check("isis-iface-bfd", t("interfaceModal.bfd"), form.bfd, (v) => set("bfd", v))}
                {check("isis-iface-hello-padding", t("interfaceModal.helloPadding"), form.hello_padding,
                  (v) => set("hello_padding", v))}
              </div>

              <div className="space-y-2">
                <Label htmlFor="isis-iface-bfd-profile">{t("interfaceModal.bfdProfile")}</Label>
                <NamedListSelect
                  id="isis-iface-bfd-profile"
                  value={form.bfd_profile}
                  names={bfdProfileNames}
                  onValueChange={(v) => set("bfd_profile", v)}
                  disabled={saving || !form.bfd}
                />
              </div>
            </TabsContent>

            <TabsContent value="timers" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  id="isis-iface-hello"
                  label={t("interfaceModal.helloInterval")}
                  value={form.hello_interval}
                  onChange={(v) => set("hello_interval", v)}
                  range={ISIS_HELLO_INTERVAL}
                  placeholder={t("fields.defaultValue", { value: "3" })}
                />
                <NumberField
                  id="isis-iface-multiplier"
                  label={t("interfaceModal.helloMultiplier")}
                  value={form.hello_multiplier}
                  onChange={(v) => set("hello_multiplier", v)}
                  range={ISIS_HELLO_MULTIPLIER}
                  placeholder={t("fields.defaultValue", { value: "10" })}
                />
                <NumberField
                  id="isis-iface-psnp"
                  label={t("interfaceModal.psnpInterval")}
                  value={form.psnp_interval}
                  onChange={(v) => set("psnp_interval", v)}
                  range={ISIS_PSNP_INTERVAL}
                  placeholder={t("fields.defaultValue", { value: "2" })}
                />
                <NumberField
                  id="isis-iface-ldp-holddown"
                  label={t("fields.ldpSyncHolddown")}
                  value={form.ldp_sync_holddown}
                  onChange={(v) => set("ldp_sync_holddown", v)}
                  range={ISIS_LDP_SYNC_HOLDDOWN}
                  placeholder={tc("notSet")}
                />
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-3">
                {check("isis-iface-no-3way", t("interfaceModal.disableThreeWayHandshake"), form.no_three_way_handshake,
                  (v) => set("no_three_way_handshake", v))}
                {check("isis-iface-ldp-disable", t("interfaceModal.disableLdpSync"), form.ldp_sync_disable,
                  (v) => set("ldp_sync_disable", v))}
              </div>
            </TabsContent>

            <TabsContent value="auth" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="isis-iface-pw-md5">{t("password.md5")}</Label>
                <SecretInput
                  id="isis-iface-pw-md5"
                  value={form.password_md5}
                  onChange={(e) => set("password_md5", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="isis-iface-pw-plain">{t("password.plaintext")}</Label>
                <SecretInput
                  id="isis-iface-pw-plain"
                  value={form.password_plaintext}
                  onChange={(e) => set("password_plaintext", e.target.value)}
                />
              </div>
            </TabsContent>

            {fastReroute && (
              <TabsContent value="frr" className="space-y-4 mt-4">
                <h4 className="text-sm font-medium">{t("interfaceModal.lfaTitle")}</h4>
                {ISIS_FRR_LEVELS.map(({ key, n }) => {
                  const lvl = form[key];
                  return (
                    <div key={key} className="space-y-3">
                      <div className="space-y-3 pl-4">
                        {check(`isis-lfa-${n}`, t(n === 1 ? "interfaceModal.enableLfaL1" : "interfaceModal.enableLfaL2"),
                          lvl.lfa, (v) => setLevel(key, { lfa: v }))}
                        <div className="space-y-2">
                          <Label htmlFor={`isis-lfa-${n}-exclude`}>{t("interfaceModal.excludeInterfaces")}</Label>
                          <InterfaceMultiSelect
                            disabled={saving}
                            id={`isis-lfa-${n}-exclude`}
                            values={lvl.exclude}
                            onChange={(values) => setLevel(key, { exclude: values })}
                            interfaces={otherInterfaces}
                          />
                        </div>
                        {check(`isis-rlfa-${n}`,
                          t(n === 1 ? "interfaceModal.enableRemoteLfaL1" : "interfaceModal.enableRemoteLfaL2"),
                          lvl.remoteLfa, (v) => setLevel(key, { remoteLfa: v }))}
                        <div className="pl-6 grid grid-cols-2 gap-3">
                          <NumberField
                            id={`isis-rlfa-${n}-metric`}
                            label={t("interfaceModal.maxMetric")}
                            value={lvl.remoteMaxMetric}
                            onChange={(v) => setLevel(key, { remoteMaxMetric: v })}
                            range={ISIS_REMOTE_LFA_MAX_METRIC}
                            placeholder={t("interfaceModal.unlimited")}
                            disabled={!lvl.remoteLfa}
                            className="space-y-1"
                            labelClassName="text-xs"
                          />
                          <div className="flex items-end pb-1">
                            {check(`isis-rlfa-${n}-ldp`, t("interfaceModal.mplsLdpTunnel"), lvl.remoteTunnelMplsLdp,
                              (v) => setLevel(key, { remoteTunnelMplsLdp: v }), !lvl.remoteLfa)}
                          </div>
                        </div>
                      </div>
                      <Separator />
                    </div>
                  );
                })}

                <div className="space-y-3">
                  <h4 className="text-sm font-medium">{t("interfaceModal.tiLfaTitle")}</h4>
                  <div className="space-y-2 pl-4">
                    {check("isis-tilfa", t("interfaceModal.enableTiLfa"), form.tiLfa, (v) => set("tiLfa", v))}
                    {ISIS_FRR_LEVELS.map(({ key, n }) => {
                      const lvl = form[key];
                      const levelOn = form.tiLfa && lvl.tiLfa;
                      return (
                        <div key={key} className="space-y-2 pl-4">
                          {check(`isis-tilfa-${n}`,
                            t(n === 1 ? "interfaceModal.enableTiLfaL1" : "interfaceModal.enableTiLfaL2"),
                            lvl.tiLfa, (v) => setLevel(key, { tiLfa: v }), !form.tiLfa)}
                          <div className="pl-6 space-y-2">
                            {check(`isis-tilfa-${n}-np`, t("interfaceModal.nodeProtection"), lvl.nodeProtection,
                              (v) => setLevel(key, { nodeProtection: v }), !levelOn)}
                            {check(`isis-tilfa-${n}-lf`, t("interfaceModal.linkFallback"), lvl.linkFallback,
                              (v) => setLevel(key, { linkFallback: v }), !levelOn || !lvl.nodeProtection)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </TabsContent>
            )}
          </Tabs>
        </fieldset>

        <FormErrorLine message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : tc("addInterface")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
