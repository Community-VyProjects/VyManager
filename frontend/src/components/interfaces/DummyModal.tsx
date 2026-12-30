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
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Box, Loader2 } from "lucide-react";
import { dummyService, type DummyInterface, type DummyCapabilities } from "@/lib/api/dummy";
import {
  NO_DRAFTS,
  dummyForm,
  dummyProblem,
  dummySupports,
  withDrafts,
  type DummyDrafts,
  type DummyForm,
  type DummyProblem,
  type DummyProblemKey,
} from "@/lib/api/dummy-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "@/lib/validators/description";
import { isMirrorProblem } from "@/lib/mirror-redirect";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";

type DummyTab = "basic" | "addresses" | "advanced";

/** The tab holding the field a save problem names. */
const PROBLEM_TAB: Record<DummyProblemKey, DummyTab> = {
  capabilitiesMissing: "basic",
  nameRequired: "basic",
  namePattern: "basic",
  nameExists: "basic",
  descriptionQuote: "basic",
  descriptionTooLong: "basic",
  descriptionMultiline: "basic",
  mtuRange: "basic",
  bridgeMemberVrf: "basic",
  addressInvalid: "addresses",
  eui64Invalid: "addresses",
  bridgeMemberAddress: "addresses",
  macInvalid: "advanced",
  mirrorSelf: "advanced",
  mirrorWithRedirect: "advanced",
};

