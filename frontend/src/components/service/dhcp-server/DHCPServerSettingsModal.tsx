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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Settings2 } from "lucide-react";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { withDraftValue } from "@/lib/multi-value-drafts";
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { DhcpCatalogFields } from "./DhcpCatalogFields";
import { catalogDraftFrom, catalogOps, catalogProblem, type CatalogDraft } from "./dhcp-catalog";
import { useCatalogProblemText } from "./useCatalogProblemText";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  dhcpServerService,
  type DHCPCapabilitiesResponse,
  type DHCPGlobalConfig,
} from "@/lib/api/dhcp-server";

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
  const problemText = useCatalogProblemText();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const globalLeaves = capabilities?.catalog?.global ?? NO_LEAVES;
  // The page remounts this dialog on every open, so the form starts from the stored settings.
  const [listenAddresses, setListenAddresses] = useState<string[]>(() => [...(globalConfig.listen_addresses ?? [])]);
  const [listenInterfaces, setListenInterfaces] = useState<string[]>(() => [...(globalConfig.listen_interfaces ?? [])]);
  // Text still in the listen-address add box; saved with the list so a typed value is not lost.
  const [addressDraft, setAddressDraft] = useState("");
  const [hostfileUpdate, setHostfileUpdate] = useState(globalConfig.hostfile_update);
  const [hostDeclName, setHostDeclName] = useState(globalConfig.host_decl_name);
  const [catalogOriginal] = useState<CatalogDraft>(() => catalogDraftFrom(globalLeaves, globalConfig.catalog));
  const [catalogDraft, setCatalogDraft] = useState<CatalogDraft>(catalogOriginal);

  const canListenInterface = capabilities?.fields.listen_interface?.supported ?? false;
  const canHostDeclName = capabilities?.fields.host_decl_name?.supported ?? false;

  const handleSubmit = async () => {
    const addresses = withDraftValue(listenAddresses, addressDraft);
    const badAddress = addresses.find((address) => !isIPv4Address(address));
    if (badAddress !== undefined) {
      setError(t("catalog.valueInvalid", { field: t("settings.listenAddresses"), value: badAddress }));
      return;
    }
    const interfaces = canListenInterface ? listenInterfaces : (globalConfig.listen_interfaces ?? []);
    // The commit refuses the two together.
    if (addresses.length > 0 && interfaces.length > 0) {
      setError(t("settings.listenBoth"));
      return;
    }
    const badOption = catalogProblem(globalLeaves, catalogDraft);
    if (badOption) {
      setError(problemText(badOption));
      return;
    }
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
      await dhcpServerService.saveGlobalSettings(globalConfig, {
        ...globalConfig,
        listen_addresses: addresses,
        listen_interfaces: interfaces,
        hostfile_update: hostfileUpdate,
        host_decl_name: canHostDeclName ? hostDeclName : globalConfig.host_decl_name,
      }, catalog);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("settings.saveFailed")));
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

        <fieldset disabled={loading} className="space-y-4 py-2 min-w-0">
          <MultiValueInput
            id="dhcp-listen-addresses"
            label={t("settings.listenAddresses")}
            values={listenAddresses}
            placeholder={t("examplePlaceholder", { example: "192.168.1.1" })}
            onChange={setListenAddresses}
            draft={addressDraft}
            onDraftChange={setAddressDraft}
            disabled={loading}
          />

          {canListenInterface && (
            <div className="space-y-2">
              <Label htmlFor="dhcp-listen-interfaces">{t("settings.listenInterfaces")}</Label>
              <InterfaceMultiSelect
                id="dhcp-listen-interfaces"
                values={listenInterfaces}
                onChange={setListenInterfaces}
                disabled={loading}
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
            disabled={loading}
          />

          <FormErrorLine message={error} />
        </fieldset>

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
