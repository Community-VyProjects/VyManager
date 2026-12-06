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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  dnsForwardingService,
  type AuthoritativeDomain,
  type DNSForwardingCapabilities,
  type DNSForwardingRange,
} from "@/lib/api/dns-forwarding";
import {
  authDomainDraftFromConfig,
  authDomainProblem,
  emptyNaptrRule,
  emptyRecord,
  emptySrvEntry,
  RECORD_TYPES,
  type AuthDomainDraft,
  type AuthRecordsDraft,
  type MultiRecordType,
  type RecordType,
  type SingleRecordType,
} from "@/lib/api/dns-forwarding-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField, useProblemText } from "./DNSForwardingFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored zone being edited; null adds one. */
  authDomain: AuthoritativeDomain | null;
  /** Every configured authoritative domain (Add may not reuse one). */
  existingDomains: string[];
  capabilities: DNSForwardingCapabilities;
  onSuccess: () => void;
}

const MULTI_LABELS: Record<MultiRecordType, "addresses" | "values" | "targets"> = {
  a: "addresses",
  aaaa: "addresses",
  txt: "values",
  ns: "targets",
};

const SINGLE_LABELS: Record<SingleRecordType, "target" | "value"> = {
  cname: "target",
  ptr: "target",
  spf: "value",
};

/** Record types gated by a capability flag. */
const RECORD_FEATURES: Partial<Record<RecordType, "auth_naptr" | "auth_spf" | "auth_srv">> = {
  naptr: "auth_naptr",
  spf: "auth_spf",
  srv: "auth_srv",
};

type RowOf<T extends RecordType> = AuthRecordsDraft[T][number];

/** A text input with a tied label. */
function TextField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 font-mono" />
    </div>
  );
}

/** Hostname, TTL, disable and remove: the leaves every record type has. */
function RecordShell({
  id,
  hostname,
  ttl,
  disabled,
  ttlRange,
  onChange,
  onRemove,
  children,
}: {
  id: string;
  hostname: string;
  ttl: string;
  disabled: boolean;
  ttlRange: DNSForwardingRange | undefined;
  onChange: (patch: { hostname?: string; ttl?: string; disabled?: boolean }) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  return (
    <div className="rounded-md border p-3 space-y-3">
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <TextField
            id={`${id}-hostname`}
            label={t("labels.hostname")}
            value={hostname}
            onChange={(value) => onChange({ hostname: value })}
          />
        </div>
        <NumberField
          id={`${id}-ttl`}
          className="w-36 space-y-1"
          label={t("labels.ttl")}
          value={ttl}
          onChange={(value) => onChange({ ttl: value })}
          range={ttlRange}
        />
        <div className="flex items-center gap-2 pb-2">
          <Checkbox
            id={`${id}-disabled`}
            checked={disabled}
            onCheckedChange={(c) => onChange({ disabled: c === true })}
          />
          <Label htmlFor={`${id}-disabled`} className="cursor-pointer text-xs">{tc("disabled")}</Label>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-destructive hover:text-destructive"
          aria-label={t("content.deleteRow", { name: hostname || t("labels.hostname") })}
          onClick={onRemove}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {children}
    </div>
  );
}

/** An icon-only remove button for a row inside a record. */
function RemoveRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-8 w-8 text-destructive hover:text-destructive"
      aria-label={label}
      onClick={onClick}
    >
      <Trash2 className="h-4 w-4" />
    </Button>
  );
}

