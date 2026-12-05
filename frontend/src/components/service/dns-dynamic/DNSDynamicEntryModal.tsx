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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { AlertCircle, Loader2 } from "lucide-react";
import { dnsDynamicService, DNSDynamicCapabilities, DynamicNameEntry } from "@/lib/api/dns-dynamic";
import {
  IP_VERSION_DEFAULT,
  NSUPDATE,
  dnsDynamicEntryDraft,
  dnsDynamicEntryProblem,
  dnsDynamicEntrySaveOps,
  normalizeEntryDraft,
  type AddressSource,
  type DNSDynamicEntryDraft,
} from "@/lib/api/dns-dynamic-save-ops";
import { thrownMessage } from "@/lib/api-error";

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
  const isEdit = entry !== null;
  const { ranges, values } = capabilities;
  const [draft, setDraft] = useState<DNSDynamicEntryDraft>(() => dnsDynamicEntryDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<DNSDynamicEntryDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = dnsDynamicEntryProblem(entry, draft, existingNames, capabilities);
  const hasChanges = dnsDynamicEntrySaveOps(entry, normalizeEntryDraft(draft)).length > 0;
  const nsupdate = draft.protocol.trim() === NSUPDATE;
  const ipVersionLabels: Record<string, string> = { ipv4: "IPv4", ipv6: "IPv6", both: t("entry.both") };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await dnsDynamicService.saveEntry(entry, normalizeEntryDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("entry.errors.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("entry.editTitle") : t("entry.addTitle")}</DialogTitle>
          <DialogDescription>{t("entry.description")}</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="basic">
          <TabsList className="w-full">
            <TabsTrigger value="basic" className="flex-1">{t("entry.tabBasic")}</TabsTrigger>
            <TabsTrigger value="address" className="flex-1">{t("entry.tabAddress")}</TabsTrigger>
            <TabsTrigger value="options" className="flex-1">{t("entry.tabOptions")}</TabsTrigger>
          </TabsList>

          <TabsContent value="basic">
            <ScrollArea className="h-64 pr-4">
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
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-server">{t("entry.serverOptional")}</Label>
                  <Input
                    id="ddns-server"
                    value={draft.server}
                    onChange={(e) => update({ server: e.target.value })}
                    placeholder={t("example", { value: "members.dyndns.org" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-user">{t("entry.username")}</Label>
                  <Input
                    id="ddns-user"
                    value={draft.username}
                    onChange={(e) => update({ username: e.target.value })}
                    autoComplete="off"
                  />
                </div>
                {!nsupdate && (
                  <div className="space-y-2">
                    <Label htmlFor="ddns-pass">{t("entry.password")}</Label>
                    <Input
                      id="ddns-pass"
                      type="password"
                      autoComplete="new-password"
                      value={draft.password}
                      onChange={(e) => update({ password: e.target.value })}
                    />
                  </div>
                )}
                <MultiValueInput
                  label={t("hostnames")}
                  values={draft.hostnames}
                  onChange={(hostnames) => update({ hostnames })}
                  placeholder={t("example", { value: "host.example.com" })}
                />
                <div className="space-y-2">
                  <Label htmlFor="ddns-ip-version">{t("ipVersion")}</Label>
                  <NamedListSelect
                    id="ddns-ip-version"
                    value={draft.ipVersion}
                    names={values.ip_versions}
                    onValueChange={(ipVersion) => update({ ipVersion })}
                    labels={ipVersionLabels}
                    noneLabel={t("defaultValue", { value: ipVersionLabels[IP_VERSION_DEFAULT] })}
                  />
                </div>
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="address">
            <ScrollArea className="h-64 pr-4">
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="ddns-source">{t("entry.source")}</Label>
                  <Select
                    value={draft.addressSource}
                    onValueChange={(v) => update({ addressSource: v as AddressSource })}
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
                      <Label htmlFor="ddns-skip">{t("entry.skipWords")}</Label>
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
            </ScrollArea>
          </TabsContent>

          <TabsContent value="options">
            <ScrollArea className="h-64 pr-4">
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
                  <div className="space-y-2">
                    <Label htmlFor="ddns-ttl">{t("entry.ttl")}</Label>
                    <Input
                      id="ddns-ttl"
                      type="number"
                      inputMode="numeric"
                      value={draft.ttl}
                      onChange={(e) => update({ ttl: e.target.value })}
                      min={ranges.ttl.min}
                      max={ranges.ttl.max}
                      placeholder={t("example", { value: "300" })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ddns-expiry">{t("entry.expiryTime")}</Label>
                    <Input
                      id="ddns-expiry"
                      type="number"
                      inputMode="numeric"
                      value={draft.expiryTime}
                      onChange={(e) => update({ expiryTime: e.target.value })}
                      min={ranges.expiry_time.min}
                      max={ranges.expiry_time.max}
                      placeholder={t("example", { value: "3000" })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ddns-wait">{t("entry.waitTime")}</Label>
                    <Input
                      id="ddns-wait"
                      type="number"
                      inputMode="numeric"
                      value={draft.waitTime}
                      onChange={(e) => update({ waitTime: e.target.value })}
                      min={ranges.wait_time.min}
                      max={ranges.wait_time.max}
                      placeholder={t("example", { value: "120" })}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-key">{t("entry.keyFile")}</Label>
                  <Input
                    id="ddns-key"
                    value={draft.key}
                    onChange={(e) => update({ key: e.target.value })}
                    placeholder={t("example", { value: "/config/auth/ddns.key" })}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ddns-zone">{t("entry.zone")}</Label>
                  <Input
                    id="ddns-zone"
                    value={draft.zone}
                    onChange={(e) => update({ zone: e.target.value })}
                    placeholder={t("example", { value: "example.com" })}
                    className="font-mono"
                  />
                </div>
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive whitespace-pre-wrap">
              {problem ? t(`entry.errors.${problem.key}`, problem.values) : error}
            </p>
          </div>
        )}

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
