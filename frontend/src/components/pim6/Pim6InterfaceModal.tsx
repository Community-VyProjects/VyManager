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
import { canonicalPrefix } from "@/lib/validators/ip-address";
import type { Pim6Capabilities, Pim6Interface, Pim6MldJoin, Pim6RangeKey } from "@/lib/api/pim6";
import { pimProblemArgs, pimRange, pimText } from "@/lib/api/pim-save-ops";
import {
  pim6InterfaceProblem,
  pim6JoinsForGroups,
  type Pim6InterfaceDraft,
  type Pim6Problem,
} from "@/lib/api/pim6-save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import type { ApiError } from "@/lib/types/api";

interface Pim6InterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (iface: Pim6InterfaceDraft) => Promise<void>;
  existingInterface?: Pim6Interface | null;
  /** Interfaces that already have a PIMv6 node; Add offers only the others. */
  configuredInterfaces: string[];
  capabilities: Pick<Pim6Capabilities, "ranges"> | null;
}

const str = (value: number | string | null | undefined) => pimText(value);

// Problems whose field sits on the MLD tab; every other problem is on the PIMv6 tab.
const MLD_PROBLEMS: ReadonlySet<Pim6Problem["key"]> = new Set<Pim6Problem["key"]>([
  "mldIntervalRange",
  "lastMemberQueryCountRange",
  "mldVersionRange",
  "joinGroupInvalid",
  "joinExists",
  "joinSourceInvalid",
  "joinSourceExists",
]);