interface DummyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: DummyCapabilities | null;
  /** The other configured dummy interfaces (all of them on create). */
  others: DummyInterface[];
  /** True when the edited interface is a bridge member (false on create). */
  bridgeMember: boolean;
  /** Configured network namespaces, the values `netns` may take. */
  netnsNames: string[];
  existing?: DummyInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function DummyModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  others,
  bridgeMember,
  netnsNames,
  existing,
}: DummyModalProps) {
  const t = useTranslations("dummy");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<DummyForm>(() => dummyForm(original, others.map((i) => i.name)));
  const [drafts, setDrafts] = useState<DummyDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<DummyTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  // An interface cannot mirror to itself.
  const ownName = lockedName.value.trim();
  const notSelf = (iface: { name: string }) => iface.name !== ownName;

  const update = (patch: Partial<DummyForm>) => setForm((f) => ({ ...f, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  // An empty name reuses the shared common message.
  const problemText = (p: DummyProblem) => {
    if (isDescriptionProblem(p.problem) || isMirrorProblem(p.problem)) return tc(p.problem, p.params);
    if (p.problem === "nameRequired") return tc("interfaceNameRequired");
    if (p.problem === "capabilitiesMissing") return tc("capabilitiesMissing");
    if (p.problem === "mtuRange") return tc("rangeError", { field: "MTU", ...p.params });
    return t(`modal.errors.${p.problem}`, p.params);
  };

  const handleSubmit = async () => {
    const saved = withDrafts(form, drafts);
    const issue = dummyProblem(original, saved, capabilities, { others, bridgeMember });
    if (issue) {
      setTab(PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      if (write.kind === "update" && original) await dummyService.updateInterface(original, saved, capabilities);
      else await dummyService.createInterface(saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "modal.errors.updateFailed" : "modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const mtuRange = capabilities?.ranges.mtu;
  const hasMac = dummySupports(capabilities, "mac");
  const hasNetns = dummySupports(capabilities, "netns");
  const none = { label: tc("none"), value: "" };

  const checkField = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Box className="h-5 w-5" />
            {isEdit ? t("modal.editTitle") : t("modal.createTitle")}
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
              t("modal.createDescription")
            )}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as DummyTab)} className="mt-2">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="basic">{t("modal.tabs.basic")}</TabsTrigger>
            <TabsTrigger value="addresses">{t("modal.tabs.addresses")}</TabsTrigger>
            <TabsTrigger value="advanced">{t("modal.tabs.advanced")}</TabsTrigger>
          </TabsList>

          {/* Basic Tab */}
          <TabsContent value="basic" className="space-y-4 mt-4">
            <div className="space-y-2">
              <Label htmlFor="dummy-name">{t("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
              <Input
                id="dummy-name"
                value={lockedName.value}
                onChange={(e) => update({ name: e.target.value })}
                placeholder="dum0"
                disabled={lockedName.disabled}
                className={lockedName.disabled ? "bg-muted" : undefined}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dummy-description">{tc("description")}</Label>
              <Input
                id="dummy-description"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                placeholder={tc("optionalDescription")}
                maxLength={DESCRIPTION_MAX_BYTES}
              />
            </div>

            <NumberField
              id="dummy-mtu"
              label="MTU"
              value={form.mtu}
              onChange={(mtu) => update({ mtu })}
              range={mtuRange}
            />

            <div className="space-y-2">
              <Label htmlFor="dummy-vrf">VRF</Label>
              <VrfSelect id="dummy-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} />
            </div>

            {checkField("dummy-disable", t("modal.disableInterface"), form.disable, (disable) => update({ disable }))}
          </TabsContent>

          {/* Addresses Tab */}
          <TabsContent value="addresses" className="space-y-4 mt-4">
            <MultiValueInput
              id="dummy-addresses"
              label={t("modal.ipAddresses")}
              values={form.addresses}
              onChange={(addresses) => update({ addresses })}
              draft={drafts.addresses}
              onDraftChange={(addresses) => setDrafts((d) => ({ ...d, addresses }))}
              placeholder="10.0.0.1/32"
              removeLabel={(value) => tc("removeValue", { value })}
            />

            <MultiValueInput
              id="dummy-eui64"
              label={t("modal.eui64Prefixes")}
              values={form.ipv6_address_eui64}
              onChange={(ipv6_address_eui64) => update({ ipv6_address_eui64 })}
              draft={drafts.ipv6_address_eui64}
              onDraftChange={(ipv6_address_eui64) => setDrafts((d) => ({ ...d, ipv6_address_eui64 }))}
              placeholder="2001:db8::/64"
              removeLabel={(value) => tc("removeValue", { value })}
            />

            {checkField(
              "dummy-noDefaultLinkLocal",
              t("modal.noDefaultLinkLocal"),
              form.ipv6_address_no_default_link_local,
              (ipv6_address_no_default_link_local) => update({ ipv6_address_no_default_link_local }),
            )}
          </TabsContent>

          {/* Advanced Tab */}
          <TabsContent value="advanced" className="space-y-4 mt-4">
            {/* IP Settings */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground">{t("modal.ipSettings")}</h4>
              {checkField(
                "dummy-ipDisableForwarding",
                t("modal.disableIpv4Forwarding"),
                form.ip_disable_forwarding,
                (ip_disable_forwarding) => update({ ip_disable_forwarding }),
              )}
              <div className="space-y-2">
                <Label htmlFor="dummy-sourceValidation">{t("modal.sourceValidation")}</Label>
                <NamedListSelect
                  id="dummy-sourceValidation"
                  value={form.ip_source_validation}
                  names={capabilities?.values.source_validation ?? []}
                  onValueChange={(ip_source_validation) => update({ ip_source_validation })}
                />
              </div>
            </div>

            {/* IPv6 Settings */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground">{t("modal.ipv6Settings")}</h4>
              {checkField(
                "dummy-ipv6DisableForwarding",
                t("modal.disableIpv6Forwarding"),
                form.ipv6_disable_forwarding,
                (ipv6_disable_forwarding) => update({ ipv6_disable_forwarding }),
              )}
            </div>

            {/* Traffic Mirroring */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground">{t("modal.trafficMirroring")}</h4>
              <div className="space-y-2">
                <Label htmlFor="dummy-mirrorIngress">{t("modal.mirrorIngress")}</Label>
                <InterfaceSelect
                  id="dummy-mirrorIngress"
                  value={form.mirror_ingress}
                  onValueChange={(mirror_ingress) => update({ mirror_ingress })}
                  filter={notSelf}
                  noneOption={none}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dummy-mirrorEgress">{t("modal.mirrorEgress")}</Label>
                <InterfaceSelect
                  id="dummy-mirrorEgress"
                  value={form.mirror_egress}
                  onValueChange={(mirror_egress) => update({ mirror_egress })}
                  filter={notSelf}
                  noneOption={none}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dummy-redirect">{t("modal.redirectTo")}</Label>
                <InterfaceSelect
                  id="dummy-redirect"
                  value={form.redirect}
                  onValueChange={(redirect) => update({ redirect })}
                  noneOption={none}
                />
              </div>
            </div>

            {/* Hardware (1.5 only) */}
            {(hasMac || hasNetns) && (
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-foreground">{t("modal.hardware")}</h4>
                {hasMac && (
                  <div className="space-y-2">
                    <Label htmlFor="dummy-mac">{t("modal.macAddress")}</Label>
                    <Input
                      id="dummy-mac"
                      value={form.mac}
                      onChange={(e) => update({ mac: e.target.value })}
                      placeholder="00:11:22:33:44:55"
                      className="font-mono"
                    />
                  </div>
                )}
                {hasNetns && (
                  <div className="space-y-2">
                    <Label htmlFor="dummy-netns">{t("modal.networkNamespace")}</Label>
                    <NamedListSelect
                      id="dummy-netns"
                      value={form.netns}
                      names={netnsNames}
                      onValueChange={(netns) => update({ netns })}
                    />
                  </div>
                )}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <FormErrorLine message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : tc("creating")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("modal.createInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
