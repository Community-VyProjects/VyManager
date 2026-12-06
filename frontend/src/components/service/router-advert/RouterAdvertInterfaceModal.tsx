"use client";

import { useState, type FormEvent, type ReactNode } from "react";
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
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { AlertCircle, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import {
  routerAdvertService,
  type NumericRange,
  type RouterAdvertCapabilities,
  type RouterAdvertInterface,
} from "@/lib/api/router-advert";
import {
  emptyPending,
  interfaceDraft,
  interfaceProblem,
  nat64Draft,
  nat64Problem,
  normalizeInterfaceDraft,
  prefixDraft,
  prefixProblem,
  routeDraft,
  routeProblem,
  withPending,
  type InterfaceDraft,
  type ListField,
  type Nat64Draft,
  type PendingText,
  type PrefixDraft,
  type RouteDraft,
  type RouterAdvertProblem,
} from "@/lib/api/router-advert-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { problemTab, type RouterAdvertTab } from "./router-advert-form";

interface RouterAdvertInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: RouterAdvertInterface | null;
  /** Interfaces already under `service router-advert`; the Add picker leaves them out. */
  configuredNames: string[];
  capabilities: RouterAdvertCapabilities;
  onSuccess: () => void;
}

/** An inline row editor: `index` null adds a row, otherwise it edits that row. */
type RowEditor<T> = { index: number | null; row: T } | null;