/** The modal tab that holds the field a problem is about. */
export function pim6ProblemTab(problem: Pim6Problem): "pim6" | "mld" {
  return MLD_PROBLEMS.has(problem.key) ? "mld" : "pim6";
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function Pim6InterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  configuredInterfaces,
  capabilities,
}: Pim6InterfaceModalProps) {
  const t = useTranslations("pim6");
  const tc = useTranslations("common");
  const isEditMode = !!existingInterface;
  const existing = existingInterface ?? null;
  const mld = existing?.mld ?? null;

  // PIMv6 form state
  const [name, setName] = useState(existing?.name ?? "");
  const [drPriority, setDrPriority] = useState(str(existing?.dr_priority));
  const [hello, setHello] = useState(str(existing?.hello));
  const [passive, setPassive] = useState(existing?.passive ?? false);
  const [noBsm, setNoBsm] = useState(existing?.no_bsm ?? false);
  const [noUnicastBsm, setNoUnicastBsm] = useState(existing?.no_unicast_bsm ?? false);

  // MLD form state
  const [mldEnabled, setMldEnabled] = useState(mld !== null);
  const [mldDisabled, setMldDisabled] = useState(mld?.disabled ?? false);
  const [mldInterval, setMldInterval] = useState(str(mld?.interval));
  const [mldLastMemberQueryCount, setMldLastMemberQueryCount] = useState(str(mld?.last_member_query_count));
  // No value for these two can commit on VyOS (READ_ONLY_MLD_LEAVES): a loaded one is shown read-only and can be removed.
  const loadedLmqi = str(mld?.last_member_query_interval);
  const loadedMaxResponse = str(mld?.max_response_time);
  const [removeLmqi, setRemoveLmqi] = useState(false);
  const [removeMaxResponse, setRemoveMaxResponse] = useState(false);
  const [mldVersion, setMldVersion] = useState(str(mld?.version));
  const [mldJoins, setMldJoins] = useState<Pim6MldJoin[]>(
    mld?.joins.map((j) => ({ group: j.group, sources: [...j.sources] })) ?? [],
  );
  const [pendingJoinGroup, setPendingJoinGroup] = useState("");
  // Text in each join's source add box, by join group.
  const [pendingSources, setPendingSources] = useState<Record<string, string>>({});

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("pim6");

  const rangeText = (key: Pim6RangeKey) => {
    const range = pimRange(capabilities, key);
    return range ? `${range.min}-${range.max}` : "";
  };

  const versionRange = pimRange(capabilities, "mld_version");
  const mldVersions = versionRange
    ? Array.from({ length: versionRange.max - versionRange.min + 1 }, (_, i) => String(versionRange.min + i))
    : [];

  const problemText = (problem: Pim6Problem) => t(`validation.${problem.key}`, pimProblemArgs(problem));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = listEditor(() => setError(null));

  // MLD joins (draft edits, saved with the form). A join group is a tag with its own source list.
  const joinGroups = mldJoins.map((j) => j.group);

  const setJoinGroups = (groups: string[]) => {
    setMldJoins(pim6JoinsForGroups(mldJoins, groups));
    // A removed group takes the text of its source add box with it.
    setPendingSources((prev) => Object.fromEntries(Object.entries(prev).filter(([group]) => groups.includes(group))));
  };

  const setJoinSources = (group: string) => (sources: string[]) =>
    setMldJoins(mldJoins.map((j) => (j.group === group ? { ...j, sources } : j)));

  // A join group is free text until the save check, so it is only read as an own key.
  const pendingSource = (group: string) => (Object.hasOwn(pendingSources, group) ? pendingSources[group] : "");

  const setPendingSource = (group: string) => (text: string) =>
    setPendingSources((prev) => ({ ...prev, [group]: text }));

  const handleSubmit = async () => {
    // A group or source typed but not added with + is saved too, not dropped.
    const joins = pim6JoinsForGroups(mldJoins, withPendingValue(joinGroups, pendingJoinGroup, canonicalPrefix)).map((join) => ({
      ...join,
      sources: withPendingValue(join.sources, pendingSource(join.group), canonicalPrefix),
    }));
    const iface: Pim6InterfaceDraft = {
      name,
      dr_priority: drPriority,
      hello,
      no_bsm: noBsm,
      no_unicast_bsm: noUnicastBsm,
      passive,
      mld: mldEnabled
        ? {
            disabled: mldDisabled,
            interval: mldInterval,
            last_member_query_count: mldLastMemberQueryCount,
            last_member_query_interval: removeLmqi ? "" : loadedLmqi,
            max_response_time: removeMaxResponse ? "" : loadedMaxResponse,
            version: mldVersion,
            joins,
          }
        : null,
    };
    const problem = pim6InterfaceProblem(existing, iface, capabilities, configuredInterfaces);
    if (problem) {
      setActiveTab(pim6ProblemTab(problem));
      setError(problemText(problem));
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setMldJoins(joins);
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

  const mldOff = loading || !mldEnabled;

  const numberInput = (id: string, label: string, value: string, onChange: (v: string) => void,
    key: Pim6RangeKey, disabled: boolean) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder={rangeText(key)}
      />
    </div>
  );

  const readOnlyLeaf = (id: string, text: string, removeLabel: string, removed: boolean, setRemoved: (v: boolean) => void) => (
    <div className="space-y-2">
      <p className="text-sm font-mono">{text}</p>
      <div className="flex items-center space-x-2">
        <Checkbox id={id} checked={removed} disabled={mldOff} onCheckedChange={(c) => setRemoved(c === true)} />
        <Label htmlFor={id} className="text-sm font-normal cursor-pointer">{removeLabel}</Label>
      </div>
    </div>
  );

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
            <TabsTrigger value="pim6">{t("interfaceModal.tabPim6")}</TabsTrigger>
            <TabsTrigger value="mld">{t("interfaceModal.tabMld")}</TabsTrigger>
          </TabsList>

          {/* PIMv6 Settings Tab */}
          <TabsContent value="pim6" className="mt-2">
            <div className="space-y-5 pb-2">
              {/* Interface Name */}
              <div className="space-y-2">
                <Label htmlFor="pim6-iface-name">{t("interfaceModal.interface")}</Label>
                <InterfaceSelect
                  id="pim6-iface-name"
                  value={name}
                  onValueChange={setName}
                  disabled={isEditMode || loading}
                  className={isEditMode ? "bg-muted" : ""}
                  placeholder={tc("selectInterface")}
                  filter={(item) => isEditMode || !configuredInterfaces.includes(item.name)}
                />
              </div>

              {numberInput("pim6-dr-priority", t("interfaceModal.drPriority"), drPriority, setDrPriority, "dr_priority", loading)}
              {numberInput("pim6-hello", t("interfaceModal.helloInterval"), hello, setHello, "hello", loading)}

              {/* Flags */}
              <div className="space-y-3" role="group" aria-labelledby="pim6-iface-flags">
                <p id="pim6-iface-flags" className="text-sm font-medium leading-none">{t("interfaceModal.flags")}</p>
                <div className="space-y-2">
                  <div className="flex items-center space-x-2">
                    <Checkbox id="pim6-passive" checked={passive} disabled={loading} onCheckedChange={(c) => setPassive(!!c)} />
                    <Label htmlFor="pim6-passive">{t("interfaceModal.passive")}</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox id="pim6-no-bsm" checked={noBsm} disabled={loading} onCheckedChange={(c) => setNoBsm(!!c)} />
                    <Label htmlFor="pim6-no-bsm">{t("interfaceModal.noBsm")}</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="pim6-no-unicast-bsm"
                      checked={noUnicastBsm}
                      disabled={loading}
                      onCheckedChange={(c) => setNoUnicastBsm(!!c)}
                    />
                    <Label htmlFor="pim6-no-unicast-bsm">{t("interfaceModal.noUnicastBsm")}</Label>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* MLD Settings Tab */}
          <TabsContent value="mld" className="mt-2">
            <div className="space-y-5 pb-2">
              {/* MLD node */}
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="mld-enable"
                  checked={mldEnabled}
                  disabled={loading}
                  onCheckedChange={(c) => setMldEnabled(!!c)}
                />
                <Label htmlFor="mld-enable">{t("interfaceModal.enableMld")}</Label>
              </div>

              {/* Disable MLD */}
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="mld-disable"
                  checked={mldDisabled}
                  disabled={mldOff}
                  onCheckedChange={(c) => setMldDisabled(!!c)}
                />
                <Label htmlFor="mld-disable">{t("interfaceModal.disableMld")}</Label>
              </div>

              {/* MLD Version */}
              <div className="space-y-2">
                <Label htmlFor="mld-version">{t("interfaceModal.mldVersion")}</Label>
                <NamedListSelect
                  id="mld-version"
                  value={mldVersion}
                  names={mldVersions}
                  labels={Object.fromEntries(mldVersions.map((v) => [v, t("interfaceModal.version", { version: v })]))}
                  noneLabel={tc("default")}
                  disabled={mldOff}
                  onValueChange={setMldVersion}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {numberInput("mld-interval", t("interfaceModal.queryInterval"), mldInterval, setMldInterval,
                  "mld_interval", mldOff)}
                {numberInput("mld-lmqc", t("interfaceModal.lastMemberQueryCount"), mldLastMemberQueryCount,
                  setMldLastMemberQueryCount, "last_member_query_count", mldOff)}
              </div>

              {loadedLmqi && readOnlyLeaf("mld-lmqi-remove", t("interfaceModal.lastMemberQueryIntervalReadOnly",
                { value: loadedLmqi }), t("interfaceModal.removeLastMemberQueryInterval"), removeLmqi, setRemoveLmqi)}
              {loadedMaxResponse && readOnlyLeaf("mld-max-response-remove", t("interfaceModal.maxResponseTimeReadOnly",
                { value: loadedMaxResponse }), t("interfaceModal.removeMaxResponseTime"), removeMaxResponse, setRemoveMaxResponse)}

              {/* MLD Joins */}
              <MultiValueInput
                id="mld-join-group"
                label={t("interfaceModal.joinGroups")}
                values={joinGroups}
                onChange={editList(setJoinGroups)}
                draft={pendingJoinGroup}
                onDraftChange={editList(setPendingJoinGroup)}
                compareKey={canonicalPrefix}
                placeholder={t("interfaceModal.groupPlaceholder")}
                disabled={mldOff}
              />
              {mldJoins.map((join) => (
                <MultiValueInput
                  key={join.group}
                  label={t("interfaceModal.joinSources", { group: join.group })}
                  values={join.sources}
                  onChange={editList(setJoinSources(join.group))}
                  draft={pendingSource(join.group)}
                  onDraftChange={editList(setPendingSource(join.group))}
                  compareKey={canonicalPrefix}
                  placeholder={t("interfaceModal.addSourcePlaceholder")}
                  disabled={mldOff}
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
