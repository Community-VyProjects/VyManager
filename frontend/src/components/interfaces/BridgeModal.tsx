"use client";

import { useEffect, useState, type FormEvent } from "react";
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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { bridgeService, type BridgeCapabilities, type BridgeInterface } from "@/lib/api/bridge";
import { showService, type InterfaceName } from "@/lib/api/show";
import {
  NO_BRIDGE_DRAFTS,
  bridgeDefault,
  bridgeForm,
  bridgeMemberCandidates,
  bridgeProblem,
  bridgeSubCapabilities,
  bridgeSupports,
  isOwnProblem,
  newMemberRow,
  withBridgeDrafts,
  type BridgeContext,
  type BridgeDrafts,
  type BridgeForm,
  type BridgeMemberForm,
  type BridgeOwnProblemKey,
  type BridgePorts,
  type BridgeProblem,
  type BridgeRangeField,
} from "@/lib/api/bridge-save-ops";
import type { SubDrafts, SubForm } from "@/lib/api/ethernet-save-ops";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";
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

type BridgeTab = "basic" | "bridge" | "members" | "ip" | "dhcp" | "advanced";

interface BridgeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  capabilities: BridgeCapabilities | null;
  /** The other configured bridges with their member ports. */
  others: BridgePorts[];
  /** The interfaces that are bond members; the member picker leaves them out. */
  bondMembers: string[];
  /** The interfaces as the page loaded them: the address / VRF the member check reads. */
  ports: BridgeContext["ports"];
  /** The interface being edited; null to create one. */
  existing: BridgeInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props once. */
