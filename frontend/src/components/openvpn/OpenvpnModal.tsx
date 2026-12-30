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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";
import { openvpnService, type OpenvpnCapabilities, type OpenvpnInterface } from "@/lib/api/openvpn";
import {
  OPENVPN_PROBLEM_TAB,
  applyOpenvpnPatch,
  openvpnForm,
  openvpnProblem,
  openvpnShows,
  type OpenvpnForm,
  type OpenvpnPatch,
  type OpenvpnTab,
} from "@/lib/api/openvpn-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";
import { OpenvpnBasicFields } from "./OpenvpnBasicFields";
import { useOpenvpnProblemText } from "./OpenvpnFieldControls";
import { OpenvpnIpFields, OpenvpnMirrorFields } from "./OpenvpnIpFields";
import { OpenvpnAuthFields, OpenvpnNetworkFields } from "./OpenvpnNetworkFields";
import { OpenvpnEncryptionFields, OpenvpnTlsFields } from "./OpenvpnSecurityFields";
import { OpenvpnServerFields } from "./OpenvpnServerFields";

const PICKS = ["pki"] as const;

const TABS: OpenvpnTab[] = ["basic", "network", "encryption", "tls", "server", "auth", "ip", "mirror"];

interface OpenvpnModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: OpenvpnCapabilities | null;
  /** Names of the configured OpenVPN interfaces. */
  existingNames: string[];
  existing?: OpenvpnInterface | null;
}

/** The page passes a `key` that changes per open, so the form is seeded from props here. */
export function OpenvpnModal({
  open,
  onOpenChange,
  onSuccess,
  capabilities,
  existingNames,
  existing,
}: OpenvpnModalProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  // The words every interface dialog shares.
  const te = useTranslations("ethernet");
  const problemText = useOpenvpnProblemText();
  const isEdit = !!existing;
  const original = existing ?? null;

  const [form, setForm] = useState<OpenvpnForm>(() => openvpnForm(original, existingNames));
  const [tab, setTab] = useState<OpenvpnTab>("basic");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open);

  const lockedName = lockedIdentity(existing, (i) => i.name, form.name);
  const shows = openvpnShows(form, capabilities);
  // A tab the mode leaves empty is disabled; the view falls back to Basic while it is.
  const tabDisabled = (value: OpenvpnTab) =>
    (value === "server" && !shows.server) || (value === "auth" && !shows.authentication);
  const shownTab = tabDisabled(tab) ? "basic" : tab;

  const update = (patch: OpenvpnPatch) => {
    setError(null);
    setForm((f) => applyOpenvpnPatch(f, patch));
  };

  /** Tabs every interface dialog has carry the shared names. */
  const tabLabel = (value: OpenvpnTab): string => {
    if (value === "basic" || value === "ip") return te(`modal.tabs.${value}`);
    if (value === "server") return tc("server");
    return t(`tabs.${value}`);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = openvpnProblem(original, form, capabilities, { existingNames });
    if (issue) {
      setTab(OPENVPN_PROBLEM_TAB[issue.problem]);
      setError(problemText(issue));
      return;
    }
    const write = modalWriteKind(existing);
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws, so the dialog stays open with the device error.
      if (write.kind === "update" && original) await openvpnService.updateInterface(original, form, capabilities);
      else await openvpnService.createInterface(form, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "errors.updateFailed" : "errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const fields = { form, update, capabilities, pki, disabled: loading };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{isEdit ? t("modal.editTitle") : t("modal.createTitle")}</DialogTitle>
            <DialogDescription>
              {isEdit
                ? t.rich("modal.editDescription", {
                    name: existing.name,
                    code: (chunks) => (
                      <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">{chunks}</code>
                    ),
                  })
                : t("modal.createDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-2">
            <FormErrorLine message={pkiError} />
          </div>

          <Tabs value={shownTab} onValueChange={(value) => setTab(value as OpenvpnTab)} className="mt-2">
            <TabsList className="grid w-full grid-cols-8">
              {TABS.map((value) => (
                <TabsTrigger key={value} value={value} disabled={tabDisabled(value)}>
                  {tabLabel(value)}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="basic" className="space-y-4 mt-4">
              <OpenvpnBasicFields {...fields} name={lockedName} />
            </TabsContent>
            <TabsContent value="network" className="space-y-4 mt-4">
              <OpenvpnNetworkFields {...fields} />
            </TabsContent>
            <TabsContent value="encryption" className="space-y-4 mt-4">
              <OpenvpnEncryptionFields {...fields} />
            </TabsContent>
            <TabsContent value="tls" className="space-y-4 mt-4">
              <OpenvpnTlsFields {...fields} />
            </TabsContent>
            <TabsContent value="server" className="space-y-4 mt-4">
              <OpenvpnServerFields {...fields} />
            </TabsContent>
            <TabsContent value="auth" className="space-y-4 mt-4">
              <OpenvpnAuthFields {...fields} />
            </TabsContent>
            <TabsContent value="ip" className="space-y-4 mt-4">
              <OpenvpnIpFields {...fields} />
            </TabsContent>
            <TabsContent value="mirror" className="space-y-4 mt-4">
              <OpenvpnMirrorFields {...fields} ownName={lockedName.value.trim()} />
            </TabsContent>
          </Tabs>

          <div className="mt-4 empty:hidden">
            <FormErrorLine message={error} />
          </div>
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
