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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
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
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { listEditor } from "@/lib/multi-value-drafts";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { dnsDynamicService, DNSDynamicCapabilities, DynamicNameEntry } from "@/lib/api/dns-dynamic";
import {
  IP_VERSION_DEFAULT,
  NSUPDATE,
  dnsDynamicEntryDraft,
  dnsDynamicEntryTypedCheck,
  dnsDynamicEntrySaveOps,
  normalizeEntryDraft,
  type AddressSource,
  type DNSDynamicEntryDraft,
} from "@/lib/api/dns-dynamic-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";
import { OptionalText } from "@/components/ui/optional-text";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: DynamicNameEntry | null;
  /** The configured entry names (Add rejects a taken one). */
  existingNames: string[];
  capabilities: DNSDynamicCapabilities;
  onSuccess: () => void;
}

export function DNSDynamicEntryModal({ open, onOpenChange, entry, existingNames, capabilities, onSuccess }: Props) {
  const t = useTranslations("dnsDynamic");
  const tc = useTranslations("common");
  const rangeLabels = {
    ttlRange: t("entry.ttl"),
    expiryTimeRange: t("entry.expiryTime"),
    waitTimeRange: t("entry.waitTime"),
  };
  const isEdit = entry !== null;
  const { ranges, values } = capabilities;
  const [draft, setDraft] = useState<DNSDynamicEntryDraft>(() => dnsDynamicEntryDraft(entry));
  // A host-name typed into the add box but not added is saved too.
  const [hostnameDraft, setHostnameDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<DNSDynamicEntryDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  // The check and the save read the host-names with the add-box text joined; an error only the
  // unfinished add-box text causes waits for Save.
  const { submitted, onSave, shown: problem } = dnsDynamicEntryTypedCheck(
    entry,
    draft,
    hostnameDraft,
    existingNames,
    capabilities,
  );
  const problemText = (issue: NonNullable<typeof problem>) =>
    isSecretMaskProblem(issue.problem)
      ? tc(issue.problem, { field: tc("password") })
      : isDescriptionProblem(issue.problem)
        ? tc(issue.problem, issue.params)
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`entry.errors.${issue.problem}`, issue.params);
  const hasChanges = dnsDynamicEntrySaveOps(entry, normalizeEntryDraft(submitted)).length > 0;
  const nsupdate = draft.protocol.trim() === NSUPDATE;
  const ipVersionLabels: Record<string, string> = { ipv4: "IPv4", ipv6: "IPv6", both: t("entry.both") };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    if (onSave) {
      setError(problemText(onSave));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsDynamicService.saveEntry(entry, normalizeEntryDraft(submitted));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("entry.errors.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("entry.editTitle") : t("entry.addTitle")}</DialogTitle>
          <DialogDescription>{t("entry.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="min-w-0">
          <Tabs defaultValue="basic">
            <TabsList className="w-full">
              <TabsTrigger value="basic" className="flex-1">{t("entry.tabBasic")}</TabsTrigger>
              <TabsTrigger value="address" className="flex-1">{t("entry.tabAddress")}</TabsTrigger>
              <TabsTrigger value="options" className="flex-1">{t("entry.tabOptions")}</TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="mt-2">
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="ddns-name">{tc("name")}</Label>
                  <Input
                    id="ddns-name"
                    value={draft.name}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder={t("example", { value: "my-ddns" })}
                    disabled={isEdit}
                    className={isEdit ? "bg-muted font-mono" : "font-mono"}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-protocol">{t("protocol")}</Label>
                  <NamedListSelect
                    id="ddns-protocol"
                    value={draft.protocol}
                    names={values.protocols}
                    onValueChange={(protocol) => update({ protocol })}
                    noneLabel={t("entry.selectPlaceholder")}
                    disabled={saving}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-server"><OptionalText label={tc("server")} /></Label>
                  <Input
                    id="ddns-server"
                    value={draft.server}
                    onChange={(e) => update({ server: e.target.value })}
                    placeholder={t("example", { value: "members.dyndns.org" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-user">{tc("username")}</Label>
                  <Input
                    id="ddns-user"
                    value={draft.username}
                    onChange={(e) => update({ username: e.target.value })}
                    autoComplete="off"
                  />
                </div>
                {!nsupdate && (
                  <div className="space-y-2">
                    <Label htmlFor="ddns-pass">{tc("password")}</Label>
                    <SecretInput
                      id="ddns-pass"
                      value={draft.password}
                      onChange={(e) => update({ password: e.target.value })}
                    />
                  </div>
                )}
                <MultiValueInput
                  label={t("hostnames")}
                  values={draft.hostnames}
                  onChange={(hostnames) => update({ hostnames })}
                  draft={hostnameDraft}
                  onDraftChange={editList(setHostnameDraft)}
                  placeholder={t("example", { value: "host.example.com" })}
                  disabled={saving}
                />
                <div className="space-y-2">
                  <Label htmlFor="ddns-ip-version">{t("ipVersion")}</Label>
                  <NamedListSelect
                    id="ddns-ip-version"
                    value={draft.ipVersion}
                    names={values.ip_versions}
                    onValueChange={(ipVersion) => update({ ipVersion })}
                    labels={ipVersionLabels}
                    noneLabel={tc("defaultPlaceholder", { value: ipVersionLabels[IP_VERSION_DEFAULT] })}
                    disabled={saving}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="address" className="mt-2">
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="ddns-source">{t("entry.source")}</Label>
                  <Select
                    value={draft.addressSource}
                    onValueChange={(v) => update({ addressSource: v as AddressSource })}
                    disabled={saving}
                  >
                    <SelectTrigger id="ddns-source"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="interface">{t("entry.interface")}</SelectItem>
                      <SelectItem value="web">{t("entry.webUrl")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {draft.addressSource === "interface" ? (
                  <div className="space-y-2">
                    <Label htmlFor="ddns-interface">{t("entry.interface")}</Label>
                    <InterfaceSelect
                      id="ddns-interface"
                      value={draft.addressInterface}
                      onValueChange={(addressInterface) => update({ addressInterface })}
                      className="font-mono"
                      placeholder={tc("selectInterface")}
                      disabled={saving}
                    />
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="ddns-weburl">{t("entry.webUrl")}</Label>
                      <Input
                        id="ddns-weburl"
                        value={draft.webUrl}
                        onChange={(e) => update({ webUrl: e.target.value })}
                        placeholder={t("example", { value: "http://checkip.dyndns.org" })}
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="ddns-skip"><OptionalText label={t("entry.skipWords")} /></Label>
                      <Input
                        id="ddns-skip"
                        value={draft.webSkip}
                        onChange={(e) => update({ webSkip: e.target.value })}
                        placeholder={t("entry.skipWordsPlaceholder")}
                      />
                    </div>
                  </>
                )}
              </div>
            </TabsContent>

            <TabsContent value="options" className="mt-2">
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="ddns-desc">{tc("description")}</Label>
                  <Input
                    id="ddns-desc"
                    value={draft.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={tc("optionalDescription")}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <NumberField
                    id="ddns-ttl"
                    label={t("entry.ttl")}
                    range={ranges.ttl}
                    value={draft.ttl}
                    onChange={(value) => update({ ttl: value })}
                    placeholder={t("example", { value: "300" })}
                  />
                  <NumberField
                    id="ddns-expiry"
                    label={t("entry.expiryTime")}
                    range={ranges.expiry_time}
                    value={draft.expiryTime}
                    onChange={(value) => update({ expiryTime: value })}
                    placeholder={t("example", { value: "3000" })}
                  />
                  <NumberField
                    id="ddns-wait"
                    label={t("entry.waitTime")}
                    range={ranges.wait_time}
                    value={draft.waitTime}
                    onChange={(value) => update({ waitTime: value })}
                    placeholder={t("example", { value: "120" })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-key"><OptionalText label={t("entry.keyFile")} /></Label>
                  <Input
                    id="ddns-key"
                    value={draft.key}
                    onChange={(e) => update({ key: e.target.value })}
                    placeholder={t("example", { value: "/config/auth/ddns.key" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-zone"><OptionalText label={t("entry.zone")} /></Label>
                  <Input
                    id="ddns-zone"
                    value={draft.zone}
                    onChange={(e) => update({ zone: e.target.value })}
                    placeholder={t("example", { value: "example.com" })}
                    className="font-mono"
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </fieldset>

        <FormErrorLine message={problem ? problemText(problem) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : t("entry.adding")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("addEntry")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
