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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
  type VlanConfig,
  type VlanDeleteTarget,
  type VlanLevel,
  findVlanTarget,
  VLAN_LEVEL_KEY,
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
import { ComprehensiveVLANModal, type VlanRow } from "@/components/network/ComprehensiveVLANModal";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { useInterfaceDeleteActions } from "@/components/interfaces/useInterfaceDeleteActions";

type VirtualEthernetTab = "basic" | "dhcp" | "vlans";

const LEVELS: VlanLevel[] = ["vif", "vif-s", "vif-c"];

/** One line of the VLANs tab: a vif, a vif-s or a vif-c of the interface. */
interface VlanLine {
  level: VlanLevel;
  name: string;
  sVlanId?: string;
  config: VlanConfig;
}

function vlanLines(iface: VirtualEthernetInterface): VlanLine[] {
  return [
    ...iface.vif.map((v): VlanLine => ({ level: "vif", name: `${iface.name}.${v.vlan_id}`, config: v })),
    ...iface.vif_s.flatMap((s): VlanLine[] => [
      { level: "vif-s", name: `${iface.name}.${s.vlan_id}`, config: s },
      ...s.vif_c.map(
        (c): VlanLine => ({
          level: "vif-c",
          name: `${iface.name}.${s.vlan_id}.${c.vlan_id}`,
          sVlanId: s.vlan_id,
          config: c,
        }),
      ),
    ]),
  ];
}

interface VirtualEthernetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  /** A VLAN of the interface was saved or deleted: the page reloads the config and this dialog stays open. */
  onVlanChange: () => void;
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
  capabilities,
  netnsNames,
  others,
  existing,
}: VirtualEthernetModalProps) {
  const t = useTranslations("virtualEthernet");
  const te = useTranslations("ethernet");
  const tv = useTranslations("vlan");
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

  // The nested VLAN dialogs; each open gets a new key, so no form or error survives from the last one.
  const [vlanModal, setVlanModal] = useState<{ level: VlanLevel; existing: VlanRow | null } | null>(null);
  const [vlanModalOpen, setVlanModalOpen] = useState(false);
  const [vlanModalKey, setVlanModalKey] = useState(0);
  const deleteActions = useInterfaceDeleteActions();
  // The VLAN delete confirm. Its action is built each render from the VLANs of now, and a reload that drops
  // the VLAN closes it; the action it opened with stays set, so the text does not change while it animates out.
  const [deleteVlanOpen, setDeleteVlanOpen] = useState(false);
  const [deleteVlan, setDeleteVlan] = useState<{ target: VlanDeleteTarget; opened: PageConfirmAction } | null>(null);

  const sub = virtualEthernetSubCapabilities(capabilities);
  // The VLANs as the page last loaded them.
  const live = original ? (existing ?? original) : null;
  // What the save diffs against: the leaves as loaded at open, over the VLANs of now.
  const base = original && live ? { ...original, vif: live.vif, vif_s: live.vif_s } : null;
  const lines = live ? vlanLines(live) : [];
  const vlanDeleteConfirm = (target: VlanDeleteTarget): PageConfirmAction | null => {
    const row = live && findVlanTarget([live], target);
    return row ? { ...deleteActions.vlan(target, row, virtualEthernetService), onSuccess: onVlanChange } : null;
  };
  const currentDeleteVlan = deleteVlan && vlanDeleteConfirm(deleteVlan.target);
  if (deleteVlanOpen && !currentDeleteVlan) setDeleteVlanOpen(false);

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
    if (p.problem === "alreadyConfigured") return tc("alreadyConfigured", { name: p.params.name ?? "" });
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

  const openVlanModal = (level: VlanLevel, line: VlanLine | null) => {
    if (!live) return;
    setVlanModal({
      level,
      existing: line ? { ...line.config, parentInterface: live.name, sVlanId: line.sVlanId } : null,
    });
    setVlanModalKey((key) => key + 1);
    setVlanModalOpen(true);
  };

  const openDeleteVlan = (line: VlanLine) => {
    if (!live) return;
    const target = { level: line.level, parentInterface: live.name, vlanId: line.config.vlan_id, sVlanId: line.sVlanId };
    const opened = vlanDeleteConfirm(target);
    if (!opened) return;
    setDeleteVlan({ target, opened });
    setDeleteVlanOpen(true);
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
                  <div className="flex flex-wrap gap-2">
                    {LEVELS.map((level) => (
                      <Button
                        key={level}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openVlanModal(level, null)}
                        disabled={storedNetns || loading}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" />
                        {tv(`${VLAN_LEVEL_KEY[level]}.create`)}
                      </Button>
                    ))}
                  </div>
                  {lines.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("vlans.empty")}</p>
                  ) : (
                    <div className="rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{tc("name")}</TableHead>
                            <TableHead>{ti("table.type")}</TableHead>
                            <TableHead>{tc("description")}</TableHead>
                            <TableHead>{te("fields.ipAddresses")}</TableHead>
                            <TableHead className="w-[80px]">
                              <span className="sr-only">{tc("actions")}</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {lines.map((line) => (
                            <TableRow key={line.name}>
                              <TableCell className="font-mono">{line.name}</TableCell>
                              <TableCell>{tv(`delete.types.${VLAN_LEVEL_KEY[line.level]}`)}</TableCell>
                              <TableCell className="max-w-[200px] truncate text-muted-foreground">
                                {line.config.description || "—"}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {line.config.addresses.length ? line.config.addresses.join(", ") : "—"}
                              </TableCell>
                              <TableCell>
                                <div className="flex gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => openVlanModal(line.level, line)}
                                    aria-label={tv(`${VLAN_LEVEL_KEY[line.level]}.editTitle`, { name: line.name })}
                                    disabled={loading}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive"
                                    onClick={() => openDeleteVlan(line)}
                                    aria-label={tv("delete.title", { name: line.name })}
                                    disabled={loading}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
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

      {/* Each VLAN save or delete is its own commit, through the dialogs the ethernet VLANs use. */}
      {live && vlanModal && (
        <ComprehensiveVLANModal
          key={vlanModalKey}
          level={vlanModal.level}
          open={vlanModalOpen}
          onOpenChange={setVlanModalOpen}
          onSuccess={onVlanChange}
          capabilities={sub}
          parents={[virtualEthernetAsVlanParent(live)]}
          service={virtualEthernetService}
          existing={vlanModal.existing}
        />
      )}
      <PageConfirmDialog
        open={deleteVlanOpen}
        onOpenChange={setDeleteVlanOpen}
        action={currentDeleteVlan ?? deleteVlan?.opened ?? null}
      />
    </>
  );
}