export function BridgeModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  others,
  bondMembers,
  ports,
  existing,
}: BridgeModalProps) {
  const t = useTranslations("bridgeInterface");
  const te = useTranslations("ethernet");
  const ti = useTranslations("interfaces");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<BridgeInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<BridgeForm>(() => bridgeForm(original));
  const [drafts, setDrafts] = useState<BridgeDrafts>(NO_BRIDGE_DRAFTS);
  const [tab, setTab] = useState<BridgeTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = bridgeSubCapabilities(capabilities);

  // The interface list is readable with bridge read alone.
  const [shown, setShown] = useState<InterfaceName[]>([]);
  const [shownError, setShownError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!cancelled) setShown(res.interfaces);
      })
      .catch((err) => {
        if (cancelled || isRefused(err)) return;
        setShownError(answeredMessage(err, ti("page.failedToLoadInterfaces")));
      });
    return () => {
      cancelled = true;
    };
  }, [open, ti]);

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  // An interface cannot mirror or redirect to itself, nor delegate a prefix to itself.
  const ownName = lockedName.value.trim();
  const candidates = bridgeMemberCandidates(shown, ownName, others, bondMembers);

  const update = (patch: Partial<BridgeForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSubDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));
  const updateMember = (index: number, patch: Partial<BridgeMemberForm>) =>
    setForm((f) => ({ ...f, members: f.members.map((m, i) => (i === index ? { ...m, ...patch } : m)) }));
  const addMember = () => setForm((f) => ({ ...f, members: [...f.members, newMemberRow()] }));
  const removeMember = (index: number) => {
    setForm((f) => ({ ...f, members: f.members.filter((_, i) => i !== index) }));
    setDrafts((d) => ({ ...d, allowedVlan: d.allowedVlan.filter((_, i) => i !== index) }));
  };
  const setAllowedVlanDraft = (index: number, text: string) =>
    setDrafts((d) => {
      const allowedVlan = [...d.allowedVlan];
      allowedVlan[index] = text;
      return { ...d, allowedVlan };
    });

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const rangeLabel = (field: BridgeRangeField): string => {
    switch (field) {
      case "forwardingDelay":
        return t("form.forwardingDelay");
      case "helloTime":
        return t("form.helloTime");
      case "maxAge":
        return t("form.maxAge");
      case "priority":
        return t("form.priority");
    }
  };

  const problemText = (p: BridgeProblem) => {
    if (!isOwnProblem(p)) return sharedProblemText(p);
    if (p.key === "alreadyConfigured") return tc("alreadyConfigured", { name: p.values?.name ?? "" });
    if (p.key === "range" && p.field) {
      return tc("rangeError", { field: rangeLabel(p.field), min: p.values?.min ?? "", max: p.values?.max ?? "" });
    }
    return t(`validation.${p.key as Exclude<BridgeOwnProblemKey, "alreadyConfigured" | "range">}`, p.values);
  };

  /** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
  const problemTab = (p: BridgeProblem): BridgeTab => {
    if (p.key === "capabilitiesMissing") return tab;
    return p.area === "eapol" ? "basic" : p.area;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withBridgeDrafts(form, drafts);
    const issue = bridgeProblem(original, saved, capabilities, { others: others.map((o) => o.name), ports });
    if (issue) {
      setTab(problemTab(issue));
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await bridgeService.saveInterface(write.kind === "update" ? original : null, saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? te("modal.editFailed") : te("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  /** The device default as the unset item and the placeholder; until capabilities load, the common texts. */
  const defaultText = (leaf: keyof BridgeCapabilities["defaults"]) => {
    const value = bridgeDefault(capabilities, leaf);
    return value ? tc("defaultPlaceholder", { value }) : undefined;
  };
  const ranges = capabilities?.ranges;
  const vlanAware = form.enable_vlan;
  const allowedVlanLabel = t("form.allowedVlan");
  const memberFlags = [
    { key: "bpdu_guard", feature: "member_bpdu_guard", label: t("form.bpduGuard") },
    { key: "root_guard", feature: "member_root_guard", label: t("form.rootGuard") },
    { key: "disable_learning", feature: "member_disable_learning", label: t("form.disableLearning") },
  ] as const;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{original ? t("edit.title", { name: original.name }) : t("create.title")}</DialogTitle>
            <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-2">
            <FormErrorLine message={shownError} />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as BridgeTab)} className="mt-2">
            <TabsList className="grid w-full grid-cols-6">
              <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
              <TabsTrigger value="bridge">{ti("types.bridge")}</TabsTrigger>
              <TabsTrigger value="members">{ti("table.members")}</TabsTrigger>
              <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
              <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
              <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="bridge-name">
                    {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                  </Label>
                  <Input
                    id="bridge-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="br0"
                    disabled={lockedName.disabled || loading}
                    className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bridge-description">{tc("description")}</Label>
                  <Input
                    id="bridge-description"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={tc("optionalDescription")}
                    disabled={loading}
                  />
                </div>
                <div className="col-span-2">
                  <AddressField
                    idPrefix="bridge"
                    form={form}
                    onChange={updateSub}
                    caps={sub}
                    disabled={loading}
                    drafts={drafts}
                    onDraftsChange={updateSubDrafts}
                  />
                </div>
                <TextField
                  id="bridge-mtu"
                  label="MTU"
                  value={form.mtu}
                  onChange={(mtu) => update({ mtu })}
                  range={ranges?.mtu}
                  placeholder={defaultText("mtu")}
                  disabled={loading}
                />
                <div className="space-y-2">
                  <Label htmlFor="bridge-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="bridge-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                </div>
                <TextField
                  id="bridge-mac"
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
                  id="bridge-disable"
                  label={te("fields.disable")}
                  checked={form.disable}
                  onChange={(disable) => update({ disable })}
                  disabled={loading}
                />
                <CheckField
                  id="bridge-disable-link-detect"
                  label={te("fields.disableLinkDetect")}
                  checked={form.disable_link_detect}
                  onChange={(disable_link_detect) => update({ disable_link_detect })}
                  disabled={loading}
                />
              </div>
            </TabsContent>

            <TabsContent value="bridge" className="mt-4 space-y-4">
              <CheckField
                id="bridge-stp"
                label={t("form.stp")}
                checked={form.stp}
                onChange={(stp) => update({ stp })}
                disabled={loading}
              />
              <div className="grid grid-cols-2 gap-4">
                <TextField
                  id="bridge-priority"
                  label={t("form.priority")}
                  value={form.priority}
                  onChange={(priority) => update({ priority })}
                  range={ranges?.priority}
                  placeholder={defaultText("priority")}
                  disabled={loading}
                />
                <TextField
                  id="bridge-forwarding-delay"
                  label={t("form.forwardingDelay")}
                  value={form.forwarding_delay}
                  onChange={(forwarding_delay) => update({ forwarding_delay })}
                  range={ranges?.forwarding_delay}
                  placeholder={defaultText("forwarding_delay")}
                  disabled={loading}
                />
                <TextField
                  id="bridge-hello-time"
                  label={t("form.helloTime")}
                  value={form.hello_time}
                  onChange={(hello_time) => update({ hello_time })}
                  range={ranges?.hello_time}
                  placeholder={defaultText("hello_time")}
                  disabled={loading}
                />
                <TextField
                  id="bridge-max-age"
                  label={t("form.maxAge")}
                  value={form.max_age}
                  onChange={(max_age) => update({ max_age })}
                  range={ranges?.max_age}
                  placeholder={defaultText("max_age")}
                  disabled={loading}
                />
                <TextField
                  id="bridge-aging"
                  label={t("form.aging")}
                  value={form.aging}
                  onChange={(aging) => update({ aging })}
                  range={ranges?.aging}
                  placeholder={defaultText("aging")}
                  disabled={loading}
                />
                <div className="space-y-2">
                  <Label htmlFor="bridge-protocol">{t("form.protocol")}</Label>
                  <NamedListSelect
                    id="bridge-protocol"
                    value={form.protocol}
                    names={capabilities?.values.protocol || []}
                    noneLabel={defaultText("protocol") ?? tc("default")}
                    onValueChange={(protocol) => update({ protocol })}
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <CheckField
                  id="bridge-enable-vlan"
                  label={t("form.enableVlan")}
                  checked={form.enable_vlan}
                  onChange={(enable_vlan) => update({ enable_vlan })}
                  disabled={loading}
                />
                <CheckField
                  id="bridge-igmp-snooping"
                  label={t("form.igmpSnooping")}
                  checked={form.igmp_snooping}
                  onChange={(igmp_snooping) => update({ igmp_snooping })}
                  disabled={loading}
                />
                <CheckField
                  id="bridge-igmp-querier"
                  label={t("form.igmpQuerier")}
                  checked={form.igmp_querier}
                  onChange={(igmp_querier) => update({ igmp_querier })}
                  disabled={loading}
                />
              </div>
            </TabsContent>

            <TabsContent value="members" className="mt-4 space-y-4">
              {form.members.map((member, index) => {
                const id = `bridge-member-${index}`;
                const taken = form.members.filter((_, i) => i !== index).map((m) => m.name);
                return (
                  <div
                    key={index}
                    role="group"
                    aria-label={t("form.memberRow", { position: index + 1 })}
                    className="space-y-3 rounded-lg border p-3"
                  >
                    <div className="flex items-end gap-2">
                      <div className="flex-1 space-y-2">
                        <Label htmlFor={`${id}-name`}>{t("form.member")}</Label>
                        {member.stored ? (
                          <Input id={`${id}-name`} value={member.name} disabled className="bg-muted font-mono" />
                        ) : (
                          <InterfaceSelect
                            id={`${id}-name`}
                            value={member.name}
                            onValueChange={(name) => updateMember(index, { name })}
                            interfaces={shown.filter((i) => candidates.includes(i.name) && !taken.includes(i.name))}
                            placeholder={te("modal.selectInterface")}
                            disabled={loading}
                          />
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive"
                        onClick={() => removeMember(index)}
                        aria-label={t("form.removeMember", { position: index + 1 })}
                        disabled={loading}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <TextField
                        id={`${id}-cost`}
                        label={t("form.cost")}
                        value={member.cost}
                        onChange={(cost) => updateMember(index, { cost })}
                        range={ranges?.member_cost}
                        placeholder={defaultText("member_cost")}
                        disabled={loading}
                      />
                      <TextField
                        id={`${id}-priority`}
                        label={t("form.portPriority")}
                        value={member.priority}
                        onChange={(priority) => updateMember(index, { priority })}
                        range={ranges?.member_priority}
                        placeholder={defaultText("member_priority")}
                        disabled={loading}
                      />
                      <TextField
                        id={`${id}-native-vlan`}
                        label={t("form.nativeVlan")}
                        value={member.native_vlan}
                        onChange={(native_vlan) => updateMember(index, { native_vlan })}
                        range={ranges?.member_vlan}
                        disabled={loading || !vlanAware}
                      />
                      <MultiValueInput
                        id={`${id}-allowed-vlan`}
                        label={allowedVlanLabel}
                        values={member.allowed_vlan}
                        onChange={(allowed_vlan) => updateMember(index, { allowed_vlan })}
                        draft={drafts.allowedVlan[index] ?? ""}
                        onDraftChange={(text) => setAllowedVlanDraft(index, text)}
                        placeholder="10-20"
                        addLabel={tc("addValue", { label: allowedVlanLabel })}
                        removeLabel={(value) => tc("removeValue", { value })}
                        disabled={loading || !vlanAware}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <CheckField
                        id={`${id}-isolated`}
                        label={t("form.isolated")}
                        checked={member.isolated}
                        onChange={(isolated) => updateMember(index, { isolated })}
                        disabled={loading}
                      />
                      {memberFlags.map(
                        (flag) =>
                          bridgeSupports(capabilities, flag.feature) && (
                            <CheckField
                              key={flag.key}
                              id={`${id}-${flag.key}`}
                              label={flag.label}
                              checked={member[flag.key]}
                              onChange={(checked) => updateMember(index, { [flag.key]: checked })}
                              disabled={loading}
                            />
                          ),
                      )}
                    </div>
                  </div>
                );
              })}
              <Button type="button" variant="outline" size="sm" onClick={addMember} disabled={loading}>
                <Plus className="mr-1 h-4 w-4" />
                {t("form.addMember")}
              </Button>
            </TabsContent>

            <TabsContent value="ip" className="mt-4">
              <IpFields
                idPrefix="bridge"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateSubDrafts}
              />
            </TabsContent>

            <TabsContent value="dhcp" className="mt-4">
              <DhcpFields
                idPrefix="bridge"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateSubDrafts}
                storedPd={bridgeForm(original).dhcpv6_options.pd}
                ownName={ownName}
              />
            </TabsContent>

            <TabsContent value="advanced" className="mt-4">
              <MirrorFields idPrefix="bridge" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />
            </TabsContent>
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
                ti("create.bridge")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