export function DNSForwardingAuthDomainModal({
  open,
  onOpenChange,
  authDomain,
  existingDomains,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = authDomain !== null;
  const [draft, setDraft] = useState<AuthDomainDraft>(() => authDomainDraftFromConfig(authDomain));
  const [tab, setTab] = useState<string>("a");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ranges, features } = capabilities;

  const types = RECORD_TYPES.filter((type) => {
    const feature = RECORD_FEATURES[type];
    return !feature || features[feature].supported;
  });

  const setRows = <T extends RecordType>(type: T, rows: RowOf<T>[]) => {
    setDraft((prev) => ({ ...prev, records: { ...prev.records, [type]: rows } }));
    setError(null);
  };

  const rowsOf = <T extends RecordType>(type: T): RowOf<T>[] => draft.records[type] as RowOf<T>[];

  const patchRow = <T extends RecordType>(type: T, index: number, patch: Partial<RowOf<T>>) =>
    setRows(type, rowsOf(type).map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const removeRow = (type: RecordType, index: number) =>
    setRows(type, rowsOf(type).filter((_, i) => i !== index));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = authDomainProblem(authDomain, draft, existingDomains, ranges);
    if (problem) {
      if (problem.tab) setTab(problem.tab);
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsForwardingService.saveAuthDomain(authDomain, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("authDomain.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const shell = <T extends RecordType>(type: T, index: number, children: ReactNode) => {
    const row = rowsOf(type)[index];
    return (
      <RecordShell
        key={index}
        id={`dnsf-${type}-${index}`}
        hostname={row.hostname}
        ttl={row.ttl}
        disabled={row.disabled}
        ttlRange={ranges.record_ttl}
        onChange={(patch) => patchRow(type, index, patch as Partial<RowOf<T>>)}
        onRemove={() => removeRow(type, index)}
      >
        {children}
      </RecordShell>
    );
  };

  const multiBody = (type: MultiRecordType, index: number) => {
    const row = rowsOf(type)[index];
    const label = t(`labels.${MULTI_LABELS[type]}`);
    return (
      <MultiValueInput
        id={`dnsf-${type}-${index}-values`}
        label={label}
        values={row.values}
        onChange={(values) => patchRow(type, index, { values })}
        draft={row.pending}
        onDraftChange={(pending) => patchRow(type, index, { pending })}
        addLabel={tc("addValue", { label })}
        removeLabel={(value) => tc("removeValue", { value })}
      />
    );
  };

  const singleBody = (type: SingleRecordType, index: number) => (
    <TextField
      id={`dnsf-${type}-${index}-value`}
      label={t(`labels.${SINGLE_LABELS[type]}`)}
      value={rowsOf(type)[index].value}
      onChange={(value) => patchRow(type, index, { value })}
    />
  );

  const mxBody = (index: number) => {
    const row = rowsOf("mx")[index];
    const setServers = (servers: typeof row.servers) => patchRow("mx", index, { servers });
    return (
      <div className="space-y-2">
        <p className="text-xs font-medium">{t("labels.servers")}</p>
        {row.servers.map((s, j) => (
          <div key={j} className="flex items-end gap-2">
            <div className="flex-1">
              <TextField
                id={`dnsf-mx-${index}-${j}-server`}
                label={t("labels.server")}
                value={s.server}
                onChange={(server) => setServers(row.servers.map((x, k) => (k === j ? { ...x, server } : x)))}
              />
            </div>
            <NumberField
              id={`dnsf-mx-${index}-${j}-priority`}
              className="w-36 space-y-1"
              label={t("labels.priority")}
              value={s.priority}
              onChange={(priority) => setServers(row.servers.map((x, k) => (k === j ? { ...x, priority } : x)))}
              range={ranges.mx_priority}
            />
            <RemoveRowButton
              label={tc("removeValue", { value: s.server || t("labels.server") })}
              onClick={() => setServers(row.servers.filter((_, k) => k !== j))}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setServers([...row.servers, { server: "", priority: "" }])}
        >
          <Plus className="h-4 w-4 mr-2" />
          {t("authDomain.addServer")}
        </Button>
      </div>
    );
  };

  const naptrBody = (index: number) => {
    const row = rowsOf("naptr")[index];
    const setRules = (rules: typeof row.rules) => patchRow("naptr", index, { rules });
    const patchRule = (j: number, patch: Partial<(typeof row.rules)[number]>) =>
      setRules(row.rules.map((x, k) => (k === j ? { ...x, ...patch } : x)));
    const flags = ["lookupA", "lookupSrv", "protocolSpecific", "resolveUri"] as const;
    return (
      <div className="space-y-2">
        <p className="text-xs font-medium">{t("labels.rules")}</p>
        {row.rules.map((rule, j) => {
          const id = `dnsf-naptr-${index}-${j}`;
          return (
            <div key={j} className="rounded border p-2 space-y-2">
              <div className="flex items-end gap-2">
                <NumberField id={`${id}-rule`} className="w-28 space-y-1" label={t("labels.rule")}
                  value={rule.rule} onChange={(v) => patchRule(j, { rule: v })} range={ranges.naptr_rule} />
                <NumberField id={`${id}-order`} className="w-28 space-y-1" label={t("labels.order")}
                  value={rule.order} onChange={(v) => patchRule(j, { order: v })} range={ranges.naptr_order} />
                <NumberField id={`${id}-preference`} className="w-28 space-y-1" label={t("labels.preference")}
                  value={rule.preference} onChange={(v) => patchRule(j, { preference: v })}
                  range={ranges.naptr_preference} />
                <div className="flex-1" />
                <RemoveRowButton
                  label={tc("removeValue", { value: rule.rule || t("labels.rule") })}
                  onClick={() => setRules(row.rules.filter((_, k) => k !== j))}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <TextField id={`${id}-service`} label={t("labels.service")} value={rule.service}
                  onChange={(v) => patchRule(j, { service: v })} />
                <TextField id={`${id}-replacement`} label={t("labels.replacement")} value={rule.replacement}
                  onChange={(v) => patchRule(j, { replacement: v })} />
                <TextField id={`${id}-regexp`} label={t("labels.regexp")} value={rule.regexp}
                  onChange={(v) => patchRule(j, { regexp: v })} />
              </div>
              <div className="flex flex-wrap gap-4">
                {flags.map((key) => (
                  <div key={key} className="flex items-center gap-2">
                    <Checkbox
                      id={`${id}-${key}`}
                      checked={rule[key]}
                      onCheckedChange={(c) => patchRule(j, { [key]: c === true })}
                    />
                    <Label htmlFor={`${id}-${key}`} className="cursor-pointer text-xs">{t(`labels.${key}`)}</Label>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" onClick={() => setRules([...row.rules, emptyNaptrRule()])}>
          <Plus className="h-4 w-4 mr-2" />
          {t("authDomain.addRule")}
        </Button>
      </div>
    );
  };

  const srvBody = (index: number) => {
    const row = rowsOf("srv")[index];
    const setEntries = (entries: typeof row.entries) => patchRow("srv", index, { entries });
    const patchEntry = (j: number, patch: Partial<(typeof row.entries)[number]>) =>
      setEntries(row.entries.map((x, k) => (k === j ? { ...x, ...patch } : x)));
    return (
      <div className="space-y-2">
        <p className="text-xs font-medium">{t("labels.entries")}</p>
        {row.entries.map((e, j) => {
          const id = `dnsf-srv-${index}-${j}`;
          return (
            <div key={j} className="flex items-end gap-2">
              <NumberField id={`${id}-entry`} className="w-24 space-y-1" label={t("labels.entry")}
                value={e.entry} onChange={(v) => patchEntry(j, { entry: v })} range={ranges.srv_entry} />
              <div className="flex-1">
                <TextField id={`${id}-hostname`} label={t("labels.hostname")} value={e.hostname}
                  onChange={(v) => patchEntry(j, { hostname: v })} />
              </div>
              <NumberField id={`${id}-port`} className="w-24 space-y-1" label={t("labels.port")}
                value={e.port} onChange={(v) => patchEntry(j, { port: v })} range={ranges.srv_port} />
              <NumberField id={`${id}-priority`} className="w-24 space-y-1" label={t("labels.priority")}
                value={e.priority} onChange={(v) => patchEntry(j, { priority: v })} range={ranges.srv_priority} />
              <NumberField id={`${id}-weight`} className="w-24 space-y-1" label={t("labels.weight")}
                value={e.weight} onChange={(v) => patchEntry(j, { weight: v })} range={ranges.srv_weight} />
              <RemoveRowButton
                label={tc("removeValue", { value: e.entry || t("labels.entry") })}
                onClick={() => setEntries(row.entries.filter((_, k) => k !== j))}
              />
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" onClick={() => setEntries([...row.entries, emptySrvEntry()])}>
          <Plus className="h-4 w-4 mr-2" />
          {t("authDomain.addEntry")}
        </Button>
      </div>
    );
  };

  const body = (type: RecordType, index: number): ReactNode => {
    switch (type) {
      case "a":
      case "aaaa":
      case "txt":
      case "ns":
        return multiBody(type, index);
      case "cname":
      case "ptr":
      case "spf":
        return singleBody(type, index);
      case "mx":
        return mxBody(index);
      case "naptr":
        return naptrBody(index);
      case "srv":
        return srvBody(index);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("authDomain.editTitle") : t("authDomain.addTitle")}</DialogTitle>
          <DialogDescription>{t("authDomain.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-end gap-4">
            <div className="flex-1 space-y-2">
              <Label htmlFor="dnsf-auth-domain">{t("labels.zone")}</Label>
              <Input
                id="dnsf-auth-domain"
                value={draft.domain}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, domain: e.target.value }));
                  setError(null);
                }}
                disabled={isEdit}
                className="font-mono"
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <Checkbox
                id="dnsf-auth-disabled"
                checked={draft.disabled}
                onCheckedChange={(c) => {
                  setDraft((prev) => ({ ...prev, disabled: c === true }));
                  setError(null);
                }}
              />
              <Label htmlFor="dnsf-auth-disabled" className="cursor-pointer">{t("authDomain.disableZone")}</Label>
            </div>
          </div>

          <FormErrorLine message={error} />

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-full flex-wrap h-auto">
              {types.map((type) => (
                <TabsTrigger key={type} value={type} className="flex-1">
                  {type.toUpperCase()}
                  {rowsOf(type).length > 0 && ` (${rowsOf(type).length})`}
                </TabsTrigger>
              ))}
            </TabsList>
            {types.map((type) => (
              <TabsContent key={type} value={type} className="space-y-3 pt-2">
                {rowsOf(type).length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    {t("authDomain.noRecords", { type: type.toUpperCase() })}
                  </p>
                )}
                {rowsOf(type).map((_, index) => shell(type, index, body(type, index)))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRows(type, [...rowsOf(type), emptyRecord(type)])}
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {t("authDomain.addRecord", { type: type.toUpperCase() })}
                </Button>
              </TabsContent>
            ))}
          </Tabs>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("content.addZone")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
