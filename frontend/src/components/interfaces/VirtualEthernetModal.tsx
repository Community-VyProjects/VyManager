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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  virtualEthernetAsVlanParent,
  virtualEthernetService,
  type VirtualEthernetCapabilities,
  type VirtualEthernetInterface,
} from "@/lib/api/virtual-ethernet";
import {
  isOwnProblem,
  peerLocked,
  removedPeer,
  virtualEthernetForm,
  virtualEthernetProblem,
  virtualEthernetSubCapabilities,
  virtualEthernetSupports,
  type VirtualEthernetForm,
  type VirtualEthernetOther,
  type VirtualEthernetProblem,
} from "@/lib/api/virtual-ethernet-save-ops";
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
  TextField,
  useEthernetProblemText,
} from "@/components/network/EthernetSubInterfaceFields";
import { InterfaceVlanDialogs, InterfaceVlanList, useInterfaceVlans } from "@/components/interfaces/InterfaceVlans";

type VirtualEthernetTab = "basic" | "dhcp" | "vlans";

interface VirtualEthernetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  /** A VLAN of the interface was saved or deleted: the page reloads the config and this dialog stays open. */
  onVlanChange: () => void;
  /** The page is reloading the config: the listed VLANs may be from before the last save. */
  refreshing: boolean;
  capabilities: VirtualEthernetCapabilities | null;
  /** The configured network namespaces, the values `netns` may take. */
  netnsNames: string[];
  /** The other configured virtual-ethernet interfaces. */
  others: VirtualEthernetOther[];
  /** The interface being edited as the page last loaded it; null to create one. */
  existing: VirtualEthernetInterface | null;
}

/**
 * The page passes a `key` that changes per open, so the form is seeded from
 * props once. Only the VLAN list follows `existing` afterwards: a VLAN commit
 * reloads the page config without touching the unsaved interface form.
 */
export function VirtualEthernetModal({
  open,
  onOpenChange,
  onSuccess,
  onVlanChange,
  refreshing,
  capabilities,
  netnsNames,
  others,
  existing,
}: VirtualEthernetModalProps) {
  const t = useTranslations("virtualEthernet");
  const te = useTranslations("ethernet");
  const ti = useTranslations("interfaces");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<VirtualEthernetInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<VirtualEthernetForm>(() => virtualEthernetForm(original));
  const [drafts, setDrafts] = useState<SubDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<VirtualEthernetTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = virtualEthernetSubCapabilities(capabilities);
  // The VLANs as the page last loaded them.
  const live = original ? (existing ?? original) : null;
  // What the save diffs against: the leaves as loaded at open, over the VLANs of now.
  const base = original && live ? { ...original, vif: live.vif, vif_s: live.vif_s } : null;
  const vlans = useInterfaceVlans({
    live,
    asParent: virtualEthernetAsVlanParent,
    service: virtualEthernetService,
    capabilities: sub,
    onChange: onVlanChange,
  });

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  const ownName = lockedName.value.trim();
  // The device cannot re-pair an end while either end of the pair is in a network namespace.
  const pairLocked = peerLocked(original, others);
  // The peer end a changed peer removes with this save.
  const droppedPeer = removedPeer(original, form, others);
  // The device cannot change or remove a stored namespace, nor add a VLAN to an end inside one.
  const storedNetns = Boolean(original?.netns);

  const update = (patch: Partial<VirtualEthernetForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const problemText = (p: VirtualEthernetProblem) => {
    if (!isOwnProblem(p)) return sharedProblemText(p);
    if (p.problem === "alreadyConfigured") return tc("alreadyConfigured", p.params);
    return t(`validation.${p.problem}`, p.params);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = virtualEthernetProblem(base, saved, capabilities, others);
    if (issue) {
      setTab(issue.area === "dhcp" ? "dhcp" : "basic");
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await virtualEthernetService.saveInterface(write.kind === "update" ? base : null, saved, capabilities, others);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? te("modal.editFailed") : te("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <form noValidate onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{original ? t("edit.title", { name: original.name }) : t("create.title")}</DialogTitle>
              <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
            </DialogHeader>

            <Tabs value={tab} onValueChange={(v) => setTab(v as VirtualEthernetTab)} className="mt-4">
              <TabsList className={`grid w-full ${isEdit ? "grid-cols-3" : "grid-cols-2"}`}>
                <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
                <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
                {isEdit && <TabsTrigger value="vlans">{tc("shown.vlans")}</TabsTrigger>}
              </TabsList>

              <TabsContent value="basic" className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="veth-name">
                      {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                    </Label>
                    <Input
                      id="veth-name"
                      value={lockedName.value}
                      onChange={(e) => update({ name: e.target.value })}
                      placeholder="veth0"
                      disabled={lockedName.disabled || loading}
                      className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="veth-peer">
                      {ti("table.peer")} <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="veth-peer"
                      value={form.peer_name}
                      onChange={(e) => update({ peer_name: e.target.value })}
                      placeholder="veth1"
                      disabled={pairLocked || loading}
                      className={pairLocked ? "bg-muted font-mono" : "font-mono"}
                    />
                  </div>
                  {droppedPeer && (
                    <p className="col-span-2 text-sm text-destructive">{t("form.peerRemoved", { name: droppedPeer })}</p>
                  )}
                  <div className="col-span-2 space-y-2">
                    <Label htmlFor="veth-description">{tc("description")}</Label>
                    <Input
                      id="veth-description"
                      value={form.description}
                      onChange={(e) => update({ description: e.target.value })}
                      placeholder={tc("optionalDescription")}
                      disabled={loading}
                    />
                  </div>
                  <div className="col-span-2">
                    <AddressField
                      idPrefix="veth"
                      form={form}
                      onChange={updateSub}
                      caps={sub}
                      disabled={loading}
                      drafts={drafts}
                      onDraftsChange={updateDrafts}
                    />
                  </div>
                  <TextField
                    id="veth-mtu"
                    label="MTU"
                    value={form.mtu}
                    onChange={(mtu) => update({ mtu })}
                    range={capabilities?.ranges.mtu}
                    disabled={loading}
                  />
                  <div className="space-y-2">
                    <Label htmlFor="veth-vrf">{tc("vrf")}</Label>
                    <VrfSelect id="veth-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                  </div>
                  {virtualEthernetSupports(capabilities, "netns") && (
                    <div className="space-y-2">
                      <Label htmlFor="veth-netns">{t("form.networkNamespace")}</Label>
                      <NamedListSelect
                        id="veth-netns"
                        value={form.netns}
                        names={netnsNames}
                        onValueChange={(netns) => update({ netns })}
                        disabled={storedNetns || loading}
                      />
                    </div>
                  )}
                </div>
                <CheckField
                  id="veth-disable"
                  label={te("fields.disable")}
                  checked={form.disable}
                  onChange={(disable) => update({ disable })}
                  disabled={loading}
                />
              </TabsContent>

              <TabsContent value="dhcp" className="mt-4">
                <DhcpFields
                  idPrefix="veth"
                  form={form}
                  onChange={updateSub}
                  caps={sub}
                  disabled={loading}
                  drafts={drafts}
                  onDraftsChange={updateDrafts}
                  storedPd={virtualEthernetForm(original).dhcpv6_options.pd}
                  ownName={ownName}
                />
              </TabsContent>

              {isEdit && (
                <TabsContent value="vlans" className="mt-4 space-y-3">
                  <InterfaceVlanList vlans={vlans} disabled={loading || refreshing} addDisabled={storedNetns} />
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
                  te("modal.createInterface")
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
