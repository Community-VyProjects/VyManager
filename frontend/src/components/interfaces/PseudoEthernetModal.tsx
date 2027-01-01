"use client";

import { useState, type FormEvent } from "react";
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
import {
  pseudoEthernetAsVlanParent,
  pseudoEthernetService,
  type PseudoEthernetCapabilities,
  type PseudoEthernetInterface,
} from "@/lib/api/pseudo-ethernet";
import {
  isOwnProblem,
  pseudoEthernetForm,
  pseudoEthernetProblem,
  pseudoEthernetSubCapabilities,
  pseudoEthernetSupports,
  type PseudoEthernetForm,
  type PseudoEthernetPeer,
  type PseudoEthernetProblem,
} from "@/lib/api/pseudo-ethernet-save-ops";
import {
  NO_DRAFTS,
  withDrafts,
  type SubDrafts,
  type SubForm,
} from "@/lib/api/ethernet-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import {
  AddressField,
  CheckField,
  DhcpFields,
  IpFields,
  MirrorFields,
  TextField,
  useEthernetProblemText,
} from "@/components/network/EthernetSubInterfaceFields";
import { InterfaceVlanDialogs, InterfaceVlanList, useInterfaceVlans } from "@/components/interfaces/InterfaceVlans";

type PseudoEthernetTab = "basic" | "ip" | "dhcp" | "advanced" | "vlans";

interface PseudoEthernetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  /** A VLAN of the interface was saved or deleted: the page reloads the config and this dialog stays open. */
  onVlanChange: () => void;
  /** The page is reloading the config: the listed VLANs may be from before the last save. */
  refreshing: boolean;
  capabilities: PseudoEthernetCapabilities | null;
  /** The other configured pseudo-ethernet interfaces. */
  others: PseudoEthernetPeer[];
  /** The interface being edited as the page last loaded it; null to create one. */
  existing: PseudoEthernetInterface | null;
}

/**
 * The page passes a `key` that changes per open, so the form is seeded from
 * props once. Only the VLAN list follows `existing` afterwards: a VLAN commit
 * reloads the page config without touching the unsaved interface form.
 */
