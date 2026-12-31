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
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import type { InterfaceName } from "@/lib/api/show";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { ArrowLeft, ChevronRight, Loader2, Plus, Trash2 } from "lucide-react";
import { vppService, type VppAnyConfig, type VppCapabilities, type VppSubType } from "@/lib/api/vpp";
import {
  ALL_VPP_SUB_TYPES,
  NO_DRAFTS,
  VPP_NAME_EXAMPLES,
  emptyVifForm,
  vppForm,
  vppHas,
  vppMemberOptions,
  vppMtuRange,
  vppProblem,
  vppRanges,
  withDrafts,
  type VppDrafts,
  type VppForm,
  type VppProblem,
  type VppRows,
  type VppSaveContext,
  type VppVifForm,
} from "@/lib/api/vpp-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { VPP_PROBLEM_TAB, nextVppName, vppTabs, type VppTab } from "./vpp-form";
import type { NumberRange } from "@/lib/validators/number-range";

interface VppModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: VppCapabilities | null;
  /** Every configured VPP interface, per sub-type. */
  rows: VppRows;
  /** Names under `vpp settings interface`. */
  settingsInterfaces: string[];
  /** Interfaces a VPP feature already holds. */
  featureInterfaces: string[];
  /** Names under `service pppoe-server interface`. */
  pppoeServerInterfaces: string[];
  /** Static addresses on the VPP ethernets and their vifs, offered as tunnel sources. */
  tunnelSourceAddresses: string[];
  /** The interface being edited, or null when creating. */
  existing?: VppAnyConfig | null;
  /** Sub-type of `existing`. Ignored on create, where the operator picks one. */
  existingSubType?: VppSubType | null;
}

/** Plain member names as the shared interface pickers' option shape. */
const asInterfaces = (names: string[]): InterfaceName[] => names.map((name) => ({ name, type: "", description: null }));

