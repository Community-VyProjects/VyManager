"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Plus, X } from "lucide-react";
import { dhcpServerService, type DHCPCapabilitiesResponse, type DHCPRange, type DHCPSubnet } from "@/lib/api/dhcp-server";

import { ScrollArea } from "@/components/ui/scroll-area";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { DhcpCatalogFields } from "./DhcpCatalogFields";
import {
  catalogCreateOps,
  catalogDraftFrom,
  catalogOps,
  catalogProblem,
  emptyCatalogDraft,
  type CatalogDraft,
} from "./dhcp-catalog";
import { useCatalogProblemText } from "./useCatalogProblemText";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  emptyServerDraft,
  nextSubnetId,
  serverDraftFrom,
  serverFieldSupport,
  submitServerCreate,
  submitServerUpdate,
  serverClash,
  validateServerCreate,
  validateServerShared,
  type ServerDraft,
} from "./dhcp-server-form";
import { isDescriptionProblem } from "@/lib/validators/description";
import { ANY_WHOLE, firstFreeId } from "@/lib/validators/number-range";

const NO_LEAVES: never[] = [];

interface DHCPServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: DHCPCapabilitiesResponse;
  existingNetwork?: string;
  existing?: { network: string; subnet: DHCPSubnet } | null;
  /** Names of the configured client classes, for the subnet's client-class pick. */
  clientClasses: string[];
}

