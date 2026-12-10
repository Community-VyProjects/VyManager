"use client";

import { useEffect, useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertCircle, Settings2 } from "lucide-react";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { withPendingValue } from "@/lib/multi-value-pending";
import { DhcpCatalogFields } from "./DhcpCatalogFields";
import { catalogDraftFrom, catalogOps, type CatalogDraft } from "./dhcp-catalog";
import { failedSaveMessage } from "./dhcp-save";
import {
  dhcpServerService,
  type DHCPCapabilitiesResponse,
  type DHCPGlobalConfig,
} from "@/lib/api/dhcp-server";
import type { ApiError } from "@/lib/types/api";

const NO_LEAVES: never[] = [];

interface DHCPServerSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  globalConfig: DHCPGlobalConfig;
  capabilities: DHCPCapabilitiesResponse | null;
}

export function DHCPServerSettingsModal({
  open,
  onOpenChange,
  onSuccess,
  globalConfig,
  capabilities,
}: DHCPServerSettingsModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listenAddresses, setListenAddresses] = useState<string[]>([]);
  const [listenInterfaces, setListenInterfaces] = useState<string[]>([]);
  // Text still in the listen-address add box; saved with the list so a typed value is not lost.
  const [pendingAddress, setPendingAddress] = useState("");
  const [hostfileUpdate, setHostfileUpdate] = useState(false);
  const [hostDeclName, setHostDeclName] = useState(false);
  const [catalogDraft, setCatalogDraft] = useState<CatalogDraft>({});
  const [catalogOriginal, setCatalogOriginal] = useState<CatalogDraft>({});
  const globalLeaves = capabilities?.catalog?.global ?? NO_LEAVES;

  const canListenInterface = capabilities?.fields.listen_interface?.supported ?? false;
  const canHostDeclName = capabilities?.fields.host_decl_name?.supported ?? false;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setListenAddresses([...(globalConfig.listen_addresses ?? [])]);
    setListenInterfaces([...(globalConfig.listen_interfaces ?? [])]);
    setPendingAddress("");
    setHostfileUpdate(globalConfig.hostfile_update);
    setHostDeclName(globalConfig.host_decl_name);
    const loaded = catalogDraftFrom(globalLeaves, globalConfig.catalog);
    setCatalogDraft(loaded);
    setCatalogOriginal(loaded);
  }, [open, globalConfig, globalLeaves]);

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);
    try {
      const catalog = catalogOps(
        "set_global_catalog",
        "delete_global_catalog",
        globalLeaves,
        catalogOriginal,
        catalogDraft,
      );
      const result = await dhcpServerService.saveGlobalSettings(globalConfig, {
        ...globalConfig,
        listen_addresses: withPendingValue(listenAddresses, pendingAddress),
        listen_interfaces: canListenInterface ? listenInterfaces : (globalConfig.listen_interfaces ?? []),
        hostfile_update: hostfileUpdate,
        host_decl_name: canHostDeclName ? hostDeclName : globalConfig.host_decl_name,
      }, catalog);
      const saveError = failedSaveMessage(result, t("settings.saveFailed"));
      if (saveError) {
        setError(saveError);
        return;
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("settings.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5" />
            {t("settings.title")}
          </DialogTitle>
          <DialogDescription>
            {t("settings.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <MultiValueInput
            id="dhcp-listen-addresses"
            label={t("settings.listenAddresses")}
            values={listenAddresses}
            placeholder="192.168.1.1"
            onChange={setListenAddresses}
            draft={pendingAddress}
            onDraftChange={setPendingAddress}
          />

          {canListenInterface && (
            <div className="space-y-2">
              <Label htmlFor="dhcp-listen-interfaces">{t("settings.listenInterfaces")}</Label>
              <InterfaceMultiSelect
                id="dhcp-listen-interfaces"
                values={listenInterfaces}
                onChange={setListenInterfaces}
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <Checkbox
              id="hostfile-update"
              checked={hostfileUpdate}
              onCheckedChange={(v) => setHostfileUpdate(Boolean(v))}
            />
            <Label htmlFor="hostfile-update" className="cursor-pointer">
              {t("settings.hostfileUpdate")}
            </Label>
          </div>

          {canHostDeclName && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="host-decl-name"
                checked={hostDeclName}
                onCheckedChange={(v) => setHostDeclName(Boolean(v))}
              />
              <Label htmlFor="host-decl-name" className="cursor-pointer">
                {t("settings.hostDeclName")}
              </Label>
            </div>
          )}

          <DhcpCatalogFields
            leaves={globalLeaves}
            values={catalogDraft}
            onChange={(token, value) =>
              setCatalogDraft((current) => ({ ...current, [token]: value }))
            }
            idPrefix="dhcp-global"
          />

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
              <AlertCircle className="h-4 w-4 text-destructive" />
              <p className="text-sm text-destructive whitespace-pre-wrap">{error}</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
