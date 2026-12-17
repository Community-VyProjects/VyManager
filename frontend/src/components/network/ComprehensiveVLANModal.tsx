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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import type { VlanBatchService, VlanParent } from "@/lib/api/types/ethernet";
import {
  NO_DRAFTS,
  vlanForm,
  vlanFullName,
  vlanProblem,
  vlanSaveOps,
  withDrafts,
  type ProblemArea,
  type SubDrafts,
  type SubForm,
  type SubInterfaceCapabilities,
  type VlanConfig,
  type VlanForm,
  type VlanLevel,
} from "@/lib/api/ethernet-save-ops";
import { caughtMessage } from "@/lib/api-error";
import {
  AddressField,
  CheckField,
  DhcpFields,
  IpFields,
  MirrorFields,
  TextField,
  useEthernetProblemText,
} from "./EthernetSubInterfaceFields";

/** A loaded VLAN with where it sits. */
export type VlanRow = VlanConfig & { parentInterface: string; sVlanId?: string };

type VlanTab = Exclude<ProblemArea, "eapol">;

/** Message group of each level in the `vlan` catalog. */
const LEVEL_KEY = { vif: "vif", "vif-s": "vifS", "vif-c": "vifC" } as const satisfies Record<VlanLevel, string>;

interface ComprehensiveVLANModalProps {
  /** vif (802.1Q), vif-s (QinQ service) or vif-c (QinQ customer under a vif-s). */
  level: VlanLevel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: SubInterfaceCapabilities | null;
  /** The parents a VLAN may sit on (ethernet, bond, bridge, pseudo-ethernet or virtual-ethernet interfaces). */
  parents: VlanParent[];
  /** The parent type's service: `ethernetService`, `bondingService`, `bridgeService`, `pseudoEthernetService` or `virtualEthernetService`. */
  service: VlanBatchService;
  /** The VLAN being edited; null to create one. */
  existing: VlanRow | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function ComprehensiveVLANModal({
  level,
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  parents,
  service,
  existing,
}: ComprehensiveVLANModalProps) {
  const t = useTranslations("vlan");
  const te = useTranslations("ethernet");
  const tc = useTranslations("common");
  const problemText = useEthernetProblemText();
  const isEdit = !!existing;
  const original: VlanConfig | null = existing ?? null;
  const lk = LEVEL_KEY[level];

  const [form, setForm] = useState<VlanForm>(() =>
    vlanForm(
      original,
      existing
        ? { parent: existing.parentInterface, sVlanId: existing.sVlanId }
        : { parent: parents[0]?.name ?? "", sVlanId: parents[0]?.vif_s[0]?.vlan_id },
    ),
  );
  const [drafts, setDrafts] = useState<SubDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<VlanTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<VlanForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));
  const parent = parents.find((p) => p.name === form.parent);
  const ownName = vlanFullName(level, form);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const saved = withDrafts(form, drafts);
    const issue = vlanProblem(level, original, saved, capabilities, parents);
    if (issue) {
      setTab(issue.area === "eapol" ? "basic" : issue.area);
      setError(problemText(issue));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await service.batchConfigure(
        saved.parent.trim(),
        vlanSaveOps(level, original, saved, capabilities?.supports.ipv6_address_node === true, capabilities?.rules),
      );
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? `${lk}.editFailed` : `${lk}.createFailed`)));
    } finally {
      setLoading(false);
    }
  };

  const ranges = capabilities?.ranges;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t(`${lk}.editTitle`, { name: ownName }) : t(`${lk}.createTitle`)}</DialogTitle>
          <DialogDescription>{isEdit ? t(`${lk}.editDescription`) : t(`${lk}.createDescription`)}</DialogDescription>
        </DialogHeader>

        <FormErrorLine message={error} />

        <Tabs value={tab} onValueChange={(v) => setTab(v as VlanTab)}>
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
            <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
            <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
            <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
          </TabsList>

          <TabsContent value="basic" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="vlan-parent">
                  {t("fields.parentInterface")} {isEdit ? null : <span className="text-destructive">*</span>}
                </Label>
                {isEdit ? (
                  <Input id="vlan-parent" value={form.parent} disabled className="bg-muted font-mono" />
                ) : (
                  <InterfaceSelect
                    id="vlan-parent"
                    value={form.parent}
                    onValueChange={(name) =>
                      update({ parent: name, s_vlan_id: parents.find((p) => p.name === name)?.vif_s[0]?.vlan_id ?? "" })
                    }
                    interfaces={parents.map((p) => ({ name: p.name, type: "ethernet", description: p.description }))}
                    placeholder={t("fields.selectParentInterface")}
                    disabled={loading}
                  />
                )}
              </div>
              {level === "vif-c" && (
                <div className="space-y-2">
                  <Label htmlFor="vlan-svlan">{t("vifC.parentSVlan")}</Label>
                  {isEdit ? (
                    <Input id="vlan-svlan" value={form.s_vlan_id} disabled className="bg-muted font-mono" />
                  ) : parent && parent.vif_s.length === 0 ? (
                    <p id="vlan-svlan" className="text-sm text-muted-foreground">
                      {t("vifC.noVifS", { parent: parent.name })}
                    </p>
                  ) : (
                    <NamedListSelect
                      id="vlan-svlan"
                      value={form.s_vlan_id}
                      names={(parent?.vif_s ?? []).map((v) => v.vlan_id)}
                      onValueChange={(s_vlan_id) => update({ s_vlan_id })}
                      disabled={loading}
                    />
                  )}
                </div>
              )}
              {isEdit ? (
                <div className="space-y-2">
                  <Label htmlFor="vlan-id">{level === "vif-c" ? t("vifC.customerVlanId") : te("fields.vlanId")}</Label>
                  <Input id="vlan-id" value={form.vlan_id} disabled className="bg-muted font-mono" />
                </div>
              ) : (
                <TextField
                  id="vlan-id"
                  label={level === "vif-c" ? t("vifC.customerVlanId") : te("fields.vlanId")}
                  value={form.vlan_id}
                  onChange={(vlan_id) => update({ vlan_id })}
                  range={ranges?.vlan_id}
                  disabled={loading}
                />
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="vlan-description">{tc("description")}</Label>
              <Input
                id="vlan-description"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                placeholder={tc("optionalDescription")}
                disabled={loading}
              />
            </div>
            <AddressField
              idPrefix="vlan"
              form={form}
              onChange={updateSub}
              caps={capabilities}
              disabled={loading}
              drafts={drafts}
              onDraftsChange={updateDrafts}
            />
            <div className="grid grid-cols-2 gap-4">
              <TextField
                id="vlan-mtu"
                label="MTU"
                value={form.mtu}
                onChange={(mtu) => update({ mtu })}
                range={ranges?.mtu}
                disabled={loading}
              />
              <div className="space-y-2">
                <Label htmlFor="vlan-vrf">{tc("vrf")}</Label>
                <VrfSelect id="vlan-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
              </div>
              <TextField
                id="vlan-mac"
                label={te("fields.macAddress")}
                value={form.mac}
                onChange={(mac) => update({ mac })}
                placeholder="00:11:22:33:44:55"
                disabled={loading}
                mono
              />
              {level === "vif-s" && (
                <div className="space-y-2">
                  <Label htmlFor="vlan-protocol">{t("vifS.protocol")}</Label>
                  <NamedListSelect
                    id="vlan-protocol"
                    value={form.protocol}
                    names={capabilities?.values.vif_s_protocol ?? []}
                    onValueChange={(protocol) => update({ protocol })}
                    noneLabel={tc("default")}
                    disabled={loading}
                  />
                </div>
              )}
              {level === "vif" && (
                <>
                  <TextField
                    id="vlan-egress-qos"
                    label={t("fields.egressQos")}
                    value={form.egress_qos}
                    onChange={(egress_qos) => update({ egress_qos })}
                    placeholder={t("fields.qosPlaceholder")}
                    disabled={loading}
                    mono
                  />
                  <TextField
                    id="vlan-ingress-qos"
                    label={t("fields.ingressQos")}
                    value={form.ingress_qos}
                    onChange={(ingress_qos) => update({ ingress_qos })}
                    placeholder={t("fields.qosPlaceholder")}
                    disabled={loading}
                    mono
                  />
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <CheckField
                id="vlan-disable"
                label={te("fields.disable")}
                checked={form.disable}
                onChange={(disable) => update({ disable })}
                disabled={loading}
              />
              <CheckField
                id="vlan-disable-link-detect"
                label={te("fields.disableLinkDetect")}
                checked={form.disable_link_detect}
                onChange={(disable_link_detect) => update({ disable_link_detect })}
                disabled={loading}
              />
            </div>
          </TabsContent>

          <TabsContent value="ip" className="mt-4">
            <IpFields
              idPrefix="vlan"
              form={form}
              onChange={updateSub}
              caps={capabilities}
              disabled={loading}
              drafts={drafts}
              onDraftsChange={updateDrafts}
            />
          </TabsContent>

          <TabsContent value="dhcp" className="mt-4">
            <DhcpFields
              idPrefix="vlan"
              form={form}
              onChange={updateSub}
              caps={capabilities}
              disabled={loading}
              drafts={drafts}
              onDraftsChange={updateDrafts}
              storedPd={vlanForm(original).dhcpv6_options.pd}
              ownName={ownName}
            />
          </TabsContent>

          <TabsContent value="advanced" className="mt-4">
            <MirrorFields
              idPrefix="vlan"
              form={form}
              onChange={updateSub}
              disabled={loading}
              ownName={ownName}
              offerSelf={capabilities?.rules?.mirrorVerified === false}
            />
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : tc("creating")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t(`${lk}.create`)
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
