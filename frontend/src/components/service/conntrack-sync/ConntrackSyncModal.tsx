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
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Loader2,
  Plus,
  Trash2,
  AlertCircle,
  Network,
  Layers,
  Settings2,
} from "lucide-react";
import type { ConntrackSyncConfig, ConntrackSyncFeatures } from "@/lib/api/conntrack-sync";
import {
  conntrackSyncDraft,
  conntrackSyncProblem,
  type ConntrackSyncDraft,
  type ConntrackSyncInterfaceDraft,
} from "@/lib/api/conntrack-sync-save-ops";
import type { ApiError } from "@/lib/types/api";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { withPendingValue } from "@/lib/multi-value-pending";

interface ConntrackSyncModalProps {
  config: ConntrackSyncConfig;
  features: ConntrackSyncFeatures;
  onClose: () => void;
  onSubmit: (draft: ConntrackSyncDraft) => Promise<void>;
}

/** Mounted only while open, so the draft starts from the loaded config. */
export function ConntrackSyncModal({ config, features, onClose, onSubmit }: ConntrackSyncModalProps) {
  const t = useTranslations("conntrackSync");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<ConntrackSyncDraft>(() => conntrackSyncDraft(config));
  // Text still in the address add boxes; saved with the lists so a typed value is not lost.
  const [pendingListen, setPendingListen] = useState("");
  const [pendingIgnore, setPendingIgnore] = useState("");

  function update<K extends keyof ConntrackSyncDraft>(field: K, value: ConntrackSyncDraft[K]) {
    setDraft((prev) => ({ ...prev, [field]: value }));
  }

  function addIfaceRow() {
    setDraft((prev) => ({ ...prev, interfaces: [...prev.interfaces, { name: "", peer: "", port: "" }] }));
  }

  function removeIfaceRow(index: number) {
    setDraft((prev) => ({ ...prev, interfaces: prev.interfaces.filter((_, i) => i !== index) }));
  }

  function updateIfaceRow(index: number, field: keyof ConntrackSyncInterfaceDraft, value: string) {
    setDraft((prev) => ({
      ...prev,
      interfaces: prev.interfaces.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
  }

  function toggle(field: "accept_protocols" | "expect_sync", value: string) {
    setDraft((prev) => {
      const list = prev[field];
      return { ...prev, [field]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });
  }

  function handleOpenChange(open: boolean) {
    if (!open && !saving) onClose();
  }

  async function handleSubmit() {
    const submitted: ConntrackSyncDraft = {
      ...draft,
      listen_addresses: withPendingValue(draft.listen_addresses, pendingListen),
      ignore_addresses: withPendingValue(draft.ignore_addresses, pendingIgnore),
    };
    const problem = conntrackSyncProblem(submitted, features);
    if (problem) {
      setError(t(`validation.${problem.key}`, problem.values));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit(submitted);
    } catch (err) {
      setError((err as ApiError).message || t("modal.unexpectedError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{t("modal.title")}</DialogTitle>
          <DialogDescription>
            {t("modal.description")}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="interfaces" className="flex-1 flex flex-col min-h-0">
          <TabsList className="grid w-full grid-cols-3 shrink-0">
            <TabsTrigger value="interfaces" className="flex items-center gap-1.5">
              <Network className="h-3.5 w-3.5" />
              {t("modal.tabInterfaces")}
            </TabsTrigger>
            <TabsTrigger value="protocols" className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              {t("modal.tabProtocols")}
            </TabsTrigger>
            <TabsTrigger value="advanced" className="flex items-center gap-1.5">
              <Settings2 className="h-3.5 w-3.5" />
              {t("modal.tabAdvanced")}
            </TabsTrigger>
          </TabsList>

          {/* ── Tab 1: Interfaces ── */}
          <TabsContent value="interfaces" className="flex-1 overflow-hidden flex flex-col min-h-0">
            <ScrollArea className="flex-1 pr-4 min-h-0">
              <div className="space-y-3 py-2">
                {draft.interfaces.length === 0 && (
                  <div className="border border-dashed rounded-md p-6 text-center text-sm text-muted-foreground">
                    {t("modal.noInterfaces")}
                  </div>
                )}

                {draft.interfaces.map((row, index) => (
                  <div key={index} className="grid grid-cols-[1fr_1fr_100px_32px] gap-2 items-end">
                    <div className="space-y-1">
                      <Label htmlFor={`conntrack-iface-${index}`} className="text-xs">{t("modal.interface")}</Label>
                      <InterfaceSelect
                        id={`conntrack-iface-${index}`}
                        value={row.name}
                        onValueChange={(val) => updateIfaceRow(index, "name", val)}
                        filter={(iface) =>
                          iface.name === row.name ||
                          !draft.interfaces.some((r, i) => i !== index && r.name === iface.name)
                        }
                        placeholder={tc("selectInterface")}
                        emptyText={t("modal.noInterfacesFound")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`conntrack-peer-${index}`} className="text-xs">{t("modal.peerIp")}</Label>
                      <Input
                        id={`conntrack-peer-${index}`}
                        placeholder={t("modal.peerIpPlaceholder")}
                        value={row.peer}
                        onChange={(e) => updateIfaceRow(index, "peer", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`conntrack-port-${index}`} className="text-xs">{t("modal.port")}</Label>
                      <Input
                        id={`conntrack-port-${index}`}
                        type="number"
                        min={features.interface_port.min}
                        max={features.interface_port.max}
                        value={row.port}
                        onChange={(e) => updateIfaceRow(index, "port", e.target.value)}
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      className="text-destructive hover:text-destructive mb-0"
                      aria-label={tc("removeValue", { value: row.name || t("modal.interface") })}
                      onClick={() => removeIfaceRow(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}

                <Button type="button" variant="outline" size="sm" className="mt-1" onClick={addIfaceRow}>
                  <Plus className="h-4 w-4 mr-1.5" />
                  {tc("addInterface")}
                </Button>
              </div>
            </ScrollArea>
          </TabsContent>

          {/* ── Tab 2: Protocols & Failover ── */}
          <TabsContent value="protocols" className="flex-1 overflow-hidden flex flex-col min-h-0">
            <ScrollArea className="flex-1 pr-4 min-h-0">
              <div className="space-y-6 py-2">
                <div className="space-y-3">
                  <Label className="text-sm font-medium">{t("modal.acceptProtocols")}</Label>
                  <div className="grid grid-cols-3 gap-3">
                    {features.accept_protocol.options.map((proto) => (
                      <div key={proto} className="flex items-center space-x-2">
                        <Checkbox
                          id={`accept-${proto}`}
                          checked={draft.accept_protocols.includes(proto)}
                          onCheckedChange={() => toggle("accept_protocols", proto)}
                        />
                        <Label htmlFor={`accept-${proto}`} className="font-mono text-sm cursor-pointer">
                          {proto}
                        </Label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <Label className="text-sm font-medium">{t("modal.expectSync")}</Label>
                  <div className="grid grid-cols-3 gap-3">
                    {features.expect_sync.options.map((proto) => (
                      <div key={proto} className="flex items-center space-x-2">
                        <Checkbox
                          id={`expect-${proto}`}
                          checked={draft.expect_sync.includes(proto)}
                          onCheckedChange={() => toggle("expect_sync", proto)}
                        />
                        <Label htmlFor={`expect-${proto}`} className="font-mono text-sm cursor-pointer">
                          {proto}
                        </Label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vrrp-sync-group" className="text-sm font-medium">
                    {t("modal.vrrpSyncGroup")}
                  </Label>
                  <NamedListSelect
                    id="vrrp-sync-group"
                    value={draft.sync_group}
                    names={config.vrrp_sync_groups}
                    onValueChange={(value) => update("sync_group", value)}
                  />
                </div>
              </div>
            </ScrollArea>
          </TabsContent>

          {/* ── Tab 3: Advanced ── */}
          <TabsContent value="advanced" className="flex-1 overflow-hidden flex flex-col min-h-0">
            <ScrollArea className="flex-1 pr-4 min-h-0">
              <div className="space-y-6 py-2">
                <div className="space-y-3">
                  <Label className="text-sm font-medium">{t("modal.queueSizes")}</Label>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="event-queue" className="text-xs">
                        {t("modal.eventQueue")}
                      </Label>
                      <Input
                        id="event-queue"
                        type="number"
                        min={features.event_listen_queue_size.min}
                        max={features.event_listen_queue_size.max}
                        placeholder={t("modal.defaultValue", { value: features.event_listen_queue_size.default })}
                        value={draft.event_listen_queue_size}
                        onChange={(e) => update("event_listen_queue_size", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sync-queue" className="text-xs">
                        {t("modal.syncQueue")}
                      </Label>
                      <Input
                        id="sync-queue"
                        type="number"
                        min={features.sync_queue_size.min}
                        max={features.sync_queue_size.max}
                        placeholder={t("modal.defaultValue", { value: features.sync_queue_size.default })}
                        value={draft.sync_queue_size}
                        onChange={(e) => update("sync_queue_size", e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {features.purge_timeout.supported && (
                  <div className="space-y-1.5">
                    <Label htmlFor="purge-timeout" className="text-sm font-medium">
                      {t("modal.purgeTimeout")}
                    </Label>
                    <Input
                      id="purge-timeout"
                      type="number"
                      min={features.purge_timeout.min}
                      max={features.purge_timeout.max}
                      placeholder={t("modal.defaultValue", { value: features.purge_timeout.default })}
                      value={draft.purge_timeout}
                      onChange={(e) => update("purge_timeout", e.target.value)}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="mcast-group" className="text-sm font-medium">
                    {t("modal.multicastGroup")}
                  </Label>
                  <Input
                    id="mcast-group"
                    placeholder={t("modal.defaultValue", { value: features.mcast_group.default })}
                    value={draft.mcast_group}
                    onChange={(e) => update("mcast_group", e.target.value)}
                  />
                </div>

                <MultiValueInput
                  id="conntrack-listen-addresses"
                  label={t("modal.listenAddresses")}
                  values={draft.listen_addresses}
                  placeholder={t("modal.listenAddressPlaceholder")}
                  onChange={(values) => update("listen_addresses", values)}
                  draft={pendingListen}
                  onDraftChange={setPendingListen}
                />

                <MultiValueInput
                  id="conntrack-ignore-addresses"
                  label={t("modal.ignoreAddresses")}
                  values={draft.ignore_addresses}
                  placeholder={t("modal.ignoreAddressPlaceholder")}
                  onChange={(values) => update("ignore_addresses", values)}
                  draft={pendingIgnore}
                  onDraftChange={setPendingIgnore}
                />

                <div className="space-y-3">
                  <Label className="text-sm font-medium">{t("modal.options")}</Label>
                  <div className="space-y-3">
                    <div className="flex items-center space-x-2.5">
                      <Checkbox
                        id="disable-external-cache"
                        checked={draft.disable_external_cache}
                        onCheckedChange={(v) => update("disable_external_cache", !!v)}
                      />
                      <Label htmlFor="disable-external-cache" className="cursor-pointer font-normal">
                        {t("modal.disableExternalCache")}
                      </Label>
                    </div>
                    <div className="flex items-center space-x-2.5">
                      <Checkbox
                        id="disable-syslog"
                        checked={draft.disable_syslog}
                        onCheckedChange={(v) => update("disable_syslog", !!v)}
                      />
                      <Label htmlFor="disable-syslog" className="cursor-pointer font-normal">
                        {t("modal.disableSyslog")}
                      </Label>
                    </div>
                    <div className="flex items-center space-x-2.5">
                      <Checkbox
                        id="startup-resync"
                        checked={draft.startup_resync}
                        onCheckedChange={(v) => update("startup_resync", !!v)}
                      />
                      <Label htmlFor="startup-resync" className="cursor-pointer font-normal">
                        {t("modal.startupResync")}
                      </Label>
                    </div>
                  </div>
                </div>
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3 shrink-0 mt-2">
            <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-destructive whitespace-pre-wrap font-mono">{error}</p>
          </div>
        )}

        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