export function DHCPServerModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingNetwork,
  existing,
  clientClasses,
}: DHCPServerModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const problemText = useCatalogProblemText();
  const isEdit = modalIsEdit(existing);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subnetLeaves = capabilities.catalog?.subnet ?? NO_LEAVES;
  const support = serverFieldSupport(capabilities);
  // The commit wants a range or a static mapping.
  const rangeOptional = (existing?.subnet.static_mappings.length ?? 0) > 0;

  // The page remounts this dialog on every open, so the form starts from the stored subnet (edit),
  // or empty with the network the page asked to add to.
  const [initial] = useState<ServerDraft>(() => {
    if (existing) return serverDraftFrom(existing.network, existing.subnet);
    const next = emptyServerDraft();
    if (existingNetwork) {
      next.mode = "existing";
      next.selectedNetwork = existingNetwork;
    }
    return next;
  });

  // Mode selection
  const [mode, setMode] = useState<"new" | "existing">(initial.mode);
  const [existingNetworks, setExistingNetworks] = useState<string[]>([]);

  // Basic fields
  const [networkName, setNetworkName] = useState(initial.networkName);
  const [selectedNetwork, setSelectedNetwork] = useState(initial.selectedNetwork);
  const [description, setDescription] = useState(initial.description);
  const [subnet, setSubnet] = useState(initial.subnet);
  const [defaultRouter, setDefaultRouter] = useState(initial.defaultRouter);
  const [domainName, setDomainName] = useState(initial.domainName);
  const [lease, setLease] = useState(initial.lease);

  // DNS fields
  const [nameServers, setNameServers] = useState<string[]>(initial.nameServers);
  const [domainSearch, setDomainSearch] = useState<string[]>(initial.domainSearch);

  // DHCP Pool fields
  const [ranges, setRanges] = useState<DHCPRange[]>(initial.ranges);
  const [excludes, setExcludes] = useState<string[]>(initial.excludes);

  // Advanced options
  const [bootfileName, setBootfileName] = useState(initial.bootfileName);
  const [bootfileServer, setBootfileServer] = useState(initial.bootfileServer);
  const [tftpServerName, setTftpServerName] = useState(initial.tftpServerName);
  const [timeServers, setTimeServers] = useState<string[]>(initial.timeServers);
  const [ntpServers, setNtpServers] = useState<string[]>(initial.ntpServers);
  const [winsServers, setWinsServers] = useState<string[]>(initial.winsServers);
  const [timeOffset, setTimeOffset] = useState(initial.timeOffset);
  const [clientPrefixLength, setClientPrefixLength] = useState(initial.clientPrefixLength);
  const [wpadUrl, setWpadUrl] = useState(initial.wpadUrl);

  // Options
  const [pingCheck, setPingCheck] = useState(initial.pingCheck);
  const [enableFailover, setEnableFailover] = useState(initial.enableFailover);
  const [disabled, setDisabled] = useState(initial.disabled);
  const [catalogOriginal] = useState<CatalogDraft>(() =>
    existing ? catalogDraftFrom(subnetLeaves, existing.subnet.catalog) : emptyCatalogDraft(subnetLeaves),
  );
  const [catalogDraft, setCatalogDraft] = useState<CatalogDraft>(catalogOriginal);

  const readDraft = (): ServerDraft => ({
    mode,
    networkName,
    selectedNetwork,
    description,
    subnet,
    defaultRouter,
    domainName,
    lease,
    nameServers,
    domainSearch,
    ranges,
    excludes,
    bootfileName,
    bootfileServer,
    tftpServerName,
    timeServers,
    ntpServers,
    winsServers,
    timeOffset,
    clientPrefixLength,
    wpadUrl,
    pingCheck,
    enableFailover,
    disabled,
  });

  // A new subnet picks its shared network from the configured ones; state is set only once the read answers.
  useEffect(() => {
    if (!open || existing) return;
    let stale = false;
    dhcpServerService
      .getConfig()
      .then((config) => {
        if (!stale) setExistingNetworks(config.shared_networks.map((n) => n.name));
      })
      .catch((err) => {
        if (!stale) setError(caughtMessage(err, t("page.errors.loadFailed")));
      });
    return () => {
      stale = true;
    };
  }, [open, existing, t]);

  const handleClose = () => {
    onOpenChange(false);
  };

  const handleSubmit = async () => {
    const draft = readDraft();
    const validationError = isEdit && existing
      ? validateServerShared(draft, existing.subnet, capabilities.ranges)
      : validateServerCreate(draft, capabilities.ranges);
    if (validationError) {
      if (validationError.key === "rangeError") {
        const labels = { lease: t("subnetForm.leaseTime"), clientPrefixLength: t("catalog.labels.client-prefix-length") };
        setError(tc("rangeError", { field: labels[validationError.field], ...validationError.values }));
        return;
      }
      if (validationError.key === "catalog.valueInvalid") {
        setError(problemText(validationError));
        return;
      }
      const { key } = validationError;
      const values = "values" in validationError ? validationError.values : undefined;
      setError(isDescriptionProblem(key) ? tc(key, values) : t(key, values));
      return;
    }
    const badOption = catalogProblem(subnetLeaves, catalogDraft);
    if (badOption) {
      setError(problemText(badOption));
      return;
    }

    const write = modalWriteKind(existing ? { name: existing.subnet.subnet } : null);
    setLoading(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        await submitServerUpdate(
          existing,
          draft,
          support,
          catalogOps(
            "set_subnet_catalog",
            "delete_subnet_catalog",
            subnetLeaves,
            catalogOriginal,
            catalogDraft,
          ),
          dhcpServerService,
        );
      } else {
        const config = await dhcpServerService.getConfig();
        const clash = serverClash(draft, config);
        if (clash) {
          setError(t(clash.key, clash.values));
          return;
        }
        const idRange = capabilities.ranges.subnet_id;
        const subnetId = support.hasSubnetId && idRange ? nextSubnetId(config, idRange) : undefined;
        await submitServerCreate(
          draft,
          support,
          subnetId,
          catalogCreateOps("set_subnet_catalog", subnetLeaves, catalogDraft),
          dhcpServerService,
        );
      }
      handleClose();
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("edit.failed") : t("create.failed")));
    } finally {
      setLoading(false);
    }
  };

  // Helper functions for array management
  const addNameServer = () => setNameServers([...nameServers, ""]);
  const updateNameServer = (index: number, value: string) => {
    const updated = [...nameServers];
    updated[index] = value;
    setNameServers(updated);
  };
  const removeNameServer = (index: number) => {
    setNameServers(nameServers.filter((_, i) => i !== index));
  };

  const addDomainSearch = () => setDomainSearch([...domainSearch, ""]);
  const updateDomainSearch = (index: number, value: string) => {
    const updated = [...domainSearch];
    updated[index] = value;
    setDomainSearch(updated);
  };
  const removeDomainSearch = (index: number) => {
    setDomainSearch(domainSearch.filter((_, i) => i !== index));
  };

  const addRange = () => {
    // A removed stored id stays used, so the save deletes that range instead of reusing it.
    const used = [...ranges, ...(existing?.subnet.ranges ?? [])].map((r) => r.range_id);
    setRanges([...ranges, { range_id: firstFreeId(used, 0, ANY_WHOLE), start: "", stop: "" }]);
  };
  const updateRange = (index: number, field: "start" | "stop", value: string) => {
    setRanges(ranges.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  };
  const removeRange = (index: number) => {
    setRanges(ranges.filter((_, i) => i !== index));
  };

  const addExclude = () => setExcludes([...excludes, ""]);
  const updateExclude = (index: number, value: string) => {
    const updated = [...excludes];
    updated[index] = value;
    setExcludes(updated);
  };
  const removeExclude = (index: number) => {
    setExcludes(excludes.filter((_, i) => i !== index));
  };

  const addTimeServer = () => setTimeServers([...timeServers, ""]);
  const updateTimeServer = (index: number, value: string) => {
    const updated = [...timeServers];
    updated[index] = value;
    setTimeServers(updated);
  };
  const removeTimeServer = (index: number) => {
    setTimeServers(timeServers.filter((_, i) => i !== index));
  };

  const addNtpServer = () => setNtpServers([...ntpServers, ""]);
  const updateNtpServer = (index: number, value: string) => {
    const updated = [...ntpServers];
    updated[index] = value;
    setNtpServers(updated);
  };
  const removeNtpServer = (index: number) => {
    setNtpServers(ntpServers.filter((_, i) => i !== index));
  };

  const addWinsServer = () => setWinsServers([...winsServers, ""]);
  const updateWinsServer = (index: number, value: string) => {
    const updated = [...winsServers];
    updated[index] = value;
    setWinsServers(updated);
  };
  const removeWinsServer = (index: number) => {
    setWinsServers(winsServers.filter((_, i) => i !== index));
  };

  const lockedNetwork = lockedIdentity(existing, (record) => record.network, networkName);
  const lockedSubnet = lockedIdentity(existing, (record) => record.subnet.subnet, subnet);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("edit.title") : mode === "new" ? t("create.titleNew") : t("create.titleExisting")}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("edit.description", { subnet: lockedSubnet.value, network: lockedNetwork.value })
              : mode === "new"
                ? t("create.descriptionNew")
                : t("create.descriptionExisting")}
          </DialogDescription>
        </DialogHeader>

        {/* Mode Selection - only show when not adding to existing network */}
        {!isEdit && !existingNetwork && (
          <div className="space-y-4">
            <div>
              <Label id="dhcp-mode-label" className="text-sm font-medium">{t("create.mode")}</Label>
              <RadioGroup
                aria-labelledby="dhcp-mode-label"
                value={mode}
                onValueChange={(value) => setMode(value as "new" | "existing")}
                className="flex gap-4 mt-2"
                disabled={loading}
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="new" id="dhcp-mode-new" />
                  <Label htmlFor="dhcp-mode-new" className="font-normal cursor-pointer">{t("create.modeNew")}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="existing" id="dhcp-mode-existing" />
                  <Label htmlFor="dhcp-mode-existing" className="font-normal cursor-pointer">{t("create.modeExisting")}</Label>
                </div>
              </RadioGroup>
            </div>
          </div>
        )}

        <Tabs defaultValue="basic" className="flex-1 overflow-hidden flex flex-col min-h-0">
          <TabsList className="grid w-full grid-cols-5 flex-shrink-0">
            <TabsTrigger value="basic">{t("subnetForm.tabs.basic")}</TabsTrigger>
            <TabsTrigger value="dns">{t("subnetForm.tabs.dns")}</TabsTrigger>
            <TabsTrigger value="pool">{t("subnetForm.tabs.pool")}</TabsTrigger>
            <TabsTrigger value="advanced">{t("subnetForm.tabs.advanced")}</TabsTrigger>
            <TabsTrigger value="options">{t("subnetForm.tabs.options")}</TabsTrigger>
          </TabsList>

          <ScrollArea className="flex-1 pr-4 min-h-0">
            <fieldset disabled={loading} className="min-w-0">
            {/* Basic Tab */}
            <TabsContent value="basic" className="space-y-4 mt-4">
              <div className="grid gap-4">
                <div>
                  <Label htmlFor="sharedNetworkName" className={isEdit ? undefined : "required"}>
                    {t("subnetForm.sharedNetworkName")}
                  </Label>
                  {isEdit ? (
                    <Input id="sharedNetworkName" value={lockedNetwork.value} disabled />
                  ) : mode === "new" ? (
                    <Input
                      id="sharedNetworkName"
                      value={networkName}
                      onChange={(e) => setNetworkName(e.target.value)}
                      placeholder={t("examplePlaceholder", { example: "LAN" })}
                    />
                  ) : (
                    <NamedListSelect
                      id="sharedNetworkName"
                      value={selectedNetwork}
                      names={existingNetworks}
                      onValueChange={setSelectedNetwork}
                      noneLabel={t("create.selectExistingNetwork")}
                      disabled={loading}
                    />
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {isEdit
                      ? t("edit.networkLocked")
                      : mode === "new"
                        ? t("create.networkNameHelp")
                        : t("create.existingNetworkHelp")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="createDescription">{tc("description")}</Label>
                  <Input
                    id="createDescription"
                    placeholder={tc("optionalDescription")}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div>
                  <Label htmlFor="subnet" className={isEdit ? undefined : "required"}>
                    {t("subnetForm.subnetCidr")}
                  </Label>
                  <Input
                    id="subnet"
                    value={lockedSubnet.value}
                    onChange={(e) => setSubnet(e.target.value)}
                    placeholder={t("examplePlaceholder", { example: "192.168.1.0/24" })}
                    disabled={lockedSubnet.disabled}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    {isEdit
                      ? t("edit.cannotChange")
                      : t("subnetForm.subnetCidrHelp")}
                  </p>
                </div>

                {isEdit && support.subnetDisable && (
                  <div className="flex items-center gap-3 rounded-lg border p-4">
                    <Checkbox
                      id="subnetDisabled"
                      checked={disabled}
                      onCheckedChange={(checked) => setDisabled(checked === true)}
                    />
                    <div className="space-y-0.5">
                      <Label htmlFor="subnetDisabled" className="cursor-pointer">{t("edit.disableSubnet")}</Label>
                      <p className="text-xs text-muted-foreground">
                        {t("edit.disableSubnetHelp")}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <Label htmlFor="defaultRouter" className={isEdit ? undefined : "required"}>
                    {t("subnetForm.defaultRouter")}
                  </Label>
                  <Input
                    id="defaultRouter"
                    value={defaultRouter}
                    onChange={(e) => setDefaultRouter(e.target.value)}
                    placeholder={t("examplePlaceholder", { example: "192.168.1.1" })}
                  />
                </div>

                <div>
                  <Label htmlFor="domainName" className={isEdit ? undefined : "required"}>
                    {t("catalog.labels.domain-name")}
                  </Label>
                  <Input
                    id="domainName"
                    value={domainName}
                    onChange={(e) => setDomainName(e.target.value)}
                    placeholder={t("examplePlaceholder", { example: "local.lan" })}
                  />
                </div>

                <div>
                  <NumberField
                    className=""
                    labelClassName={isEdit ? undefined : "required"}
                    id="lease"
                    label={t("subnetForm.leaseTime")}
                    value={lease}
                    onChange={setLease}
                    range={capabilities.ranges.lease}
                    placeholder={t("examplePlaceholder", { example: "86400" })}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("subnetForm.leaseTimeHelp")}
                  </p>
                </div>
              </div>
            </TabsContent>

            {/* DNS Tab */}
            <TabsContent value="dns" className="space-y-4 mt-4">
              <div>
                <Label id="dhcp-nameServers-label" className={isEdit ? undefined : "required"}>{t("subnetForm.nameServers")}</Label>
                <div role="group" aria-labelledby="dhcp-nameServers-label" className="space-y-2 mt-2">
                  {nameServers.map((ns, index) => (
                    <div key={index} className="flex gap-2">
                      <Input
                        value={ns}
                        onChange={(e) => updateNameServer(index, e.target.value)}
                        aria-label={t("subnetForm.nameServers")}
                        placeholder={t("examplePlaceholder", { example: "8.8.8.8" })}
                      />
                      {nameServers.length > 1 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => removeNameServer(index)}
                          aria-label={tc("removeValue", { value: ns || t("subnetForm.nameServers") })}
                          disabled={loading}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addNameServer}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("subnetForm.addNameServer")}
                  </Button>
                </div>
              </div>

              <div>
                <Label id="dhcp-domainSearchList-label">{t("subnetForm.domainSearchList")}</Label>
                <div role="group" aria-labelledby="dhcp-domainSearchList-label" className="space-y-2 mt-2">
                  {domainSearch.map((ds, index) => (
                    <div key={index} className="flex gap-2">
                      <Input
                        value={ds}
                        onChange={(e) => updateDomainSearch(index, e.target.value)}
                        aria-label={t("subnetForm.domainSearchList")}
                        placeholder={t("examplePlaceholder", { example: "example.com" })}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => removeDomainSearch(index)}
                        aria-label={tc("removeValue", { value: ds || t("subnetForm.domainSearchList") })}
                        disabled={loading}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addDomainSearch}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t("subnetForm.addDomainSearch")}
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* DHCP Pool Tab */}
            <TabsContent value="pool" className="space-y-4 mt-4">
              <div>
                <Label id="dhcp-ipRanges-label" className={rangeOptional ? undefined : "required"}>{t("subnetForm.ipRanges")}</Label>
                <div role="group" aria-labelledby="dhcp-ipRanges-label" className="space-y-3 mt-2">
                  {ranges.map((range, index) => (
                    <div key={index} className="flex gap-2 items-start">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <div>
                          <Input
                            value={range.start}
                            onChange={(e) => updateRange(index, "start", e.target.value)}
                            aria-label={t("subnetForm.startIp")}
                            placeholder={t("subnetForm.startIp")}
                          />
                        </div>
                        <div>
                          <Input
                            value={range.stop}
                            onChange={(e) => updateRange(index, "stop", e.target.value)}
                            aria-label={t("subnetForm.stopIp")}
                            placeholder={t("subnetForm.stopIp")}
                          />
                        </div>
                      </div>
                      {(ranges.length > 1 || rangeOptional) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => removeRange(index)}
                          aria-label={tc("removeValue", { value: [range.start, range.stop].filter(Boolean).join("-") || t("subnetForm.ipRanges") })}
                          disabled={loading}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={addRange}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("subnetForm.addRange")}
                  </Button>
                </div>
              </div>

              <div>
                <Label id="dhcp-excludedAddresses-label">{t("subnetForm.excludedAddresses")}</Label>
                <p className="text-xs text-muted-foreground mb-2">
                  {t("subnetForm.excludedAddressesHelp")}
                </p>
                <div role="group" aria-labelledby="dhcp-excludedAddresses-label" className="space-y-2">
                  {excludes.map((exclude, index) => (
                    <div key={index} className="flex gap-2">
                      <Input
                        value={exclude}
                        onChange={(e) => updateExclude(index, e.target.value)}
                        aria-label={t("subnetForm.excludedAddresses")}
                        placeholder={t("examplePlaceholder", { example: "192.168.1.50" })}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => removeExclude(index)}
                        aria-label={tc("removeValue", { value: exclude || t("subnetForm.excludedAddresses") })}
                        disabled={loading}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={addExclude}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("subnetForm.addExclude")}
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4 pb-24">
              <div className="grid gap-4">
                {capabilities.fields.bootfile_name.supported && (
                  <div>
                    <Label htmlFor="bootfileName">{t("catalog.labels.bootfile-name")}</Label>
                    <Input
                      id="bootfileName"
                      value={bootfileName}
                      onChange={(e) => setBootfileName(e.target.value)}
                      placeholder={t("examplePlaceholder", { example: "pxelinux.0" })}
                    />
                  </div>
                )}

                {capabilities.fields.bootfile_server.supported && (
                  <div>
                    <Label htmlFor="bootfileServer">{t("catalog.labels.bootfile-server")}</Label>
                    <Input
                      id="bootfileServer"
                      value={bootfileServer}
                      onChange={(e) => setBootfileServer(e.target.value)}
                      placeholder={t("examplePlaceholder", { example: "192.168.1.10" })}
                    />
                  </div>
                )}

                {capabilities.fields.tftp_server_name.supported && (
                  <div>
                    <Label htmlFor="tftpServerName">{t("catalog.labels.tftp-server-name")}</Label>
                    <Input
                      id="tftpServerName"
                      value={tftpServerName}
                      onChange={(e) => setTftpServerName(e.target.value)}
                      placeholder={t("examplePlaceholder", { example: "tftp.local.lan" })}
                    />
                  </div>
                )}

                {capabilities.fields.time_servers.supported && (
                  <div>
                    <Label id="dhcp-timeServers-label">{t("subnetForm.timeServers")}</Label>
                  <div role="group" aria-labelledby="dhcp-timeServers-label" className="space-y-2 mt-2">
                    {timeServers.map((ts, index) => (
                      <div key={index} className="flex gap-2">
                        <Input
                          value={ts}
                          onChange={(e) => updateTimeServer(index, e.target.value)}
                          aria-label={t("subnetForm.timeServers")}
                          placeholder={t("examplePlaceholder", { example: "192.168.1.1" })}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => removeTimeServer(index)}
                          aria-label={tc("removeValue", { value: ts || t("subnetForm.timeServers") })}
                          disabled={loading}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addTimeServer}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      {t("subnetForm.addTimeServer")}
                    </Button>
                  </div>
                  </div>
                )}

                {capabilities.fields.ntp_servers.supported && (
                  <div>
                    <Label id="dhcp-ntpServers-label">{t("subnetForm.ntpServers")}</Label>
                    <div role="group" aria-labelledby="dhcp-ntpServers-label" className="space-y-2 mt-2">
                    {ntpServers.map((ntp, index) => (
                      <div key={index} className="flex gap-2">
                        <Input
                          value={ntp}
                          onChange={(e) => updateNtpServer(index, e.target.value)}
                          aria-label={t("subnetForm.ntpServers")}
                          placeholder={t("examplePlaceholder", { example: "192.168.1.1" })}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => removeNtpServer(index)}
                          aria-label={tc("removeValue", { value: ntp || t("subnetForm.ntpServers") })}
                          disabled={loading}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addNtpServer}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      {t("subnetForm.addNtpServer")}
                    </Button>
                  </div>
                  </div>
                )}

                {capabilities.fields.wins_servers.supported && (
                  <div>
                    <Label id="dhcp-winsServers-label">{t("subnetForm.winsServers")}</Label>
                    <div role="group" aria-labelledby="dhcp-winsServers-label" className="space-y-2 mt-2">
                    {winsServers.map((wins, index) => (
                      <div key={index} className="flex gap-2">
                        <Input
                          value={wins}
                          onChange={(e) => updateWinsServer(index, e.target.value)}
                          aria-label={t("subnetForm.winsServers")}
                          placeholder={t("examplePlaceholder", { example: "192.168.1.2" })}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => removeWinsServer(index)}
                          aria-label={tc("removeValue", { value: wins || t("subnetForm.winsServers") })}
                          disabled={loading}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addWinsServer}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      {t("subnetForm.addWinsServer")}
                    </Button>
                  </div>
                  </div>
                )}

                {capabilities.fields.time_offset.supported && (
                  <div>
                    <Label htmlFor="timeOffset">{t("catalog.labels.time-offset")}</Label>
                    <Input
                      id="timeOffset"
                      value={timeOffset}
                      onChange={(e) => setTimeOffset(e.target.value)}
                      placeholder={t("subnetForm.timeOffsetPlaceholder")}
                    />
                  </div>
                )}

                {capabilities.fields.client_prefix_length.supported && (
                  <NumberField
                    className=""
                    id="clientPrefixLength"
                    label={t("catalog.labels.client-prefix-length")}
                    value={clientPrefixLength}
                    onChange={setClientPrefixLength}
                    range={capabilities.ranges.client_prefix_length}
                    placeholder={t("examplePlaceholder", { example: "24" })}
                  />
                )}

                {capabilities.fields.wpad_url.supported && (
                  <div>
                    <Label htmlFor="wpadUrl">{t("catalog.labels.wpad-url")}</Label>
                    <Input
                      id="wpadUrl"
                      value={wpadUrl}
                      onChange={(e) => setWpadUrl(e.target.value)}
                      placeholder={t("examplePlaceholder", { example: "http://wpad.local.lan/wpad.dat" })}
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Options Tab */}
            <TabsContent value="options" className="space-y-4 mt-4">
              <div className="space-y-4">
                {capabilities.fields.ping_check.supported && (
                  <div className="flex items-start space-x-3">
                    <Checkbox
                      id="pingCheck"
                      checked={pingCheck}
                      onCheckedChange={(checked) => setPingCheck(checked as boolean)}
                    />
                    <div className="space-y-1">
                      <Label htmlFor="pingCheck" className="cursor-pointer">
                        {t("subnetForm.pingCheck")}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {t("subnetForm.pingCheckHelp")}
                      </p>
                    </div>
                  </div>
                )}

                {capabilities.fields.enable_failover.supported && (
                  <div className="flex items-start space-x-3">
                    <Checkbox
                      id="enableFailover"
                      checked={enableFailover}
                      onCheckedChange={(checked) => setEnableFailover(checked as boolean)}
                    />
                    <div className="space-y-1">
                      <Label htmlFor="enableFailover" className="cursor-pointer">
                        {t("subnetForm.enableFailover")}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {t("subnetForm.enableFailoverHelp")}
                      </p>
                    </div>
                  </div>
                )}
                <DhcpCatalogFields
                  leaves={subnetLeaves}
                  values={catalogDraft}
                  onChange={(token, value) =>
                    setCatalogDraft((current) => ({ ...current, [token]: value }))
                  }
                  idPrefix="server-dhcp"
                  picks={{ "client-class": clientClasses }}
                  disabled={loading}
                />
              </div>
            </TabsContent>
            </fieldset>
          </ScrollArea>
        </Tabs>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading
              ? isEdit
                ? tc("saving")
                : tc("creating")
              : isEdit
                ? t("edit.submit")
                : t("create.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
