"use client";

import { useState, type FormEvent } from "react";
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
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { wwanService, type WwanCapabilities, type WwanInterface } from "@/lib/api/wwan";
import {
  isOwnProblem,
  wwanDefault,
  wwanForm,
  wwanProblem,
  wwanSubCapabilities,
  type WwanForm,
  type WwanProblem,
} from "@/lib/api/wwan-save-ops";
import { NO_DRAFTS, withDrafts, type SubDrafts, type SubForm } from "@/lib/api/ethernet-save-ops";
import { MASKED_SECRET } from "@/lib/api/authentication-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import {
  AddressField,
  CheckField,
  DhcpFields,
  IpFields,
  MirrorFields,
  TextField,
  useEthernetProblemText,
} from "@/components/network/EthernetSubInterfaceFields";

type WwanTab = "connection" | "basic" | "ip" | "dhcp" | "advanced";

interface WwanModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The interface was saved: the page reloads the config. */
  onSuccess: () => void;
  capabilities: WwanCapabilities | null;
  /** The names of the other configured WWAN interfaces. */
  others: string[];
  /** The interface being edited; null to create one. */
  existing: WwanInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props once. */
export function WwanModal({ open, onOpenChange, onSuccess, capabilities, others, existing }: WwanModalProps) {
  const t = useTranslations("wwan");
  const te = useTranslations("ethernet");
  const tg = useTranslations("geneve");
  const ti = useTranslations("interfaces");
  const tp = useTranslations("pppoe");
  const tc = useTranslations("common");
  const sharedProblemText = useEthernetProblemText();

  // The interface as loaded when the dialog opened: the form and the save diff start from it.
  const [original] = useState<WwanInterface | null>(existing ?? null);
  const isEdit = !!original;
  const [form, setForm] = useState<WwanForm>(() => wwanForm(original));
  const [drafts, setDrafts] = useState<SubDrafts>(NO_DRAFTS);
  const [tab, setTab] = useState<WwanTab>("connection");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sub = wwanSubCapabilities(capabilities);

  const lockedName = lockedIdentity(original, (i) => i.name, form.name);
  // An interface cannot mirror or redirect to itself, nor delegate a prefix to itself.
  const ownName = lockedName.value.trim();

  const update = (patch: Partial<WwanForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateSub = (patch: Partial<SubForm>) => setForm((f) => ({ ...f, ...patch }));
  const updateDrafts = (patch: Partial<SubDrafts>) => setDrafts((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const problemText = (p: WwanProblem) => {
    if (!isOwnProblem(p)) return sharedProblemText(p);
    // The username and password texts are the ones the PPPoE dialog shows.
    if (p.source === "authentication") return tp(`modal.errors.${p.key}`, p.values);
    // The MTU rule and its text are the ones the GENEVE dialog has.
    if (p.source === "mtu") return tg(`modal.errors.${p.key}`, p.values);
    if (p.key === "nameRequired") return tc("interfaceNameRequired");
    if (p.key === "alreadyConfigured") return tc("alreadyConfigured", { name: p.values?.name ?? "" });
    return t(`validation.${p.key}`);
  };

  /** The tab holding the field a save problem names; unloaded capabilities belong to no tab. */
  const problemTab = (p: WwanProblem): WwanTab => {
    if (p.key === "capabilitiesMissing") return tab;
    return p.area === "eapol" ? "basic" : p.area;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const issue = wwanProblem(original, saved, capabilities, others);
    if (issue) {
      setTab(problemTab(issue));
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(original);
    setLoading(true);
    setError(null);
    try {
      await wwanService.saveInterface(write.kind === "update" ? original : null, saved, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, isEdit ? te("modal.editFailed") : te("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const defaultMtu = wwanDefault(capabilities, "mtu");
  const defaultPdLength = wwanDefault(capabilities, "dhcpv6_pd_length");
  /** The device default as the placeholder; the served range until capabilities load. */
  const defaultText = (value: string) => (value ? tp("modal.defaultPlaceholder", { value }) : undefined);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{original ? t("edit.title", { name: original.name }) : ti("create.wwanInterface")}</DialogTitle>
            <DialogDescription>{isEdit ? t("edit.description") : t("create.description")}</DialogDescription>
          </DialogHeader>

          <div className="mt-4">
            <FormErrorLine message={error} />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as WwanTab)} className="mt-2">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="connection">{t("tabs.connection")}</TabsTrigger>
              <TabsTrigger value="basic">{te("modal.tabs.basic")}</TabsTrigger>
              <TabsTrigger value="ip">{te("modal.tabs.ip")}</TabsTrigger>
              <TabsTrigger value="dhcp">{te("modal.tabs.dhcp")}</TabsTrigger>
              <TabsTrigger value="advanced">{te("modal.tabs.advanced")}</TabsTrigger>
            </TabsList>

            <TabsContent value="connection" className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="wwan-name">
                    {te("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}
                  </Label>
                  <Input
                    id="wwan-name"
                    value={lockedName.value}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="wwan0"
                    disabled={lockedName.disabled || loading}
                    className={lockedName.disabled ? "bg-muted font-mono" : "font-mono"}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="wwan-apn">
                    APN <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="wwan-apn"
                    value={form.apn}
                    onChange={(e) => update({ apn: e.target.value })}
                    placeholder="internet"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="wwan-username">{tc("username")}</Label>
                  <Input
                    id="wwan-username"
                    value={form.username}
                    onChange={(e) => update({ username: e.target.value })}
                    autoComplete="off"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="wwan-password">{tc("password")}</Label>
                  <Input
                    id="wwan-password"
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onFocus={(e) => {
                      // Typing or pasting over the mask replaces it.
                      if (e.target.value === MASKED_SECRET) e.target.select();
                    }}
                    onChange={(e) => update({ password: e.target.value })}
                    disabled={loading}
                  />
                </div>
              </div>
              <CheckField
                id="wwan-connect-on-demand"
                label={tp("routing.connectOnDemand")}
                checked={form.connect_on_demand}
                onChange={(connect_on_demand) => update({ connect_on_demand })}
                disabled={loading}
              />
            </TabsContent>

            <TabsContent value="basic" className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="wwan-description">{tc("description")}</Label>
                  <Input
                    id="wwan-description"
                    value={form.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder={tc("optionalDescription")}
                    disabled={loading}
                  />
                </div>
                <div className="col-span-2">
                  <AddressField
                    idPrefix="wwan"
                    form={form}
                    onChange={updateSub}
                    caps={sub}
                    disabled={loading}
                    drafts={drafts}
                    onDraftsChange={updateDrafts}
                  />
                </div>
                <TextField
                  id="wwan-mtu"
                  label="MTU"
                  value={form.mtu}
                  onChange={(mtu) => update({ mtu })}
                  range={capabilities?.ranges.mtu}
                  placeholder={defaultText(defaultMtu)}
                  disabled={loading}
                />
                <div className="space-y-2">
                  <Label htmlFor="wwan-vrf">{tc("vrf")}</Label>
                  <VrfSelect id="wwan-vrf" value={form.vrf} onValueChange={(vrf) => update({ vrf })} disabled={loading} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <CheckField
                  id="wwan-disable"
                  label={te("fields.disable")}
                  checked={form.disable}
                  onChange={(disable) => update({ disable })}
                  disabled={loading}
                />
                <CheckField
                  id="wwan-disable-link-detect"
                  label={te("fields.disableLinkDetect")}
                  checked={form.disable_link_detect}
                  onChange={(disable_link_detect) => update({ disable_link_detect })}
                  disabled={loading}
                />
              </div>
            </TabsContent>

            <TabsContent value="ip" className="mt-4">
              <IpFields
                idPrefix="wwan"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateDrafts}
              />
            </TabsContent>

            <TabsContent value="dhcp" className="mt-4">
              <DhcpFields
                idPrefix="wwan"
                form={form}
                onChange={updateSub}
                caps={sub}
                disabled={loading}
                drafts={drafts}
                onDraftsChange={updateDrafts}
                storedPd={wwanForm(original).dhcpv6_options.pd}
                ownName={ownName}
                pdLengthPlaceholder={defaultText(defaultPdLength)}
              />
            </TabsContent>

            <TabsContent value="advanced" className="mt-4">
              <MirrorFields idPrefix="wwan" form={form} onChange={updateSub} disabled={loading} ownName={ownName} />
            </TabsContent>
          </Tabs>

          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEdit ? tc("saving") : tc("creating")}
                </>
              ) : isEdit ? (
                tc("saveChanges")
              ) : (
                te("modal.createInterface")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