export function RouterAdvertInterfaceModal({
  open,
  onOpenChange,
  existing,
  configuredNames,
  capabilities,
  onSuccess,
}: RouterAdvertInterfaceModalProps) {
  const t = useTranslations("routerAdvert");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const { features, values, ranges, defaults } = capabilities;

  const [draft, setDraft] = useState<InterfaceDraft>(() => interfaceDraft(existing));
  const [pending, setPending] = useState<PendingText>(emptyPending);
  const [tab, setTab] = useState<RouterAdvertTab>("general");

  const [prefixEditor, setPrefixEditor] = useState<RowEditor<PrefixDraft>>(null);
  const [routeEditor, setRouteEditor] = useState<RowEditor<RouteDraft>>(null);
  const [nat64Editor, setNat64Editor] = useState<RowEditor<Nat64Draft>>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<InterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };
  const updateKey = <K extends keyof InterfaceDraft>(key: K, value: InterfaceDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };
  const setPendingText = (field: ListField, text: string) => {
    setPending((prev) => ({ ...prev, [field]: text }));
    setError(null);
  };
  const problemText = (problem: RouterAdvertProblem) => t(`validation.${problem.key}`, problem.values);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const others = <T,>(rows: T[], index: number | null, pick: (row: T) => string) =>
    rows.filter((_, i) => i !== index).map(pick);

  // ---- Row editors (one open at a time; row actions hide while one is open) ----

  const editorOpen = prefixEditor !== null || routeEditor !== null || nat64Editor !== null;

  const closeEditors = () => {
    setPrefixEditor(null);
    setRouteEditor(null);
    setNat64Editor(null);
    setRowError(null);
    setError(null);
  };

  const confirmPrefix = () => {
    if (!prefixEditor) return;
    const { index, row } = prefixEditor;
    const problem = prefixProblem(row, others(draft.prefixes, index, (p) => p.prefix), capabilities);
    if (problem) {
      setRowError(problemText(problem));
      return;
    }
    update({
      prefixes: index === null ? [...draft.prefixes, row] : draft.prefixes.map((p, i) => (i === index ? row : p)),
    });
    closeEditors();
  };

  const confirmRoute = () => {
    if (!routeEditor) return;
    const { index, row } = routeEditor;
    const problem = routeProblem(row, others(draft.routes, index, (r) => r.route), capabilities);
    if (problem) {
      setRowError(problemText(problem));
      return;
    }
    update({ routes: index === null ? [...draft.routes, row] : draft.routes.map((r, i) => (i === index ? row : r)) });
    closeEditors();
  };

  const confirmNat64 = () => {
    if (!nat64Editor) return;
    const { index, row } = nat64Editor;
    const problem = nat64Problem(
      row,
      others(draft.nat64Prefixes, index, (n) => n.prefix),
      capabilities,
      draft.intervalMax
    );
    if (problem) {
      setRowError(problemText(problem));
      return;
    }
    update({
      nat64Prefixes:
        index === null ? [...draft.nat64Prefixes, row] : draft.nat64Prefixes.map((n, i) => (i === index ? row : n)),
    });
    closeEditors();
  };

  // ---- Submit ----

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (prefixEditor) {
      setTab("prefixes");
      setError(t("validation.prefixFormOpen"));
      return;
    }
    if (routeEditor) {
      setTab("routes");
      setError(t("validation.routeFormOpen"));
      return;
    }
    if (nat64Editor) {
      setTab("routes");
      setError(t("validation.nat64FormOpen"));
      return;
    }
    const merged = withPending(draft, pending);
    const problem = interfaceProblem(merged, capabilities);
    if (problem) {
      setTab(problemTab(problem.key));
      setError(problemText(problem));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await routerAdvertService.saveInterface(existing, normalizeInterfaceDraft(merged), features);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  // ---- Field helpers ----

  const defaultLabel = (value: string) => t("modal.defaultValue", { value });
  const rangePlaceholder = (range: NumericRange, fallback?: string) =>
    fallback === undefined
      ? t("modal.rangePlaceholder", range)
      : t("modal.rangeDefaultPlaceholder", { ...range, value: fallback });

  const listField = (field: ListField, id: string, label: string, example: string) => (
    <MultiValueInput
      id={id}
      label={label}
      values={draft[field]}
      onChange={(next) => updateKey(field, next)}
      draft={pending[field]}
      onDraftChange={(text) => setPendingText(field, text)}
      placeholder={t("modal.examplePlaceholder", { example })}
      addLabel={t("modal.addValue", { label })}
      removeLabel={(value) => tc("removeValue", { value })}
    />
  );

  const rowActions = (name: string, onEdit: () => void, onRemove: () => void) =>
    !editorOpen && (
      <div className="flex items-center gap-1 ml-1 shrink-0">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={onEdit}
          aria-label={t("modal.editRow", { name })}
        >
          <Pencil className="h-3 w-3" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-destructive hover:text-destructive"
          onClick={onRemove}
          aria-label={t("modal.removeRow", { name })}
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>
    );

  const lifetimeBadge = (key: "validBadge" | "preferredBadge", value: string) =>
    value.trim() && (
      <Badge variant="secondary" className="shrink-0 text-xs">
        {t(`modal.${key}`, { value: value.trim() })}
      </Badge>
    );

  const prefixEditorView = prefixEditor && (
    <RowForm
      onSave={confirmPrefix}
      onCancel={closeEditors}
      error={rowError}
      saveLabel={prefixEditor.index === null ? tc("add") : tc("save")}
    >
      <div className="space-y-1.5">
        <Label htmlFor="ra-prefix" className="text-xs">{t("modal.ipv6Prefix")}</Label>
        <Input
          id="ra-prefix"
          placeholder={t("modal.examplePlaceholder", { example: "2001:db8::/64" })}
          value={prefixEditor.row.prefix}
          onChange={(e) => setPrefixEditor({ ...prefixEditor, row: { ...prefixEditor.row, prefix: e.target.value } })}
          disabled={prefixEditor.index !== null}
          className="font-mono"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ra-prefix-valid" className="text-xs">{t("modal.validLifetime")}</Label>
          <Input
            id="ra-prefix-valid"
            placeholder={t("modal.lifetimePlaceholder", {
              ...ranges.prefix_valid_lifetime,
              keywords: values.lifetime_keywords.join(", "),
              value: defaults.prefix_valid_lifetime,
            })}
            value={prefixEditor.row.validLifetime}
            onChange={(e) =>
              setPrefixEditor({ ...prefixEditor, row: { ...prefixEditor.row, validLifetime: e.target.value } })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-prefix-preferred" className="text-xs">{t("modal.preferredLifetime")}</Label>
          <Input
            id="ra-prefix-preferred"
            placeholder={t("modal.lifetimePlaceholder", {
              ...ranges.prefix_preferred_lifetime,
              keywords: values.lifetime_keywords.join(", "),
              value: defaults.prefix_preferred_lifetime,
            })}
            value={prefixEditor.row.preferredLifetime}
            onChange={(e) =>
              setPrefixEditor({ ...prefixEditor, row: { ...prefixEditor.row, preferredLifetime: e.target.value } })
            }
          />
        </div>
      </div>
      {features.prefix_base_interface && (
        <div className="space-y-1.5">
          <Label htmlFor="ra-prefix-base" className="text-xs">{t("modal.baseInterface")}</Label>
          <InterfaceSelect
            id="ra-prefix-base"
            value={prefixEditor.row.baseInterface}
            onValueChange={(v) => setPrefixEditor({ ...prefixEditor, row: { ...prefixEditor.row, baseInterface: v } })}
            noneOption={{ label: tc("none"), value: "" }}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ["decrementLifetime", "ra-prefix-decr"],
            ["deprecatePrefix", "ra-prefix-depr"],
            ["noAutonomousFlag", "ra-prefix-noauto"],
            ["noOnLinkFlag", "ra-prefix-noonlink"],
          ] as const
        ).map(([key, id]) => (
          <div key={key} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={prefixEditor.row[key]}
              onCheckedChange={(c) => setPrefixEditor({ ...prefixEditor, row: { ...prefixEditor.row, [key]: !!c } })}
            />
            <Label htmlFor={id} className="text-xs cursor-pointer">
              {t(`modal.${key}`)}
            </Label>
          </div>
        ))}
      </div>
    </RowForm>
  );

  const routeEditorView = routeEditor && (
    <RowForm
      onSave={confirmRoute}
      onCancel={closeEditors}
      error={rowError}
      saveLabel={routeEditor.index === null ? tc("add") : tc("save")}
    >
      <div className="space-y-1.5">
        <Label htmlFor="ra-route" className="text-xs">{t("modal.ipv6Route")}</Label>
        <Input
          id="ra-route"
          placeholder={t("modal.examplePlaceholder", { example: "2001:db8::/48" })}
          value={routeEditor.row.route}
          onChange={(e) => setRouteEditor({ ...routeEditor, row: { ...routeEditor.row, route: e.target.value } })}
          disabled={routeEditor.index !== null}
          className="font-mono"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ra-route-preference" className="text-xs">{t("modal.routePreference")}</Label>
          <NamedListSelect
            id="ra-route-preference"
            value={routeEditor.row.preference}
            names={values.preferences}
            onValueChange={(v) => setRouteEditor({ ...routeEditor, row: { ...routeEditor.row, preference: v } })}
            noneLabel={defaultLabel(defaults.route_preference)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ra-route-valid" className="text-xs">{t("modal.validLifetime")}</Label>
          <Input
            id="ra-route-valid"
            placeholder={t("modal.lifetimePlaceholder", {
              ...ranges.route_valid_lifetime,
              keywords: values.lifetime_keywords.join(", "),
              value: defaults.route_valid_lifetime,
            })}
            value={routeEditor.row.validLifetime}
            onChange={(e) =>
              setRouteEditor({ ...routeEditor, row: { ...routeEditor.row, validLifetime: e.target.value } })
            }
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="ra-route-noremove"
          checked={routeEditor.row.noRemoveRoute}
          onCheckedChange={(c) => setRouteEditor({ ...routeEditor, row: { ...routeEditor.row, noRemoveRoute: !!c } })}
        />
        <Label htmlFor="ra-route-noremove" className="text-xs cursor-pointer">
          {t("modal.noRemoveRoute")}
        </Label>
      </div>
    </RowForm>
  );

  const nat64EditorView = nat64Editor && (
    <RowForm
      onSave={confirmNat64}
      onCancel={closeEditors}
      error={rowError}
      saveLabel={nat64Editor.index === null ? tc("add") : tc("save")}
    >
      <div className="space-y-1.5">
        <Label htmlFor="ra-nat64" className="text-xs">{t("modal.nat64Prefix")}</Label>
        <Input
          id="ra-nat64"
          placeholder={t("modal.examplePlaceholder", { example: "64:ff9b::/96" })}
          value={nat64Editor.row.prefix}
          onChange={(e) => setNat64Editor({ ...nat64Editor, row: { ...nat64Editor.row, prefix: e.target.value } })}
          disabled={nat64Editor.index !== null}
          className="font-mono"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ra-nat64-valid" className="text-xs">{t("modal.validLifetime")}</Label>
        <Input
          id="ra-nat64-valid"
          type="number"
          min={ranges.nat64prefix_valid_lifetime.min}
          max={ranges.nat64prefix_valid_lifetime.max}
          placeholder={rangePlaceholder(ranges.nat64prefix_valid_lifetime, defaults.nat64prefix_valid_lifetime)}
          value={nat64Editor.row.validLifetime}
          onChange={(e) =>
            setNat64Editor({ ...nat64Editor, row: { ...nat64Editor.row, validLifetime: e.target.value } })
          }
        />
      </div>
    </RowForm>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("modal.editTitle") : tc("addInterface")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap">{error}</span>
            </div>
          )}

          <Tabs value={tab} onValueChange={(v) => setTab(v as RouterAdvertTab)}>
            <TabsList className="w-full">
              <TabsTrigger value="general" className="flex-1">{t("modal.tabGeneral")}</TabsTrigger>
              <TabsTrigger value="prefixes" className="flex-1">
                {t("modal.tabPrefixes")}
                {draft.prefixes.length > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-xs">{draft.prefixes.length}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="dns" className="flex-1">{t("modal.tabDns")}</TabsTrigger>
              <TabsTrigger value="routes" className="flex-1">
                {t("modal.tabRoutes")}
                {draft.routes.length + draft.nat64Prefixes.length > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-xs">
                    {draft.routes.length + draft.nat64Prefixes.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>

            {/* ---- General ---- */}
            <TabsContent value="general" className="space-y-5 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="ra-iface">{t("modal.interfaceName")}</Label>
                {isEdit ? (
                  <Input id="ra-iface" value={draft.name} disabled className="font-mono" />
                ) : (
                  <InterfaceSelect
                    id="ra-iface"
                    value={draft.name}
                    onValueChange={(name) => update({ name })}
                    filter={(iface) => !configuredNames.includes(iface.name)}
                    placeholder={tc("selectInterface")}
                  />
                )}
              </div>

              <div className="space-y-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {t("modal.timingBehavior")}
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <NumberField
                    id="ra-default-lifetime"
                    label={t("modal.defaultLifetime")}
                    value={draft.defaultLifetime}
                    onChange={(defaultLifetime) => update({ defaultLifetime })}
                    min={0}
                    max={ranges.default_lifetime.max}
                    placeholder={t("modal.defaultLifetimePlaceholder", ranges.default_lifetime)}
                  />
                  <div className="space-y-1.5">
                    <Label htmlFor="ra-default-preference">{t("modal.defaultPreference")}</Label>
                    <NamedListSelect
                      id="ra-default-preference"
                      value={draft.defaultPreference}
                      names={values.preferences}
                      onValueChange={(defaultPreference) => update({ defaultPreference })}
                      noneLabel={defaultLabel(defaults.default_preference)}
                    />
                  </div>
                  <NumberField
                    id="ra-hop-limit"
                    label={t("modal.hopLimit")}
                    value={draft.hopLimit}
                    onChange={(hopLimit) => update({ hopLimit })}
                    {...ranges.hop_limit}
                    placeholder={rangePlaceholder(ranges.hop_limit, defaults.hop_limit)}
                  />
                  <NumberField
                    id="ra-link-mtu"
                    label={t("modal.linkMtu")}
                    value={draft.linkMtu}
                    onChange={(linkMtu) => update({ linkMtu })}
                    {...ranges.link_mtu}
                    placeholder={rangePlaceholder(ranges.link_mtu)}
                  />
                  <NumberField
                    id="ra-reachable-time"
                    label={t("modal.reachableTime")}
                    value={draft.reachableTime}
                    onChange={(reachableTime) => update({ reachableTime })}
                    {...ranges.reachable_time}
                    placeholder={rangePlaceholder(ranges.reachable_time, defaults.reachable_time)}
                  />
                  <NumberField
                    id="ra-retrans-timer"
                    label={t("modal.retransTimer")}
                    value={draft.retransTimer}
                    onChange={(retransTimer) => update({ retransTimer })}
                    {...ranges.retrans_timer}
                    placeholder={rangePlaceholder(ranges.retrans_timer, defaults.retrans_timer)}
                  />
                  <NumberField
                    id="ra-interval-max"
                    label={t("modal.intervalMax")}
                    value={draft.intervalMax}
                    onChange={(intervalMax) => update({ intervalMax })}
                    {...ranges.interval_max}
                    placeholder={rangePlaceholder(ranges.interval_max, defaults.interval_max)}
                  />
                  <NumberField
                    id="ra-interval-min"
                    label={t("modal.intervalMin")}
                    value={draft.intervalMin}
                    onChange={(intervalMin) => update({ intervalMin })}
                    {...ranges.interval_min}
                    placeholder={rangePlaceholder(ranges.interval_min)}
                  />
                  {features.captive_portal && (
                    <div className="col-span-2 space-y-1.5">
                      <Label htmlFor="ra-captive-portal">{t("modal.captivePortal")}</Label>
                      <Input
                        id="ra-captive-portal"
                        placeholder={t("modal.examplePlaceholder", { example: "https://portal.example.com/api" })}
                        value={draft.captivePortal}
                        onChange={(e) => update({ captivePortal: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {t("modal.flags")}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["managedFlag", "ra-managed-flag"],
                      ["otherConfigFlag", "ra-other-config-flag"],
                      ["noSendAdvert", "ra-no-send-advert"],
                      ["noSendInterval", "ra-no-send-interval"],
                    ] as const
                  ).map(([key, id]) => (
                    <div key={key} className="flex items-center gap-2">
                      <Checkbox id={id} checked={draft[key]} onCheckedChange={(c) => updateKey(key, !!c)} />
                      <Label htmlFor={id} className="cursor-pointer text-sm">
                        {t(`modal.${key}`)}
                      </Label>
                    </div>
                  ))}
                </div>
              </div>

              {listField("sourceAddress", "ra-source-address", t("modal.sourceAddresses"), "2001:db8::1")}
              {listField("autoIgnore", "ra-auto-ignore", t("modal.autoIgnore"), "2001:db8:ff::/64")}
            </TabsContent>

            {/* ---- Prefixes ---- */}
            <TabsContent value="prefixes" className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">{t("modal.raPrefixes")}</p>
                {!editorOpen && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPrefixEditor({ index: null, row: prefixDraft(null) })}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    {t("modal.addPrefix")}
                  </Button>
                )}
              </div>
              {draft.prefixes.length === 0 && !prefixEditor && (
                <p className="text-sm text-muted-foreground">{t("modal.noPrefixes")}</p>
              )}
              <div className="space-y-2">
                {draft.prefixes.map((p, idx) =>
                  prefixEditor?.index === idx ? (
                    <div key={idx}>{prefixEditorView}</div>
                  ) : (
                    <div key={idx} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                      <span className="font-mono font-medium flex-1 truncate">{p.prefix}</span>
                      {lifetimeBadge("validBadge", p.validLifetime)}
                      {lifetimeBadge("preferredBadge", p.preferredLifetime)}
                      {p.noAutonomousFlag && (
                        <Badge variant="secondary" className="shrink-0 text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          {t("modal.noAutonomousFlag")}
                        </Badge>
                      )}
                      {p.noOnLinkFlag && (
                        <Badge variant="secondary" className="shrink-0 text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          {t("modal.noOnLinkFlag")}
                        </Badge>
                      )}
                      {rowActions(
                        p.prefix,
                        () => {
                          setRowError(null);
                          setPrefixEditor({ index: idx, row: { ...p } });
                        },
                        () => update({ prefixes: draft.prefixes.filter((_, i) => i !== idx) })
                      )}
                    </div>
                  )
                )}
                {prefixEditor?.index === null && prefixEditorView}
              </div>
            </TabsContent>

            {/* ---- DNS ---- */}
            <TabsContent value="dns" className="space-y-5 pt-2">
              {listField("nameServer", "ra-name-server", t("modal.nameServers"), "2001:db8::53")}
              <NumberField
                id="ra-name-server-lifetime"
                label={t("modal.nameServerLifetime")}
                value={draft.nameServerLifetime}
                onChange={(nameServerLifetime) => update({ nameServerLifetime })}
                {...ranges.name_server_lifetime}
                placeholder={rangePlaceholder(ranges.name_server_lifetime)}
              />
              <Separator />
              {listField("dnssl", "ra-dnssl", t("modal.dnssl"), "example.com")}
            </TabsContent>

            {/* ---- Routes and NAT64 ---- */}
            <TabsContent value="routes" className="space-y-5 pt-2">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("modal.routes")}</p>
                  {!editorOpen && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setRouteEditor({ index: null, row: routeDraft(null) })}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {t("modal.addRoute")}
                    </Button>
                  )}
                </div>
                {draft.routes.length === 0 && !routeEditor && (
                  <p className="text-sm text-muted-foreground">{t("modal.noRoutes")}</p>
                )}
                <div className="space-y-2">
                  {draft.routes.map((r, idx) =>
                    routeEditor?.index === idx ? (
                      <div key={idx}>{routeEditorView}</div>
                    ) : (
                      <div key={idx} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <span className="font-mono font-medium flex-1 truncate">{r.route}</span>
                        {r.preference.trim() && (
                          <Badge variant="secondary" className="shrink-0 text-xs">{r.preference.trim()}</Badge>
                        )}
                        {lifetimeBadge("validBadge", r.validLifetime)}
                        {r.noRemoveRoute && (
                          <Badge variant="secondary" className="shrink-0 text-xs bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            {t("modal.noRemoveBadge")}
                          </Badge>
                        )}
                        {rowActions(
                          r.route,
                          () => {
                            setRowError(null);
                            setRouteEditor({ index: idx, row: { ...r } });
                          },
                          () => update({ routes: draft.routes.filter((_, i) => i !== idx) })
                        )}
                      </div>
                    )
                  )}
                  {routeEditor?.index === null && routeEditorView}
                </div>
              </div>

              <Separator />

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{t("modal.nat64Prefixes")}</p>
                  {!editorOpen && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setNat64Editor({ index: null, row: nat64Draft(null) })}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {t("modal.addNat64")}
                    </Button>
                  )}
                </div>
                {draft.nat64Prefixes.length === 0 && !nat64Editor && (
                  <p className="text-sm text-muted-foreground">{t("modal.noNat64")}</p>
                )}
                <div className="space-y-2">
                  {draft.nat64Prefixes.map((n, idx) =>
                    nat64Editor?.index === idx ? (
                      <div key={idx}>{nat64EditorView}</div>
                    ) : (
                      <div key={idx} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <span className="font-mono font-medium flex-1 truncate">{n.prefix}</span>
                        {lifetimeBadge("validBadge", n.validLifetime)}
                        {rowActions(
                          n.prefix,
                          () => {
                            setRowError(null);
                            setNat64Editor({ index: idx, row: { ...n } });
                          },
                          () => update({ nat64Prefixes: draft.nat64Prefixes.filter((_, i) => i !== idx) })
                        )}
                      </div>
                    )
                  )}
                  {nat64Editor?.index === null && nat64EditorView}
                </div>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {isEdit ? tc("save") : tc("add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- Module-level pieces (declared outside the component so inputs keep focus) ----

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  placeholder: string;
}

function NumberField({ id, label, value, onChange, min, max, placeholder }: NumberFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

interface RowFormProps {
  children: ReactNode;
  onSave: () => void;
  onCancel: () => void;
  error: string | null;
  saveLabel: string;
}

function RowForm({ children, onSave, onCancel, error, saveLabel }: RowFormProps) {
  const tc = useTranslations("common");
  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-3">
      {children}
      {error && (
        <p className="text-xs text-destructive flex items-center gap-1 whitespace-pre-wrap">
          <AlertCircle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <Button type="button" size="sm" onClick={onSave}>{saveLabel}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <X className="h-3.5 w-3.5 mr-1" />
          {tc("cancel")}
        </Button>
      </div>
    </div>
  );
}