type TextField = "mtu" | "mac" | "remote" | "source_address" | "key" | "vni";

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function VppModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  rows,
  settingsInterfaces,
  featureInterfaces,
  pppoeServerInterfaces,
  tunnelSourceAddresses,
  existing,
  existingSubType,
}: VppModalProps) {
  const t = useTranslations("vpp");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const original = existing ?? null;
  const subTypeLabel = (st: VppSubType) => t(`subTypes.${st}.label`);

  const [selectedSubType, setSelectedSubType] = useState<VppSubType | null>(
    isEdit && existingSubType ? existingSubType : null,
  );
  const [draft, setDraft] = useState<VppForm>(() =>
    vppForm(existingSubType ?? "bonding", original),
  );
  const [drafts, setDrafts] = useState<VppDrafts>(() => ({
    addresses: "",
    vifAddresses: draft.vifs.map(() => ""),
  }));
  /** Per vif row: true for a row loaded from the device, whose VLAN id is locked. */
  const [vifLocked, setVifLocked] = useState<boolean[]>(() => draft.vifs.map(() => true));
  const [tab, setTab] = useState<VppTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const values = capabilities?.values;
  const ranges = vppRanges(capabilities);
  const ctx: VppSaveContext = {
    rows,
    settingsInterfaces,
    vifAddressKeywords: values?.vif_address_keywords || [],
    ranges,
    featureInterfaces,
    pppoeServerInterfaces,
  };

  const patch = (fields: Partial<VppForm>) => setDraft((d) => ({ ...d, ...fields }));
  const patchVif = (index: number, fields: Partial<VppVifForm>) =>
    setDraft((d) => ({ ...d, vifs: d.vifs.map((v, i) => (i === index ? { ...v, ...fields } : v)) }));

  const lockedName = lockedIdentity(existing, (i) => i.name, draft.name);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const pickSubType = (st: VppSubType) => {
    setSelectedSubType(st);
    setDraft(vppForm(st, null, nextVppName(st, rows)));
    setDrafts(NO_DRAFTS);
    setVifLocked([]);
    setTab("basic");
    setError(null);
  };

  const problemText = (p: VppProblem): string => {
    if (isDescriptionProblem(p.problem)) {
      const line = tc(p.problem, p.params);
      const vlan = p.params.vlan;
      return vlan === undefined ? line : tc("rowError", { name: t("vif.row", { vlan }), error: line });
    }
    switch (p.problem) {
      case "capabilitiesMissing":
        return tc("capabilitiesMissing");
      case "nameRequired":
        return tc("interfaceNameRequired");
      case "nameExists":
        return tc("alreadyConfigured", p.params);
      case "mtuRange":
        return tc("rangeError", { field: t("form.mtu"), ...p.params });
      case "keyRange":
        return tc("rangeError", { field: t("form.key"), ...p.params });
      case "vniRange":
        return tc("rangeError", { field: t("form.vni"), ...p.params });
      case "vifIdRange":
      case "vifMtuRange": {
        const field = p.problem === "vifIdRange" ? t("vif.vlanId") : t("form.mtu");
        const name = t("vif.row", { vlan: p.params.vlan ?? "" });
        return tc("rowError", { name, error: tc("rangeError", { field, ...p.params }) });
      }
      default:
        return t(`validation.${p.problem}`, p.params);
    }
  };

  const handleSubmit = async () => {
    const subType = selectedSubType;
    if (!subType) return;
    const saved = withDrafts(draft, drafts);
    const issue = vppProblem(subType, original, saved, ctx);
    if (issue) {
      if (issue.problem !== "capabilitiesMissing") {
        setTab(isDescriptionProblem(issue.problem) && issue.params.vlan !== undefined ? "vif" : VPP_PROBLEM_TAB[issue.problem]);
      }
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await vppService.updateInterface(subType, original, saved);
      else await vppService.createInterface(subType, saved);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("modal.updateFailed") : t("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const addVif = () => {
    patch({ vifs: [...draft.vifs, emptyVifForm()] });
    setDrafts((d) => ({ ...d, vifAddresses: [...d.vifAddresses, ""] }));
    setVifLocked((l) => [...l, false]);
  };

  const removeVif = (index: number) => {
    patch({ vifs: draft.vifs.filter((_, i) => i !== index) });
    setDrafts((d) => ({ ...d, vifAddresses: d.vifAddresses.filter((_, i) => i !== index) }));
    setVifLocked((l) => l.filter((_, i) => i !== index));
  };

  const example = (value: string) => t("form.examplePlaceholder", { value });

  const textField = (
    st: VppSubType,
    field: TextField,
    label: string,
    placeholder: string,
    suggestions: string[] = [],
  ) =>
    vppHas(st, field) ? (
      <div className="space-y-2">
        <Label htmlFor={`vpp-${field}`}>{label}</Label>
        <Input
          id={`vpp-${field}`}
          value={draft[field]}
          onChange={(e) => {
            const value = e.target.value;
            setDraft((d) => ({ ...d, [field]: value }));
          }}
          placeholder={placeholder}
          className={field === "mac" ? "font-mono" : undefined}
          list={suggestions.length > 0 ? `vpp-${field}-options` : undefined}
        />
        {suggestions.length > 0 && (
          <datalist id={`vpp-${field}-options`}>
            {suggestions.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        )}
      </div>
    ) : null;

  const numberField = (st: VppSubType, field: TextField, label: string, range: NumberRange | null | undefined) =>
    vppHas(st, field) ? (
      <NumberField
        id={`vpp-${field}`}
        label={label}
        value={draft[field]}
        onChange={(value) => setDraft((d) => ({ ...d, [field]: value }))}
        range={range}
      />
    ) : null;

  const renderTypePicker = () => (
    <div className="grid grid-cols-2 gap-3 py-2">
      {ALL_VPP_SUB_TYPES.map((st) => {
        if (!capabilities?.features?.[st]?.supported) return null;
        return (
          <button
            key={st}
            type="button"
            onClick={() => pickSubType(st)}
            className="flex items-start gap-3 rounded-lg border p-3 text-left hover:bg-accent transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm">{subTypeLabel(st)}</div>
              <code className="text-xs text-muted-foreground mt-1 block">{VPP_NAME_EXAMPLES[st]}</code>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0 mt-0.5" />
          </button>
        );
      })}
    </div>
  );

  const renderBasic = (st: VppSubType) => {
    const tunnelTypes = values?.gre_tunnel_types || [];
    // A loaded tunnel type the capability list lacks stays shown.
    const tunnelItems = draft.tunnel_type && !tunnelTypes.includes(draft.tunnel_type)
      ? [draft.tunnel_type, ...tunnelTypes]
      : tunnelTypes;
    return (
      <TabsContent value="basic" className="space-y-4 mt-4">
        <div className="space-y-2">
          <Label htmlFor="vpp-iface-name">
            {t("form.interfaceName")} {!lockedName.disabled && <span className="text-destructive">*</span>}
          </Label>
          <Input
            id="vpp-iface-name"
            value={lockedName.value}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={example(VPP_NAME_EXAMPLES[st])}
            disabled={lockedName.disabled}
            className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
          />
        </div>

        {vppHas(st, "mode") && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="vpp-mode">{t("form.mode")}</Label>
              <NamedListSelect
                id="vpp-mode"
                value={draft.mode}
                names={values?.bonding_modes || []}
                onValueChange={(mode) => patch({ mode })}
                noneLabel={tc("default")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vpp-hash-policy">{t("form.hashPolicy")}</Label>
              <NamedListSelect
                id="vpp-hash-policy"
                value={draft.hash_policy}
                names={values?.bonding_hash_policies || []}
                onValueChange={(hash_policy) => patch({ hash_policy })}
                noneLabel={tc("default")}
              />
            </div>
          </div>
        )}

        {(vppHas(st, "remote") || vppHas(st, "source_address")) && (
          <div className="grid grid-cols-2 gap-4">
            {textField(st, "source_address", tc("sourceAddress"), example("192.0.2.1"), tunnelSourceAddresses)}
            {textField(st, "remote", t("form.remoteIp"), example("192.0.2.2"))}
          </div>
        )}

        {vppHas(st, "tunnel_type") && (
          <div className="space-y-2">
            <Label htmlFor="vpp-tunnel-type">{t("form.tunnelType")}</Label>
            <Select value={draft.tunnel_type} onValueChange={(tunnel_type) => patch({ tunnel_type })}>
              <SelectTrigger id="vpp-tunnel-type">
                <SelectValue placeholder={t("form.selectTunnelType")} />
              </SelectTrigger>
              <SelectContent>
                {tunnelItems.map((v) => (
                  <SelectItem key={v} value={v} className="font-mono">{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          {numberField(st, "key", t("form.key"), ranges?.gre_key)}
          {numberField(st, "vni", t("form.vni"), ranges?.vni)}
          {textField(st, "mac", t("form.macAddress"), example("02:00:00:00:00:01"))}
          {numberField(st, "mtu", t("form.mtu"), ranges && vppMtuRange(st, ranges))}
        </div>

        <div className="space-y-2">
          <Label htmlFor="vpp-description">{tc("description")}</Label>
          <Input
            id="vpp-description"
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder={tc("optionalDescription")}
            maxLength={DESCRIPTION_MAX_BYTES}
          />
        </div>

        {vppHas(st, "disable") && (
          <div className="flex items-center gap-2">
            <Checkbox id="vpp-disabled" checked={draft.disable} onCheckedChange={(c) => patch({ disable: c === true })} />
            <Label htmlFor="vpp-disabled" className="font-normal">{tc("disabled")}</Label>
          </div>
        )}
      </TabsContent>
    );
  };

  const renderMembers = (st: VppSubType) => {
    const self = lockedName.value.trim();
    const options = vppMemberOptions(st, self, ctx);
    if (st === "bridge") {
      const free = options.filter((i) => !draft.bridge_members.some((m) => m.interface === i));
      return (
        <TabsContent value="members" className="space-y-3 mt-4">
          <Label htmlFor="vpp-member-add">{t("members.bridgeMembers")}</Label>
          <InterfaceSelect
            id="vpp-member-add"
            value=""
            onValueChange={(v) => v && patch({ bridge_members: [...draft.bridge_members, { interface: v, bvi: false }] })}
            interfaces={asInterfaces(free)}
            placeholder={t("members.selectToAdd")}
          />
          <div className="space-y-2">
            {draft.bridge_members.map((m, i) => (
              <div key={m.interface} className="flex items-center gap-3 rounded-md border px-3 py-2">
                <code className="flex-1 text-sm font-mono">{m.interface}</code>
                <div className="flex items-center gap-1.5">
                  <Checkbox
                    id={`vpp-bvi-${i}`}
                    checked={m.bvi}
                    onCheckedChange={(c) =>
                      patch({
                        bridge_members: draft.bridge_members.map((x, j) => (j === i ? { ...x, bvi: c === true } : x)),
                      })
                    }
                  />
                  <Label htmlFor={`vpp-bvi-${i}`} className="text-xs font-normal cursor-pointer">{t("members.bvi")}</Label>
                </div>
                <Button
                  type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive"
                  aria-label={tc("removeValue", { value: m.interface })}
                  onClick={() => patch({ bridge_members: draft.bridge_members.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </TabsContent>
      );
    }
    return (
      <TabsContent value="members" className="space-y-3 mt-4">
        <Label htmlFor="vpp-member-add">
          {st === "xconnect" ? t("members.xconnectMembers") : t("members.bondMembers")}
        </Label>
        <InterfaceMultiSelect
          id="vpp-member-add"
          values={draft.members}
          onChange={(members) => patch({ members })}
          interfaces={asInterfaces(options)}
          placeholder={t("members.selectToAdd")}
        />
      </TabsContent>
    );
  };

  const renderVifs = () => (
    <TabsContent value="vif" className="space-y-4 mt-4">
      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={addVif}>
          <Plus className="h-3.5 w-3.5 mr-1" /> {t("vif.add")}
        </Button>
      </div>
      {draft.vifs.map((v, i) => (
        // Keyed by index: a new row's VLAN id is still being typed.
        <div key={i} className="space-y-3 rounded-lg border p-3 bg-muted/30">
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id={`vpp-vif-${i}-vlan`}
              label={t("vif.vlanId")}
              value={v.vlan_id}
              onChange={(vlan_id) => patchVif(i, { vlan_id })}
              range={ranges?.vlan_id}
              disabled={vifLocked[i]}
              className="space-y-1"
              labelClassName="text-xs"
              inputClassName={vifLocked[i] ? "bg-muted" : undefined}
              mono
            />
            <NumberField
              id={`vpp-vif-${i}-mtu`}
              label={t("form.mtu")}
              value={v.mtu}
              onChange={(mtu) => patchVif(i, { mtu })}
              range={ranges?.mtu}
              className="space-y-1"
              labelClassName="text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`vpp-vif-${i}-description`} className="text-xs">{tc("description")}</Label>
            <Input
              id={`vpp-vif-${i}-description`}
              value={v.description}
              onChange={(e) => patchVif(i, { description: e.target.value })}
              placeholder={tc("optionalDescription")}
              maxLength={DESCRIPTION_MAX_BYTES}
            />
          </div>
          <MultiValueInput
            id={`vpp-vif-${i}-addresses`}
            label={t("tabs.addresses")}
            values={v.addresses}
            onChange={(addresses) => patchVif(i, { addresses })}
            draft={drafts.vifAddresses[i] ?? ""}
            onDraftChange={(text) =>
              setDrafts((d) => ({ ...d, vifAddresses: d.vifAddresses.map((x, j) => (j === i ? text : x)) }))
            }
            compareKey={canonicalPrefix}
            suggestions={ctx.vifAddressKeywords}
            placeholder={example("192.0.2.1/24")}
            removeLabel={(value) => tc("removeValue", { value })}
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`vpp-vif-${i}-disabled`}
                checked={v.disable}
                onCheckedChange={(c) => patchVif(i, { disable: c === true })}
              />
              <Label htmlFor={`vpp-vif-${i}-disabled`} className="text-xs font-normal">{tc("disabled")}</Label>
            </div>
            <Button
              type="button" variant="ghost" size="sm" className="text-destructive"
              onClick={() => removeVif(i)}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" /> {t("vif.remove")}
            </Button>
          </div>
        </div>
      ))}
    </TabsContent>
  );

  const renderForm = (st: VppSubType) => {
    const tabs = vppTabs(st);
    return (
      <form
        id="vpp-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <Tabs value={tab} onValueChange={(v) => setTab(v as VppTab)} className="w-full">
          <TabsList className="w-full flex">
            <TabsTrigger value="basic" className="flex-1">{t("tabs.basic")}</TabsTrigger>
            {tabs.addresses && <TabsTrigger value="addresses" className="flex-1">{t("tabs.addresses")}</TabsTrigger>}
            {tabs.members && <TabsTrigger value="members" className="flex-1">{t("tabs.members")}</TabsTrigger>}
            {tabs.vif && <TabsTrigger value="vif" className="flex-1">{t("tabs.vif")}</TabsTrigger>}
          </TabsList>

          {renderBasic(st)}

          {tabs.addresses && (
            <TabsContent value="addresses" className="space-y-4 mt-4">
              <MultiValueInput
                id="vpp-addresses"
                label={t("form.ipAddresses")}
                values={draft.addresses}
                onChange={(addresses) => patch({ addresses })}
                draft={drafts.addresses}
                onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
                compareKey={canonicalPrefix}
                placeholder={example("192.0.2.1/24")}
                removeLabel={(value) => tc("removeValue", { value })}
              />
            </TabsContent>
          )}

          {tabs.members && renderMembers(st)}
          {tabs.vif && renderVifs()}
        </Tabs>
        <div className="mt-4 empty:hidden">
          <FormErrorLine message={error} />
        </div>
      </form>
    );
  };

  const title = () => {
    if (isEdit && selectedSubType) {
      return (
        <>
          {tc("inlineLabel", { label: t("modal.editTitle", { type: subTypeLabel(selectedSubType) }) })}{" "}
          <code className="font-mono text-base">{existing.name}</code>
        </>
      );
    }
    if (selectedSubType) {
      return (
        <button
          type="button"
          className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => setSelectedSubType(null)}
          disabled={loading}
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="text-sm font-normal">{t("modal.typeRoot")}</span>
          <span className="text-sm text-muted-foreground mx-1">/</span>
          <span className="font-semibold text-foreground">{subTypeLabel(selectedSubType)}</span>
        </button>
      );
    }
    return t("modal.createTitle");
  };

  const description = () => {
    if (!selectedSubType) return t("modal.selectTypeDescription");
    const label = subTypeLabel(selectedSubType);
    return isEdit
      ? t("modal.editDescription", { type: label })
      : t("modal.createDescription", { type: label });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title()}</DialogTitle>
          <DialogDescription>{description()}</DialogDescription>
        </DialogHeader>

        {selectedSubType ? renderForm(selectedSubType) : renderTypePicker()}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          {selectedSubType && (
            <Button type="submit" form="vpp-form" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                t("modal.createSubType", { type: subTypeLabel(selectedSubType) })
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
