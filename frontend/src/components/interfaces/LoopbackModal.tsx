"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Textarea } from "@/components/ui/textarea";
import { Repeat, Loader2 } from "lucide-react";
import { loopbackService, type LoopbackInterface, type LoopbackCapabilities } from "@/lib/api/loopback";
import { showService, type InterfaceName } from "@/lib/api/show";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { DESCRIPTION_MAX } from "@/lib/api/vti-save-ops";
import { utf8Length } from "@/lib/validators/utf8-length";

interface LoopbackModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: LoopbackCapabilities | null;
  existing?: LoopbackInterface | null;
}

export function LoopbackModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existing,
}: LoopbackModalProps) {
  const t = useTranslations("loopback");
  const tc = useTranslations("common");
  const ti = useTranslations("interfaces");
  const te = useTranslations("ethernet");
  const isEdit = !!existing;
  const [description, setDescription] = useState("");
  const [addresses, setAddresses] = useState("");
  const [ipSourceValidation, setIpSourceValidation] = useState("");
  const [mirrorIngress, setMirrorIngress] = useState("");
  const [mirrorEgress, setMirrorEgress] = useState("");
  const [redirect, setRedirect] = useState("");

  const [availableInterfaces, setAvailableInterfaces] = useState<InterfaceName[]>([]);
  /** The interface list did not load: the pickers offer nothing, and the dialog says why. */
  const [listError, setListError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setDescription("");
    setAddresses("");
    setIpSourceValidation("");
    setMirrorIngress("");
    setMirrorEgress("");
    setRedirect("");
    setError(null);
  };

  const populateForm = (interfaceData: LoopbackInterface) => {
    setDescription(interfaceData.description ?? "");
    setAddresses(interfaceData.addresses.join("\n"));
    setIpSourceValidation(interfaceData.ip_source_validation ?? "");
    setMirrorIngress(interfaceData.mirror_ingress ?? "");
    setMirrorEgress(interfaceData.mirror_egress ?? "");
    setRedirect(interfaceData.redirect ?? "");
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    showService.getAllInterfaces().then(
      (res) => {
        if (!active) return;
        setAvailableInterfaces(res.interfaces);
        setListError(null);
      },
      (err) => {
        if (active) setListError(answeredMessage(err, ti("page.failedToLoadInterfaces")));
      },
    );
    if (existing) {
      populateForm(existing);
    } else {
      resetForm();
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the message is resolved once, when the load fails
  }, [open, existing]);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const submitUpdate = async () => {
    if (!existing) return;

    setLoading(true);
    setError(null);

    try {
      const addrList = addresses.split(/[\n,]/).map((a) => a.trim()).filter(Boolean);

      await loopbackService.updateInterface(existing.name, existing, {
        description: description.trim() || null,
        addresses: addrList,
        ip_source_validation: ipSourceValidation || null,
        mirror_ingress: mirrorIngress.trim() || null,
        mirror_egress: mirrorEgress.trim() || null,
        redirect: redirect.trim() || null,
      });

      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("modal.errors.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (utf8Length(description.trim()) > DESCRIPTION_MAX) {
      setError(te("errors.descriptionTooLong", { max: DESCRIPTION_MAX }));
      return;
    }
    if (isEdit) {
      await submitUpdate();
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const addrList = addresses.split(/[\n,]/).map((a) => a.trim()).filter(Boolean);

      const config: Parameters<typeof loopbackService.createInterface>[0] = {
        name: "lo",
      };

      if (description.trim()) config.description = description.trim();
      if (addrList.length > 0) config.addresses = addrList;
      if (ipSourceValidation) config.ip_source_validation = ipSourceValidation;
      if (mirrorIngress.trim()) config.mirror_ingress = mirrorIngress.trim();
      if (mirrorEgress.trim()) config.mirror_egress = mirrorEgress.trim();
      if (redirect.trim()) config.redirect = redirect.trim();

      await loopbackService.createInterface(config);

      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("modal.errors.configureFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Repeat className="h-5 w-5" />
            {isEdit ? t("modal.editTitle") : t("modal.configureTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? (
              <>
                {t.rich("modal.editingInterface", {
                  name: existing.name,
                  code: (chunks) => (
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">
                      {chunks}
                    </code>
                  ),
                })}
              </>
            ) : (
              t("modal.configureDescription")
            )}
          </DialogDescription>
        </DialogHeader>

        <FormErrorLine message={listError} />

        <fieldset disabled={loading} className="min-w-0">
          <Tabs defaultValue="general" className="mt-2">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="general">{t("modal.tabs.general")}</TabsTrigger>
              <TabsTrigger value="advanced">{t("modal.tabs.advanced")}</TabsTrigger>
            </TabsList>

            {/* General Tab */}
            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label>{t("modal.interfaceName")}</Label>
                <code className="block rounded bg-muted px-3 py-2 font-mono text-sm text-foreground">
                  {isEdit ? existing.name : "lo"}
                </code>
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">{tc("description")}</Label>
                <Input
                  id="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={tc("optionalDescription")}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="addresses">{t("modal.ipAddresses")}</Label>
                <Textarea
                  id="addresses"
                  value={addresses}
                  onChange={(e) => setAddresses(e.target.value)}
                  placeholder={"192.0.2.1/32\n2001:db8::1/128"}
                  rows={4}
                />
              </div>
            </TabsContent>

            {/* Advanced Tab */}
            <TabsContent value="advanced" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.ipSettings")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="sourceValidation">{t("modal.sourceValidation")}</Label>
                  <NamedListSelect
                    disabled={loading}
                    id="sourceValidation"
                    value={ipSourceValidation}
                    names={capabilities?.values.source_validation ?? []}
                    labels={{
                      strict: t("modal.sourceValidationStrict"),
                      loose: t("modal.sourceValidationLoose"),
                      disable: t("modal.sourceValidationDisable"),
                    }}
                    onValueChange={setIpSourceValidation}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.trafficMirroring")}</h4>
                <div className="space-y-2">
                  <Label htmlFor="mirrorIngress">{t("modal.mirrorIngress")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="mirrorIngress"
                    value={mirrorIngress || "none"}
                    onValueChange={(v) => setMirrorIngress(v === "none" ? "" : v)}
                    interfaces={availableInterfaces}
                    noneOption={{ label: tc("none"), value: "none" }}
                    placeholder={tc("none")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mirrorEgress">{t("modal.mirrorEgress")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="mirrorEgress"
                    value={mirrorEgress || "none"}
                    onValueChange={(v) => setMirrorEgress(v === "none" ? "" : v)}
                    interfaces={availableInterfaces}
                    noneOption={{ label: tc("none"), value: "none" }}
                    placeholder={tc("none")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="redirect">{t("modal.redirectTo")}</Label>
                  <InterfaceSelect
                    disabled={loading}
                    id="redirect"
                    value={redirect || "none"}
                    onValueChange={(v) => setRedirect(v === "none" ? "" : v)}
                    interfaces={availableInterfaces}
                    noneOption={{ label: tc("none"), value: "none" }}
                    placeholder={tc("none")}
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : t("modal.configuring")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("modal.configureLoopback")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
