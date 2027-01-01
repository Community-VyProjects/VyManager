"use client";

import { useMemo, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VrfSelect } from "@/components/ui/vrf-select";
import { Plus, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { StaticRoute, StaticRouteLeafRanges } from "@/lib/api/static-routes";
import {
  emptyBfdSource,
  emptyInterface,
  emptyNextHop,
  staticRouteFields,
  staticRouteProblem,
  type BfdSourceFields,
  type InterfaceFields,
  type NextHopFields,
  type RouteFamily,
  type StaticRouteFeatures,
  type StaticRouteFields,
  type StaticRouteProblem,
  type StaticRouteScope,
} from "@/lib/api/static-routes-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { lockedIdentity, modalIsEdit } from "@/lib/modal-mode";
import { keywordOptions } from "@/lib/keyword-options";
import { saveStaticRoute } from "./static-route-actions";

const PICKS = ["bfdProfiles"] as const;

interface StaticRouteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  scope: StaticRouteScope;
  /** Family of a new route; an edit uses the loaded route's family. */
  family: RouteFamily;
  existing?: StaticRoute | null;
  features: StaticRouteFeatures;
  /** What the VRF of a next hop or an interface takes beside a VRF name, from capabilities. */
  vrfKeywords: string[];
  /** Numeric bounds, from capabilities. */
  ranges: StaticRouteLeafRanges;
  /** Destinations this scope and family already have. */
  configured: string[];
}

