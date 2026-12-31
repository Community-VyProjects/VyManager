"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Network, Plus, X } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import {
  dhcpServerService,
  type DHCPCapabilitiesResponse,
  type DHCPSharedNetwork,
} from "@/lib/api/dhcp-server";
import { DhcpCatalogFields } from "./DhcpCatalogFields";
import { catalogDraftFrom, catalogOps, catalogProblem, type CatalogDraft } from "./dhcp-catalog";
import { useCatalogProblemText } from "./useCatalogProblemText";
import {
  networkSettingsDraft,
  networkSettingsOps,
  networkSettingsProblem,
  type NetworkSettingsDraft,
} from "./dhcp-network-settings";
import { caughtMessage } from "@/lib/api-error";
import { descriptionIssue } from "@/lib/validators/description";
import { FormErrorLine } from "@/components/ui/form-error-line";

const NO_LEAVES: never[] = [];

interface DHCPNetworkOptionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  network: DHCPSharedNetwork;
  capabilities: DHCPCapabilitiesResponse | null;
}

export function DHCPNetworkOptionsModal({
  open,
  onOpenChange,
  onSuccess,
  network,
  capabilities,
}: DHCPNetworkOptionsModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const problemText = useCatalogProblemText();
  const leaves = capabilities?.catalog?.shared_network ?? NO_LEAVES;
  // The page remounts this dialog on every open, so the drafts start from the stored network.
  const [draft, setDraft] = useState<NetworkSettingsDraft>(() => networkSettingsDraft(network));
  const [catalogOriginal] = useState<CatalogDraft>(() => catalogDraftFrom(leaves, network.catalog));
  const [catalogDraft, setCatalogDraft] = useState<CatalogDraft>(catalogOriginal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (fields: Partial<NetworkSettingsDraft>) =>
    setDraft((current) => ({ ...current, ...fields }));

  const listField = (key: "nameServers" | "domainSearch") => ({
    add: () => patch({ [key]: [...draft[key], ""] }),
    update: (index: number, value: string) =>
      patch({ [key]: draft[key].map((item, i) => (i === index ? value : item)) }),
    remove: (index: number) => patch({ [key]: draft[key].filter((_, i) => i !== index) }),
  });
  const nameServers = listField("nameServers");
  const domainSearch = listField("domainSearch");

  const handleSubmit = async () => {
    const described = descriptionIssue(draft.description.trim());
    if (described) {
      setError(tc(described.problem, described.params));
      return;
    }
    const badOption = networkSettingsProblem(draft) ?? catalogProblem(leaves, catalogDraft);
    if (badOption) {
      setError(problemText(badOption));
      return;
    }
    const operations = [
      ...networkSettingsOps(network, draft),
      ...catalogOps(
        "set_network_catalog",
        "delete_network_catalog",
        leaves,
        catalogOriginal,
        catalogDraft,
      ),
    ];
    if (operations.length === 0) {
      onOpenChange(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await dhcpServerService.batchConfigure({
        network_name: network.name,
        operations,
      });
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("networkOptions.saveFailed")));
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
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" />
            {t("networkOptions.title", { name: network.name })}
          </DialogTitle>
          <DialogDescription>
            {t("networkOptions.description")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={loading} className="space-y-4 py-2 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="net-description">{tc("description")}</Label>
            <Input
              id="net-description"
              placeholder={tc("optionalDescription")}
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </div>

          <div className="flex items-center gap-3">
            <Checkbox
              id="net-authoritative"
              checked={draft.authoritative}
              onCheckedChange={(checked) => patch({ authoritative: checked === true })}
            />
            <Label htmlFor="net-authoritative" className="cursor-pointer">
              {t("page.authoritative")}
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Checkbox
              id="net-ping-check"
              checked={draft.pingCheck}
              onCheckedChange={(checked) => patch({ pingCheck: checked === true })}
            />
            <Label htmlFor="net-ping-check" className="cursor-pointer">
              {t("subnetForm.pingCheck")}
            </Label>
          </div>

          <div>
            <Label id="net-nameServers-label">{t("subnetForm.nameServers")}</Label>
            <div role="group" aria-labelledby="net-nameServers-label" className="space-y-2 mt-2">
              {draft.nameServers.map((ns, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    value={ns}
                    onChange={(e) => nameServers.update(index, e.target.value)}
                    aria-label={t("subnetForm.nameServers")}
                    placeholder={t("examplePlaceholder", { example: "192.0.2.53" })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => nameServers.remove(index)}
                    aria-label={tc("removeValue", { value: ns || t("subnetForm.nameServers") })}
                    disabled={loading}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={nameServers.add}>
                <Plus className="h-4 w-4 mr-2" />
                {t("subnetForm.addNameServer")}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="net-domain-name">{t("catalog.labels.domain-name")}</Label>
            <Input
              id="net-domain-name"
              value={draft.domainName}
              onChange={(e) => patch({ domainName: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "example.com" })}
            />
          </div>

          <div>
            <Label id="net-domainSearchList-label">{t("subnetForm.domainSearchList")}</Label>
            <div role="group" aria-labelledby="net-domainSearchList-label" className="space-y-2 mt-2">
              {draft.domainSearch.map((ds, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    value={ds}
                    onChange={(e) => domainSearch.update(index, e.target.value)}
                    aria-label={t("subnetForm.domainSearchList")}
                    placeholder={t("examplePlaceholder", { example: "example.com" })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => domainSearch.remove(index)}
                    aria-label={tc("removeValue", { value: ds || t("subnetForm.domainSearchList") })}
                    disabled={loading}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={domainSearch.add}>
                <Plus className="h-4 w-4 mr-2" />
                {t("subnetForm.addDomainSearch")}
              </Button>
            </div>
          </div>

          {leaves.length > 0 && (
            <DhcpCatalogFields
              leaves={leaves}
              values={catalogDraft}
              onChange={(token, value) =>
                setCatalogDraft((current) => ({ ...current, [token]: value }))
              }
              idPrefix="net-dhcp"
              disabled={loading}
            />
          )}
          <FormErrorLine message={error} />
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? tc("saving") : tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
