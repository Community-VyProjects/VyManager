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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, Loader2, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";
import type { HACapabilities, VrrpGroup, VrrpSyncGroup } from "@/lib/api/high-availability";
import {
  HA_PASSWORD_MAX,
  HA_RANGES,
  vrrpGroupDraft,
  vrrpGroupProblem,
  type HAAddressDraft,
  type HAProblem,
  type VrrpGroupDraft,
  type VrrpGroupProblemKey,
} from "@/lib/api/high-availability-save-ops";
import { HA_FIELD_LABELS } from "./ha-field-labels";
import { GarpFields, HealthCheckFields, TransitionScriptFields } from "./HaSectionFields";

interface VrrpGroupModalProps {
  onOpenChange: (open: boolean) => void;
  existingGroup?: VrrpGroup | null;
  existingNames: string[];
  syncGroups: VrrpSyncGroup[];
  capabilities?: HACapabilities | null;
  onSubmit: (draft: VrrpGroupDraft) => Promise<void>;
}

/** Rendered only while open, so the draft starts from the group each time. */
export function VrrpGroupModal({
  onOpenChange,
  existingGroup,
  existingNames,
  syncGroups,
  capabilities,
  onSubmit,
}: VrrpGroupModalProps) {
  const t = useTranslations("highAvailability");
  const tc = useTranslations("common");
  const isEdit = !!existingGroup;
  const timeoutSupported = capabilities?.features.health_check_timeout?.supported ?? false;
  const authTypes = capabilities?.auth_types || [];
  const [draft, setDraft] = useState<VrrpGroupDraft>(() => {
    const loaded = vrrpGroupDraft(existingGroup);
    // A new group starts with one empty virtual address row (the lab requires one).
    return existingGroup ? loaded : { ...loaded, addresses: [{ address: "", interface: "" }] };
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pendingPeer, setPendingPeer] = useState("");

  const set = <K extends keyof VrrpGroupDraft>(field: K) => (value: VrrpGroupDraft[K]) =>
    setDraft((prev) => ({ ...prev, [field]: value }));

  const setAddress = (
    list: "addresses" | "excluded_addresses",
    idx: number,
    field: keyof HAAddressDraft,
    value: string,
  ) => {
    setDraft((prev) => {
      const items = [...prev[list]];
      items[idx] = { ...items[idx], [field]: value };
      return { ...prev, [list]: items };
    });
  };

  const addRow = (list: "addresses" | "excluded_addresses") =>
    setDraft((prev) => ({ ...prev, [list]: [...prev[list], { address: "", interface: "" }] }));

  const removeRow = (list: "addresses" | "excluded_addresses", idx: number) =>
    setDraft((prev) => ({ ...prev, [list]: prev[list].filter((_, i) => i !== idx) }));

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = <T,>(apply: (value: T) => void) => (value: T) => {
    apply(value);
    setError(null);
  };

  const problemText = (problem: HAProblem<VrrpGroupProblemKey>): string => {
    if (problem.key === "outOfRange") {
      return t("outOfRange", {
        field: t(HA_FIELD_LABELS[problem.field!]),
        min: problem.min!,
        max: problem.max!,
      });
    }
    if (problem.key === "healthCheckPingAndScript") return t("healthCheckPingAndScript");
    return t(`vrrpModal.${problem.key}`, {
      address: problem.address ?? "",
      name: problem.name ?? "",
      max: problem.max ?? 0,
    });
  };

  const close = (open: boolean) => {
    if (!loading) onOpenChange(open);
  };

  const handleSubmit = async () => {
    setError(null);
    // A peer address typed but not added with + is saved too, not dropped.
    const saved = { ...draft, peer_addresses: withPendingValue(draft.peer_addresses, pendingPeer) };
    const problem = vrrpGroupProblem(existingGroup ?? null, saved, existingNames, syncGroups);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setLoading(true);
    try {
      setDraft(saved);
      setPendingPeer("");
      await onSubmit(saved);
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setLoading(false);
    }
  };

  const addressRows = (list: "addresses" | "excluded_addresses", required: boolean) => (
    <div className="space-y-2" role="group" aria-labelledby={`vrrp-${list}`}>
      {draft[list].map((addr, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <Input
            value={addr.address}
            onChange={(e) => setAddress(list, idx, "address", e.target.value)}
            placeholder="192.168.1.1/24"
            aria-labelledby={`vrrp-${list}`}
            className="font-mono"
            disabled={loading}
          />
          <div className="w-44 shrink-0">
            <InterfaceSelect
              value={addr.interface}
              onValueChange={(v) => setAddress(list, idx, "interface", v)}
              noneOption={{ label: t("vrrpModal.interfaceOptional"), value: "" }}
              disabled={loading}
            />
          </div>
          {(!required || draft[list].length > 1) && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
              onClick={() => removeRow(list, idx)}
              disabled={loading}
              aria-label={t("remove")}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{isEdit ? t("vrrpModal.editTitle") : t("vrrp.add")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("vrrpModal.editingDescription", { name: existingGroup!.name })
              : t("vrrpModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto -mx-6 px-6">
          <div className="space-y-5 py-2">
            <FormErrorLine message={error} />

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-name">{t("vrrpModal.groupName")} <span className="text-destructive">*</span></Label>
                <Input
                  id="vrrp-name"
                  value={draft.name}
                  onChange={(e) => set("name")(e.target.value)}
                  disabled={isEdit || loading}
                  placeholder={t("example", { value: "WAN-GROUP" })}
                  className={isEdit ? "opacity-60" : ""}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-vrid">{t("vrid")} <span className="text-destructive">*</span></Label>
                <Input
                  id="vrrp-vrid"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.vrid}
                  value={draft.vrid}
                  onChange={(e) => set("vrid")(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-interface">{t("interface")} <span className="text-destructive">*</span></Label>
                <InterfaceSelect
                  id="vrrp-interface"
                  disabled={loading}
                  value={draft.interface}
                  onValueChange={set("interface")}
                  placeholder={tc("selectInterface")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-priority">{t("priority")}</Label>
                <Input
                  id="vrrp-priority"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.priority}
                  value={draft.priority}
                  onChange={(e) => set("priority")(e.target.value)}
                  placeholder={t("vrrpModal.defaultValue", { value: "100" })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-advertise-interval">{t("vrrpModal.advertiseInterval")}</Label>
                <Input
                  id="vrrp-advertise-interval"
                  disabled={loading}
                  type="number"
                  {...HA_RANGES.advertise_interval}
                  value={draft.advertise_interval}
                  onChange={(e) => set("advertise_interval")(e.target.value)}
                  placeholder={t("vrrpModal.defaultValue", { value: "1" })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vrrp-description">{tc("description")}</Label>
                <Input
                  id="vrrp-description"
                  disabled={loading}
                  value={draft.description}
                  onChange={(e) => set("description")(e.target.value)}
                  placeholder={tc("optionalDescription")}
                />
              </div>
            </div>

            <Separator />
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p id="vrrp-addresses" className="text-sm font-medium leading-none">{t("vrrpModal.virtualAddresses")} <span className="text-destructive">*</span></p>
                <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => addRow("addresses")}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t("vrrpModal.addIp")}
                </Button>
              </div>
              {addressRows("addresses", true)}
            </div>

            <Separator />
            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" className="w-full justify-between px-0 font-medium">
                  {t("vrrpModal.advancedSettings")}
                  <ChevronDown className={cn("h-4 w-4 transition-transform", advancedOpen && "rotate-180")} />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-5 pt-3">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p id="vrrp-excluded_addresses" className="text-sm font-medium leading-none">{t("vrrpModal.excludedAddresses")}</p>
                    <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => addRow("excluded_addresses")}>
                      <Plus className="h-3.5 w-3.5 mr-1" /> {t("vrrpModal.addIp")}
                    </Button>
                  </div>
                  {addressRows("excluded_addresses", false)}
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-auth">
                  <p id="vrrp-auth" className="text-sm font-medium leading-none">{t("vrrpModal.authentication")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="vrrp-auth-type" className="text-xs text-muted-foreground">{t("vrrpModal.type")}</Label>
                      <NamedListSelect
                        id="vrrp-auth-type"
                        disabled={loading}
                        value={draft.auth_type}
                        onValueChange={set("auth_type")}
                        names={authTypes}
                      />
                    </div>
                    {draft.auth_type && (
                      <div className="space-y-1.5">
                        <Label htmlFor="vrrp-auth-password" className="text-xs text-muted-foreground">{t("vrrpModal.password")}</Label>
                        <Input
                          id="vrrp-auth-password"
                          disabled={loading}
                          type="password"
                          autoComplete="new-password"
                          maxLength={HA_PASSWORD_MAX}
                          value={draft.auth_password}
                          onChange={(e) => set("auth_password")(e.target.value)}
                          placeholder={existingGroup?.authentication ? t("vrrpModal.passwordKeep") : undefined}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-preemption">
                  <p id="vrrp-preemption" className="text-sm font-medium leading-none">{t("vrrpModal.preemption")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex items-center gap-3 rounded-lg border p-3">
                      <Checkbox
                        id="no_preempt"
                        disabled={loading}
                        checked={draft.no_preempt}
                        onCheckedChange={(v) => set("no_preempt")(v === true)}
                      />
                      <label htmlFor="no_preempt" className="text-sm font-medium cursor-pointer">
                        {t("vrrpModal.disablePreemption")}
                      </label>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vrrp-preempt-delay" className="text-xs text-muted-foreground">{t("vrrpModal.preemptDelay")}</Label>
                      <Input
                        id="vrrp-preempt-delay"
                        disabled={loading}
                        type="number"
                        {...HA_RANGES.preempt_delay}
                        value={draft.preempt_delay}
                        onChange={(e) => set("preempt_delay")(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <MultiValueInput
                  id="vrrp-peer-address"
                  label={t("vrrpModal.peerAddresses")}
                  values={draft.peer_addresses}
                  onChange={editList(set("peer_addresses"))}
                  draft={pendingPeer}
                  onDraftChange={editList(setPendingPeer)}
                  placeholder="192.168.1.2"
                  disabled={loading}
                />

                <div className="space-y-2">
                  <Label htmlFor="vrrp-track-interface" className="text-sm font-medium">{t("vrrpModal.trackInterfaces")}</Label>
                  <InterfaceMultiSelect
                    id="vrrp-track-interface"
                    disabled={loading}
                    values={draft.track_interfaces}
                    onChange={set("track_interfaces")}
                    placeholder={t("vrrpModal.selectTrackInterface")}
                  />
                  <div className="flex items-center gap-3 rounded-lg border p-3">
                    <Checkbox
                      id="track_exclude"
                      disabled={loading}
                      checked={draft.track_exclude_vrrp_interface}
                      onCheckedChange={(v) => set("track_exclude_vrrp_interface")(v === true)}
                    />
                    <label htmlFor="track_exclude" className="text-sm font-medium cursor-pointer">
                      {t("vrrpModal.excludeVrrpInterface")}
                    </label>
                  </div>
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-health-check">
                  <p id="vrrp-health-check" className="text-sm font-medium leading-none">{t("healthCheck")}</p>
                  <HealthCheckFields
                    value={draft.health_check}
                    onChange={set("health_check")}
                    timeoutSupported={timeoutSupported}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-garp">
                  <p id="vrrp-garp" className="text-sm font-medium leading-none">{t("garp")}</p>
                  <GarpFields value={draft.garp} onChange={set("garp")} disabled={loading} />
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-transition-scripts">
                  <p id="vrrp-transition-scripts" className="text-sm font-medium leading-none">{t("transitionScripts")}</p>
                  <TransitionScriptFields value={draft.transition_script} onChange={set("transition_script")} disabled={loading} />
                </div>

                <div className="space-y-3" role="group" aria-labelledby="vrrp-other">
                  <p id="vrrp-other" className="text-sm font-medium leading-none">{t("vrrpModal.otherOptions")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="vrrp-hello-source" className="text-xs text-muted-foreground">{t("vrrpModal.helloSourceAddress")}</Label>
                      <Input
                        id="vrrp-hello-source"
                        disabled={loading}
                        value={draft.hello_source_address}
                        onChange={(e) => set("hello_source_address")(e.target.value)}
                        placeholder={t("vrrpModal.helloSourcePlaceholder")}
                        className="font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-3 rounded-lg border p-3">
                      <Checkbox
                        id="rfc3768"
                        disabled={loading}
                        checked={draft.rfc3768_compatibility}
                        onCheckedChange={(v) => set("rfc3768_compatibility")(v === true)}
                      />
                      <label htmlFor="rfc3768" className="text-sm font-medium cursor-pointer">
                        {t("vrrpModal.rfc3768")}
                      </label>
                    </div>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => close(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("vrrpModal.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
