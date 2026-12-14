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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import type { PimCapabilities, PimIgmpJoin, PimInterface } from "@/lib/api/pim";
import {
  pimInterfaceProblem,
  pimJoinsForGroups,
  pimProblemArgs,
  pimRange,
  pimText,
  type PimInterfaceDraft,
  type PimProblem,
} from "@/lib/api/pim-save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";

interface PimInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (iface: PimInterfaceDraft) => Promise<void>;
  existingInterface?: PimInterface | null;
  /** Interfaces that already have a PIM node; Add offers only the others. */
  configuredInterfaces: string[];
  /** `protocols bfd profile` names for the BFD profile picker. */
  bfdProfileNames: string[];
  capabilities: Pick<PimCapabilities, "ranges"> | null;
}

const str = (value: number | string | null | undefined) => pimText(value);

// Problems whose field sits on the IGMP tab; every other problem is on the PIM tab.
const IGMP_PROBLEMS: ReadonlySet<PimProblem["key"]> = new Set<PimProblem["key"]>([
  "queryIntervalRange",
  "queryMaxResponseRange",
  "igmpVersionRange",
  "joinGroupInvalid",
  "joinGroupReserved",
  "joinExists",
  "joinSourceInvalid",
  "joinSourceExists",
]);

/** The modal tab that holds the field a problem is about. */
export function pimProblemTab(problem: PimProblem): "pim" | "igmp" {
  return IGMP_PROBLEMS.has(problem.key) ? "igmp" : "pim";
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function PimInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  configuredInterfaces,
  bfdProfileNames,
  capabilities,
}: PimInterfaceModalProps) {
  const t = useTranslations("pim");
  const tc = useTranslations("common");
  const isEditMode = !!existingInterface;
  const existing = existingInterface ?? null;
  const igmp = existing?.igmp ?? null;

  // PIM form state
  const [name, setName] = useState(existing?.name ?? "");
  const [bfd, setBfd] = useState(existing?.bfd ?? false);
  const [bfdProfile, setBfdProfile] = useState(existing?.bfd_profile ?? "");
  const [drPriority, setDrPriority] = useState(str(existing?.dr_priority));
  const [hello, setHello] = useState(str(existing?.hello));
  const [sourceAddress, setSourceAddress] = useState(existing?.source_address ?? "");
  const [passive, setPassive] = useState(existing?.passive ?? false);
  const [noBsm, setNoBsm] = useState(existing?.no_bsm ?? false);
  const [noUnicastBsm, setNoUnicastBsm] = useState(existing?.no_unicast_bsm ?? false);

  // IGMP form state
  const [igmpEnabled, setIgmpEnabled] = useState(igmp !== null);
  const [igmpDisabled, setIgmpDisabled] = useState(igmp?.disabled ?? false);
  const [igmpQueryInterval, setIgmpQueryInterval] = useState(str(igmp?.query_interval));
  const [igmpQueryMaxResponseTime, setIgmpQueryMaxResponseTime] = useState(str(igmp?.query_max_response_time));
  const [igmpVersion, setIgmpVersion] = useState(str(igmp?.version));
  const [igmpJoins, setIgmpJoins] = useState<PimIgmpJoin[]>(
    igmp?.joins.map((j) => ({ group: j.group, source_addresses: [...j.source_addresses] })) ?? [],
  );
  const [pendingJoinGroup, setPendingJoinGroup] = useState("");
  // Text in each join's source add box, by join group.
  const [pendingSources, setPendingSources] = useState<Record<string, string>>({});

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("pim");

  const drRange = pimRange(capabilities, "dr_priority");
  const helloRange = pimRange(capabilities, "hello");
  const queryRange = pimRange(capabilities, "query_interval");
  const maxResponseRange = pimRange(capabilities, "query_max_response_time");
  const versionRange = pimRange(capabilities, "igmp_version");
  const igmpVersions = versionRange
    ? Array.from({ length: versionRange.max - versionRange.min + 1 }, (_, i) => String(versionRange.min + i))
    : [];
  const rangeText = (range: { min: number; max: number } | null) => (range ? `${range.min}-${range.max}` : "");

  const problemText = (problem: PimProblem) => t(`validation.${problem.key}`, pimProblemArgs(problem));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setError(null);
  };

  // IGMP joins (draft edits, saved with the form). A join group is a tag with its own source list.
  const joinGroups = igmpJoins.map((j) => j.group);

  const setJoinGroups = (groups: string[]) => {
    setIgmpJoins(pimJoinsForGroups(igmpJoins, groups));
    // A removed group takes the text of its source add box with it.
    setPendingSources((prev) => Object.fromEntries(Object.entries(prev).filter(([group]) => groups.includes(group))));
  };

  const setJoinSources = (group: string) => (sources: string[]) =>
    setIgmpJoins(igmpJoins.map((j) => (j.group === group ? { ...j, source_addresses: sources } : j)));

  // A join group is free text until the save check, so it is only read as an own key.
  const pendingSource = (group: string) => (Object.hasOwn(pendingSources, group) ? pendingSources[group] : "");

  const setPendingSource = (group: string) => (text: string) =>
    setPendingSources((prev) => ({ ...prev, [group]: text }));

  const handleSubmit = async () => {
    // A group or source typed but not added with + is saved too, not dropped.
    const joins = pimJoinsForGroups(igmpJoins, withPendingValue(joinGroups, pendingJoinGroup)).map((join) => ({
      ...join,
      source_addresses: withPendingValue(join.source_addresses, pendingSource(join.group)),
    }));
    const iface: PimInterfaceDraft = {
      name,
      bfd,
      bfd_profile: bfd ? bfdProfile : "",
      dr_priority: drPriority,
      hello,
      no_bsm: noBsm,
      no_unicast_bsm: noUnicastBsm,
      passive,
      source_address: sourceAddress,
      igmp: igmpEnabled
        ? {
            disabled: igmpDisabled,
            joins,
            query_interval: igmpQueryInterval,
            query_max_response_time: igmpQueryMaxResponseTime,
            version: igmpVersion,
          }
        : null,
    };
    const problem = pimInterfaceProblem(existing, iface, capabilities, configuredInterfaces);
    if (problem) {
      setActiveTab(pimProblemTab(problem));
      setError(problemText(problem));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setIgmpJoins(joins);
      setPendingJoinGroup("");
      setPendingSources({});
      await onSubmit(iface);
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setLoading(false);
    }
  };

  const igmpOff = loading || !igmpEnabled;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("interfaceModal.editDescription", { name: existing?.name ?? "" })
              : t("interfaceModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="pim">{t("interfaceModal.tabPim")}</TabsTrigger>
            <TabsTrigger value="igmp">{t("interfaceModal.tabIgmp")}</TabsTrigger>
          </TabsList>

            {/* PIM Settings Tab */}
            <TabsContent value="pim" className="mt-2">
              <div className="space-y-5 pb-2">
                {/* Interface Name */}
                <div className="space-y-2">
                  <Label htmlFor="pim-iface-name">{t("interfaceModal.interface")}</Label>
                  <InterfaceSelect
                    id="pim-iface-name"
                    value={name}
                    onValueChange={setName}
                    disabled={isEditMode || loading}
                    className={isEditMode ? "bg-muted" : ""}
                    placeholder={tc("selectInterface")}
                    filter={(item) => isEditMode || !configuredInterfaces.includes(item.name)}
                  />
                </div>

                {/* BFD */}
                <div className="space-y-3">
                  <div className="flex items-center space-x-2">
                    <Checkbox id="pim-bfd" checked={bfd} disabled={loading} onCheckedChange={(c) => setBfd(!!c)} />
                    <Label htmlFor="pim-bfd">{t("interfaceModal.enableBfd")}</Label>
                  </div>
                  {bfd && (
                    <div className="ml-6 space-y-2">
                      <Label htmlFor="pim-bfd-profile">{t("interfaceModal.bfdProfile")}</Label>
                      <NamedListSelect
                        id="pim-bfd-profile"
                        value={bfdProfile}
                        names={bfdProfileNames}
                        disabled={loading}
                        onValueChange={setBfdProfile}
                      />
                    </div>
                  )}
                </div>

                {/* DR Priority */}
                <div className="space-y-2">
                  <Label htmlFor="pim-dr-priority">{t("interfaceModal.drPriority")}</Label>
                  <Input
                    id="pim-dr-priority"
                    inputMode="numeric"
                    value={drPriority}
                    disabled={loading}
                    onChange={(e) => setDrPriority(e.target.value)}
                    placeholder={rangeText(drRange)}
                  />
                </div>

                {/* Hello Interval */}
                <div className="space-y-2">
                  <Label htmlFor="pim-hello">{t("interfaceModal.helloInterval")}</Label>
                  <Input
                    id="pim-hello"
                    inputMode="numeric"
                    value={hello}
                    disabled={loading}
                    onChange={(e) => setHello(e.target.value)}
                    placeholder={rangeText(helloRange)}
                  />
                </div>

                {/* Source Address */}
                <div className="space-y-2">
                  <Label htmlFor="pim-source-addr">{t("interfaceModal.sourceAddress")}</Label>
                  <Input
                    id="pim-source-addr"
                    value={sourceAddress}
                    disabled={loading}
                    onChange={(e) => setSourceAddress(e.target.value)}
                    placeholder={t("interfaceModal.sourceAddressPlaceholder")}
                    className="font-mono"
                  />
                </div>

                {/* Flags */}
                <div className="space-y-3" role="group" aria-labelledby="pim-iface-flags">
                  <p id="pim-iface-flags" className="text-sm font-medium leading-none">{t("interfaceModal.flags")}</p>
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2">
                      <Checkbox id="pim-passive" checked={passive} disabled={loading} onCheckedChange={(c) => setPassive(!!c)} />
                      <Label htmlFor="pim-passive">{t("interfaceModal.passive")}</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Checkbox id="pim-no-bsm" checked={noBsm} disabled={loading} onCheckedChange={(c) => setNoBsm(!!c)} />
                      <Label htmlFor="pim-no-bsm">{t("interfaceModal.noBsm")}</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="pim-no-unicast-bsm"
                        checked={noUnicastBsm}
                        disabled={loading}
                        onCheckedChange={(c) => setNoUnicastBsm(!!c)}
                      />
                      <Label htmlFor="pim-no-unicast-bsm">{t("interfaceModal.noUnicastBsm")}</Label>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* IGMP Settings Tab */}
            <TabsContent value="igmp" className="mt-2">
              <div className="space-y-5 pb-2">
                {/* IGMP node */}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="igmp-enable"
                    checked={igmpEnabled}
                    disabled={loading}
                    onCheckedChange={(c) => setIgmpEnabled(!!c)}
                  />
                  <Label htmlFor="igmp-enable">{t("interfaceModal.enableIgmp")}</Label>
                </div>

                {/* Disable IGMP */}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="igmp-disable"
                    checked={igmpDisabled}
                    disabled={igmpOff}
                    onCheckedChange={(c) => setIgmpDisabled(!!c)}
                  />
                  <Label htmlFor="igmp-disable">{t("interfaceModal.disableIgmp")}</Label>
                </div>

                {/* Query Interval */}
                <div className="space-y-2">
                  <Label htmlFor="igmp-query-interval">{t("interfaceModal.queryInterval")}</Label>
                  <Input
                    id="igmp-query-interval"
                    inputMode="numeric"
                    value={igmpQueryInterval}
                    disabled={igmpOff}
                    onChange={(e) => setIgmpQueryInterval(e.target.value)}
                    placeholder={rangeText(queryRange)}
                  />
                </div>

                {/* Query Max Response Time */}
                <div className="space-y-2">
                  <Label htmlFor="igmp-query-max-response">{t("interfaceModal.queryMaxResponseTime")}</Label>
                  <Input
                    id="igmp-query-max-response"
                    inputMode="numeric"
                    value={igmpQueryMaxResponseTime}
                    disabled={igmpOff}
                    onChange={(e) => setIgmpQueryMaxResponseTime(e.target.value)}
                    placeholder={rangeText(maxResponseRange)}
                  />
                </div>

                {/* IGMP Version */}
                <div className="space-y-2">
                  <Label htmlFor="igmp-version">{t("interfaceModal.igmpVersion")}</Label>
                  <NamedListSelect
                    id="igmp-version"
                    value={igmpVersion}
                    names={igmpVersions}
                    labels={Object.fromEntries(igmpVersions.map((v) => [v, t("interfaceModal.version", { version: v })]))}
                    noneLabel={tc("default")}
                    disabled={igmpOff}
                    onValueChange={setIgmpVersion}
                  />
                </div>

                {/* IGMP Joins */}
                <MultiValueInput
                  id="igmp-join-group"
                  label={t("interfaceModal.joinGroups")}
                  values={joinGroups}
                  onChange={editList(setJoinGroups)}
                  draft={pendingJoinGroup}
                  onDraftChange={editList(setPendingJoinGroup)}
                  placeholder={t("interfaceModal.groupPlaceholder")}
                  disabled={igmpOff}
                />
                {igmpJoins.map((join) => (
                  <MultiValueInput
                    key={join.group}
                    label={t("interfaceModal.joinSources", { group: join.group })}
                    values={join.source_addresses}
                    onChange={editList(setJoinSources(join.group))}
                    draft={pendingSource(join.group)}
                    onDraftChange={editList(setPendingSource(join.group))}
                    placeholder={t("interfaceModal.addSourcePlaceholder")}
                    disabled={igmpOff}
                  />
                ))}
              </div>
            </TabsContent>
        </Tabs>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("adding")}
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