export function StaticRouteModal({
  open,
  onOpenChange,
  onSuccess,
  scope,
  family,
  existing,
  features,
  vrfKeywords,
  ranges,
  configured,
}: StaticRouteModalProps) {
  const t = useTranslations("staticRoutes");
  const tr = useTranslations("routingExtras");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const effectiveFamily: RouteFamily = isEdit ? existing.route_type : family;
  const initial = useMemo(() => staticRouteFields(existing), [existing]);

  const [draft, setDraft] = useState<StaticRouteFields>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { lists: { bfdProfiles }, error: bfdLoadError } = usePickLists(PICKS, open);

  const seedKey = open ? JSON.stringify(initial) : "";
  const [seed, setSeed] = useState(seedKey);
  if (seedKey !== seed) {
    setSeed(seedKey);
    setDraft(initial);
    setError(null);
  }

  // A save in flight keeps the modal open so its result is shown.
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const patch = (fields: Partial<StaticRouteFields>) => setDraft((d) => ({ ...d, ...fields }));
  const lockedDestination = lockedIdentity(existing, (r) => r.destination, draft.destination);
  const segments = effectiveFamily === "ipv6" || features.ipv4Segments;

  const updateNextHop = (index: number, fields: Partial<NextHopFields>) =>
    patch({ nextHops: draft.nextHops.map((nh, i) => (i === index ? { ...nh, ...fields } : nh)) });
  const updateSource = (index: number, srcIndex: number, fields: Partial<BfdSourceFields>) =>
    updateNextHop(index, {
      sources: draft.nextHops[index].sources.map((src, i) => (i === srcIndex ? { ...src, ...fields } : src)),
    });
  const updateInterface = (index: number, fields: Partial<InterfaceFields>) =>
    patch({ interfaces: draft.interfaces.map((row, i) => (i === index ? { ...row, ...fields } : row)) });

  const problemMessage = (issue: StaticRouteProblem): string => {
    switch (issue.problem) {
      case "range":
        // Without a next hop or interface it is of the blackhole or reject section, one of which is on.
        return tc("rowError", {
          name: issue.params.name ?? t(draft.reject ? "modal.rejectRoute" : "modal.blackholeRoute"),
          error: tc("rangeError", {
            field: t(issue.field === "tag" ? "modal.tag" : "modal.distanceMetric"),
            ...issue.params,
          }),
        });
      case "descriptionQuote":
      case "descriptionTooLong":
      case "descriptionMultiline":
        return tc(issue.problem, issue.params);
      case "nextHopAddressRequired":
        return tr("validation.nextHopAddressRequired");
      case "nextHopDuplicate":
      case "interfaceDuplicate":
        return tr(`validation.${issue.problem}`, issue.params);
      case "destinationExists":
      case "nextHopAddressInvalid":
      case "sourceRequired":
      case "sourceInvalid":
      case "sourceDuplicate":
        return t(`validation.${issue.problem}`, issue.params);
      default:
        return t(`validation.${issue.problem}`);
    }
  };

  const handleSubmit = async () => {
    const problem = staticRouteProblem(isEdit ? initial : null, draft, effectiveFamily, configured, features, ranges);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveStaticRoute(scope, effectiveFamily, isEdit ? initial : null, draft, features);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("modal.updateFailed") : t("modal.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  const type = effectiveFamily === "ipv4" ? t("family.ipv4") : t("family.ipv6");
  const title = (() => {
    if (scope.kind === "table") {
      return isEdit
        ? t("modal.editTitleTable", { id: String(scope.tableId) })
        : t("modal.createTitleTable", { type, id: String(scope.tableId) });
    }
    if (scope.kind === "vrf") {
      return isEdit ? t("modal.editTitleVrf", { vrf: scope.vrf }) : t("modal.createTitleVrf", { type, vrf: scope.vrf });
    }
    return isEdit ? t("modal.editTitle") : t("modal.createTitle", { type });
  })();

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("modal.editDescription", { destination: existing.destination })
              : t("modal.createDescription", { family: type })}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="min-w-0">
        <Tabs defaultValue="basic" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="basic">{t("modal.tabs.basic")}</TabsTrigger>
            <TabsTrigger value="routing">{t("modal.tabs.routing")}</TabsTrigger>
          </TabsList>

          <TabsContent value="basic" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="destination">
                {t("modal.destinationNetwork")} {isEdit ? null : <span className="text-destructive">*</span>}
              </Label>
              <Input
                id="destination"
                placeholder={t("modal.example", { value: effectiveFamily === "ipv4" ? "10.0.0.0/24" : "2001:db8::/32" })}
                value={lockedDestination.value}
                disabled={lockedDestination.disabled}
                className={lockedDestination.disabled ? "bg-muted" : undefined}
                onChange={(e) => patch({ destination: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{tc("description")}</Label>
              <Input
                id="description"
                placeholder={t("modal.descriptionPlaceholder")}
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </div>

            {effectiveFamily === "ipv4" && (
              <div className="space-y-2">
                <Label htmlFor="dhcp-interfaces">{t("modal.dhcpInterfaces")}</Label>
                {features.dhcpInterfaceMulti ? (
                  <InterfaceMultiSelect
                    id="dhcp-interfaces"
                    values={draft.dhcpInterfaces}
                    onChange={(values) => patch({ dhcpInterfaces: values })}
                    disabled={saving}
                  />
                ) : (
                  <InterfaceSelect
                    disabled={saving}
                    id="dhcp-interfaces"
                    value={draft.dhcpInterfaces[0] ?? ""}
                    onValueChange={(value) => patch({ dhcpInterfaces: value ? [value] : [] })}
                    noneOption={{ label: tc("none"), value: "" }}
                    placeholder={tc("none")}
                  />
                )}
              </div>
            )}
          </TabsContent>

          <TabsContent value="routing" className="space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold">{tr("shared.nextHops")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => patch({ nextHops: [...draft.nextHops, emptyNextHop()] })}
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {t("modal.addNextHop")}
                </Button>
              </div>

              {draft.nextHops.length > 0 ? (
                draft.nextHops.map((nh, index) => (
                  <div key={index} className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{t("modal.nextHopN", { n: index + 1 })}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={tc("delete")}
                        onClick={() => patch({ nextHops: draft.nextHops.filter((_, i) => i !== index) })}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor={`nh-${index}-address`}>
                          {t("modal.address")} <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id={`nh-${index}-address`}
                          placeholder={t("modal.example", { value: effectiveFamily === "ipv4" ? "192.168.1.1" : "2001:db8::1" })}
                          value={nh.address}
                          onChange={(e) => updateNextHop(index, { address: e.target.value })}
                        />
                      </div>
                      <NumberField
                        id={`nh-${index}-distance`}
                        label={t("modal.distanceMetric")}
                        value={nh.distance}
                        onChange={(v) => updateNextHop(index, { distance: v })}
                        range={ranges.distance}
                        placeholder={tc("defaultPlaceholder", { value: "1" })}
                      />
                      <div className="space-y-2">
                        <Label htmlFor={`nh-${index}-interface`}>{t("modal.nextHopInterface")}</Label>
                        <InterfaceSelect
                          disabled={saving}
                          id={`nh-${index}-interface`}
                          value={nh.interface}
                          onValueChange={(value) => updateNextHop(index, { interface: value })}
                          noneOption={{ label: tc("none"), value: "" }}
                          placeholder={tc("none")}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor={`nh-${index}-vrf`}>{tc("vrf")}</Label>
                        <VrfSelect
                          disabled={saving}
                          id={`nh-${index}-vrf`}
                          value={nh.vrf}
                          onValueChange={(value) => updateNextHop(index, { vrf: value })}
                          extraOptions={keywordOptions(vrfKeywords, { default: tc("default") })}
                        />
                      </div>
                      {segments && (
                        <div className="space-y-2 col-span-2">
                          <Label htmlFor={`nh-${index}-segments`}>{t("modal.segments")}</Label>
                          <Input
                            id={`nh-${index}-segments`}
                            className="font-mono"
                            value={nh.segments}
                            onChange={(e) => updateNextHop(index, { segments: e.target.value })}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id={`nh-disable-${index}`}
                        checked={nh.disable}
                        onCheckedChange={(checked) => updateNextHop(index, { disable: checked === true })}
                      />
                      <Label htmlFor={`nh-disable-${index}`}>{t("modal.disableNextHop")}</Label>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id={`bfd-enable-${index}`}
                          checked={nh.bfd}
                          onCheckedChange={(checked) => updateNextHop(index, { bfd: checked === true })}
                        />
                        <Label htmlFor={`bfd-enable-${index}`}>{t("modal.enableBfd")}</Label>
                      </div>
                      <div className="ml-6 grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <Label htmlFor={`nh-${index}-bfd-profile`}>{t("modal.bfdProfile")}</Label>
                          <NamedListSelect
                            id={`nh-${index}-bfd-profile`}
                            value={nh.bfdProfile}
                            names={bfdProfiles}
                            onValueChange={(value) => updateNextHop(index, { bfdProfile: value })}
                            disabled={saving || !nh.bfd}
                          />
                        </div>
                        <div className="flex items-end space-x-2 pb-2">
                          <Checkbox
                            id={`bfd-multi-hop-${index}`}
                            checked={nh.multiHop}
                            disabled={!nh.bfd}
                            onCheckedChange={(checked) => updateNextHop(index, { multiHop: checked === true })}
                          />
                          <Label htmlFor={`bfd-multi-hop-${index}`}>{t("modal.multiHop")}</Label>
                        </div>
                      </div>
                      {features.bfdSourceProfile ? (
                        <div className="ml-6 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-medium">{t("modal.multiHopSources")}</p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!nh.bfd || !nh.multiHop}
                              onClick={() => updateNextHop(index, { sources: [...nh.sources, emptyBfdSource()] })}
                            >
                              <Plus className="h-4 w-4 mr-2" />
                              {t("modal.addSource")}
                            </Button>
                          </div>
                          {nh.sources.map((src, srcIndex) => (
                            <div key={srcIndex} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                              <div className="space-y-2">
                                <Label htmlFor={`nh-${index}-source-${srcIndex}`}>{t("modal.multiHopSource")}</Label>
                                <Input
                                  id={`nh-${index}-source-${srcIndex}`}
                                  className="font-mono"
                                  value={src.address}
                                  disabled={!nh.bfd || !nh.multiHop}
                                  onChange={(e) => updateSource(index, srcIndex, { address: e.target.value })}
                                />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor={`nh-${index}-source-${srcIndex}-profile`}>{t("modal.multiHopSourceProfile")}</Label>
                                <NamedListSelect
                                  id={`nh-${index}-source-${srcIndex}-profile`}
                                  value={src.profile}
                                  names={bfdProfiles}
                                  onValueChange={(value) => updateSource(index, srcIndex, { profile: value })}
                                  disabled={saving || !nh.bfd || !nh.multiHop}
                                />
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={tc("delete")}
                                disabled={!nh.bfd || !nh.multiHop}
                                onClick={() =>
                                  updateNextHop(index, { sources: nh.sources.filter((_, i) => i !== srcIndex) })
                                }
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="ml-6 space-y-2">
                          <Label htmlFor={`nh-${index}-source`}>{t("modal.multiHopSource")}</Label>
                          <Input
                            id={`nh-${index}-source`}
                            className="font-mono"
                            value={nh.sources[0]?.address ?? ""}
                            disabled={!nh.bfd || !nh.multiHop}
                            onChange={(e) =>
                              updateNextHop(index, {
                                sources: e.target.value ? [{ address: e.target.value, profile: "" }] : [],
                              })
                            }
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">{t("modal.noNextHops")}</p>
              )}
            </div>

            <div className="space-y-4 border-t pt-4">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold">{t("modal.interfaceRoutes")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => patch({ interfaces: [...draft.interfaces, emptyInterface()] })}
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {tc("addInterface")}
                </Button>
              </div>

              {draft.interfaces.length > 0 ? (
                draft.interfaces.map((row, index) => (
                  <div key={index} className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{t("modal.interfaceN", { n: index + 1 })}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={tc("delete")}
                        onClick={() => patch({ interfaces: draft.interfaces.filter((_, i) => i !== index) })}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor={`iface-${index}-interface`}>
                          {tr("shared.interface")} <span className="text-destructive">*</span>
                        </Label>
                        <InterfaceSelect
                          disabled={saving}
                          id={`iface-${index}-interface`}
                          value={row.interface}
                          onValueChange={(value) => updateInterface(index, { interface: value })}
                          placeholder={tc("selectInterface")}
                        />
                      </div>
                      <NumberField
                        id={`iface-${index}-distance`}
                        label={t("modal.distanceMetric")}
                        value={row.distance}
                        onChange={(v) => updateInterface(index, { distance: v })}
                        range={ranges.distance}
                        placeholder={tc("defaultPlaceholder", { value: "1" })}
                      />
                      <div className="space-y-2">
                        <Label htmlFor={`iface-${index}-vrf`}>{tc("vrf")}</Label>
                        <VrfSelect
                          disabled={saving}
                          id={`iface-${index}-vrf`}
                          value={row.vrf}
                          onValueChange={(value) => updateInterface(index, { vrf: value })}
                          extraOptions={keywordOptions(vrfKeywords, { default: tc("default") })}
                        />
                      </div>
                      {segments && (
                        <div className="space-y-2">
                          <Label htmlFor={`iface-${index}-segments`}>{t("modal.segments")}</Label>
                          <Input
                            id={`iface-${index}-segments`}
                            className="font-mono"
                            value={row.segments}
                            onChange={(e) => updateInterface(index, { segments: e.target.value })}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id={`iface-disable-${index}`}
                        checked={row.disable}
                        onCheckedChange={(checked) => updateInterface(index, { disable: checked === true })}
                      />
                      <Label htmlFor={`iface-disable-${index}`}>{t("modal.disableInterface")}</Label>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">{t("modal.noInterfaces")}</p>
              )}
            </div>

            <div className="space-y-4 border-t pt-4">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="blackhole"
                  checked={draft.blackhole}
                  onCheckedChange={(checked) =>
                    patch({ blackhole: checked === true, reject: checked === true ? false : draft.reject })
                  }
                />
                <Label htmlFor="blackhole" className="text-base font-semibold cursor-pointer">
                  {t("modal.blackholeRoute")}
                </Label>
              </div>
              <div className="ml-6 grid grid-cols-2 gap-3">
                <NumberField
                  id="blackhole-distance"
                  label={t("modal.distanceMetric")}
                  value={draft.blackholeDistance}
                  onChange={(v) => patch({ blackholeDistance: v })}
                  range={ranges.distance}
                  placeholder={tc("defaultPlaceholder", { value: "1" })}
                  disabled={!draft.blackhole}
                />
                <NumberField
                  id="blackhole-tag"
                  label={t("modal.tag")}
                  value={draft.blackholeTag}
                  onChange={(v) => patch({ blackholeTag: v })}
                  range={ranges.tag}
                  placeholder={tc("optional")}
                  disabled={!draft.blackhole}
                />
              </div>
            </div>

            <div className="space-y-4 border-t pt-4">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="reject"
                  checked={draft.reject}
                  onCheckedChange={(checked) =>
                    patch({ reject: checked === true, blackhole: checked === true ? false : draft.blackhole })
                  }
                />
                <Label htmlFor="reject" className="text-base font-semibold cursor-pointer">
                  {t("modal.rejectRoute")}
                </Label>
              </div>
              <div className="ml-6 grid grid-cols-2 gap-3">
                <NumberField
                  id="reject-distance"
                  label={t("modal.distanceMetric")}
                  value={draft.rejectDistance}
                  onChange={(v) => patch({ rejectDistance: v })}
                  range={ranges.distance}
                  placeholder={tc("defaultPlaceholder", { value: "1" })}
                  disabled={!draft.reject}
                />
                <NumberField
                  id="reject-tag"
                  label={t("modal.tag")}
                  value={draft.rejectTag}
                  onChange={(v) => patch({ rejectTag: v })}
                  range={ranges.tag}
                  placeholder={tc("optional")}
                  disabled={!draft.reject}
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>
        </fieldset>

        <FormErrorLine message={bfdLoadError} />
        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? (isEdit ? t("modal.updating") : tc("creating")) : isEdit ? t("modal.updateRoute") : tr("shared.createRoute")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