export function PseudoEthernetModal({
  open,
  onOpenChange,
  onSuccess,
  onVlanChange,
  refreshing,
  capabilities,
  others,
  existing,
}: PseudoEthernetModalProps) {
  const t = useTranslations("pseudoEthernet");
  const te = useTranslations("ethernet");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<PseudoEthernetInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<PseudoEthernetForm>(() => pseudoEthernetForm(original));
  const [drafts, setDrafts] = useState<SubDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<PseudoEthernetTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = pseudoEthernetSubCapabilities(capabilities);
  // The VLANs as the page last loaded them.
  const live = original ? (existing ?? original) : null;
  // What the save diffs against: the leaves as loaded at open, over the VLANs of now.
  const base = original && live ? { ...original, vif: live.vif, vif_s: live.vif_s } : null;
  const vlans = useInterfaceVlans({
    live,
    asParent: pseudoEthernetAsVlanParent,
    service: pseudoEthernetService,
    capabilities: sub,
    onChange: onVlanChange,
  });

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  // An interface cannot run over, mirror to or redirect to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<PseudoEthernetForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const problemText = (p: PseudoEthernetProblem) =>
    isOwnProblem(p) ? t(`validation.${p.problem}`, p.params) : sharedProblemText(p);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = pseudoEthernetProblem(base, saved, capabilities, others);
    if (issue) {
      setTab(issue.area === "eapol" ? "basic" : issue.area);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await pseudoEthernetService.saveInterface(write.kind === "update" ? base : null, saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "edit.failed" : "create.failed")));
    } finally {
      setLoading(false);
    }
  };

  const defaultMode = capabilities?.defaults.mode;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <form noValidate onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{original ? t("edit.title", { name: original.name }) : t("create.title")}</DialogTitle>
              <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
            </DialogHeader>

            <Tabs value={tab} onValueChange={(v) => setTab(v as PseudoEthernetTab)} className="mt-4">
              <TabsList className={`grid w-full ${isEdit ? "grid-cols-5" : "grid-cols-4"}`}>
                <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
                <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
                <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
                <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
                {isEdit && <TabsTrigger value="vlans">{tc("shown.vlans")}</TabsTrigger>}
              </TabsList>

              <TabsContent value="basic" className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="peth-name">
                      {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                    </Label>
                    <Input
                      id="peth-name"
                      value={lockedName.value}
                      onChange={(e) => update({ name: e.target.value })}
                      placeholder="peth0"
                      disabled={lockedName.disabled || loading}
                      className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="peth-description">{tc("description")}</Label>
                    <Input
                      id="peth-description"
                      value={form.description}
                      onChange={(e) => update({ description: e.target.value })}
                      placeholder={tc("optionalDescription")}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="peth-source">
                      {tc("sourceInterface")} <span className="text-destructive">*</span>
                    </Label>
                    <InterfaceSelect
                      id="peth-source"
                      value={form.source_interface}
                      onValueChange={(source_interface) => update({ source_interface })}
                      filter={notSelf}
                      disabled={loading}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="peth-mode">{t("form.mode")}</Label>
                    <NamedListSelect
                      id="peth-mode"
                      value={form.mode}
                      names={capabilities?.values.mode || []}
                      noneLabel={defaultMode ? tc("defaultPlaceholder", { value: defaultMode }) : tc("default")}
                      onValueChange={(mode) => update({ mode })}
                      disabled={loading}
                    />
                  </div>
                  <div className="col-span-2">
                    <AddressField
                      idPrefix="peth"
                      form={form}
                      onChange={updateSub}
                      caps={sub}
                      disabled={loading}
                      drafts={drafts}
                      onDraftsChange={updateDrafts}
                    />
                  </div>
                  <TextField
                    id="peth-mtu"
                    label="MTU"
                    value={form.mtu}
                    onChange={(mtu) => update({ mtu })}
                    range={capabilities?.ranges.mtu}
                    disabled={loading}
                  />
                  <div className="space-y-2">
                    <Label htmlFor="peth-vrf">{tc("vrf")}</Label>
                    <VrfSelect id="peth-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                  </div>
                  <TextField
                    id="peth-mac"
                    label={te("fields.macAddress")}
                    value={form.mac}
                    onChange={(mac) => update({ mac })}
                    placeholder="00:11:22:33:44:55"
                    disabled={loading}
                    mono
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <CheckField
                    id="peth-disable"
                    label={te("fields.disable")}
                    checked={form.disable}
                    onChange={(disable) => update({ disable })}
                    disabled={loading}
                  />
                  <CheckField
                    id="peth-disable-link-detect"
                    label={te("fields.disableLinkDetect")}
                    checked={form.disable_link_detect}
                    onChange={(disable_link_detect) => update({ disable_link_detect })}
                    disabled={loading}
                  />
                  {pseudoEthernetSupports(capabilities, "anycast_gateway") && (
                    <CheckField
                      id="peth-anycast-gateway"
                      label={t("form.anycastGateway")}
                      checked={form.anycast_gateway}
                      onChange={(anycast_gateway) => update({ anycast_gateway })}
                      disabled={loading}
                    />
                  )}
                </div>
              </TabsContent>

              <TabsContent value="ip" className="mt-4">
                <IpFields
                  idPrefix="peth"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateDrafts}
                />
              </TabsContent>

              <TabsContent value="dhcp" className="mt-4">
                <DhcpFields
                  idPrefix="peth"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateDrafts}
                  storedPd={pseudoEthernetForm(original).dhcpv6_options.pd}
                  ownName={ownName}
                />
              </TabsContent>

              <TabsContent value="advanced" className="mt-4">
                <MirrorFields idPrefix="peth" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />
              </TabsContent>

              {isEdit && (
                <TabsContent value="vlans" className="mt-4 space-y-3">
                  <InterfaceVlanList vlans={vlans} disabled={loading || refreshing} />
                </TabsContent>
              )}
            </Tabs>

            <div className="mt-4 empty:hidden">
              <FormErrorLine message={error} />
            </div>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {isEdit ? tc("saving") : tc("creating")}
                  </>
                ) : isEdit ? (
                  tc("saveChanges")
                ) : (
                  t("create.submit")
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <InterfaceVlanDialogs vlans={vlans} />
    </>
  );
}
