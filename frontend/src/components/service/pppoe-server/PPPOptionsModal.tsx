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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoEPppOptions } from "@/lib/api/pppoe-server";
import {
  CALLING_SID,
  pppOptionsProblem,
  type PPPoEPppOptionsDraft,
} from "@/lib/api/pppoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The lab takes four colon-separated decimal digit groups for both interface ids. */
const INTERFACE_ID_EXAMPLE = "1:2:3:4";

interface PPPOptionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  current: PPPoEPppOptions;
  capabilities: PPPoECapabilities;
}

/** Labels for the `ppp-options mppe` values; the page's PPP option rows read the same map. */
export function mppeModeLabels(
  t: (key: "pppOptions.mppeRequire" | "pppOptions.mppePrefer" | "deny") => string,
): Record<string, string> {
  return {
    require: t("pppOptions.mppeRequire"),
    prefer: t("pppOptions.mppePrefer"),
    deny: t("deny"),
  };
}

/** Mounted with a fresh key on every open, so the fields start from the options on screen. */
export function PPPOptionsModal({ open, onOpenChange, onSuccess, current, capabilities }: PPPOptionsModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const rangeLabels = {
    minMtuRange: t("pppOptions.minMtu"),
    mruRange: t("pppOptions.mru"),
    interfaceCacheRange: t("pppOptions.interfaceCache"),
  };
  // The optional peer-id secret loads as the mask: the mask keeps it, blank deletes it.
  const [draft, setDraft] = useState<PPPoEPppOptionsDraft>(() => ({
    ipv4: current.ipv4 || "",
    ipv6: current.ipv6 || "",
    mppe: current.mppe || "",
    disable_ccp: current.disable_ccp,
    interface_cache: current.interface_cache || "",
    min_mtu: current.min_mtu || "",
    mru: current.mru || "",
    lcp_echo_failure: current.lcp_echo_failure || "",
    lcp_echo_interval: current.lcp_echo_interval || "",
    lcp_echo_timeout: current.lcp_echo_timeout || "",
    ipv6_interface_id: current.ipv6_interface_id || "",
    ipv6_peer_interface_id: current.ipv6_peer_interface_id || "",
    ipv6_peer_interface_id_secret: current.ipv6_peer_interface_id_secret || "",
    ipv6_accept_peer_interface_id: current.ipv6_accept_peer_interface_id,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const values = capabilities.values;
  const secretSupported = capabilities.features.ipv6_peer_interface_id_secret;
  const showSecret = secretSupported && draft.ipv6_peer_interface_id.trim() === CALLING_SID;
  const mppeLabels = mppeModeLabels(t);
  // The LCP echo leaves are `numeric --positive`: a lower bound and no upper one.
  const atLeast = t("pppOptions.atLeastPlaceholder", { min: capabilities.ranges.lcp_echo.min });
  const update = (patch: Partial<PPPoEPppOptionsDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = pppOptionsProblem(current, draft, capabilities.ranges, secretSupported, {
      interfaceId: values.ipv6_interface_id_keywords,
      peerInterfaceId: values.ipv6_peer_interface_id_keywords,
    });
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: t("pppOptions.peerInterfaceIdSecret") })
        : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
        : t(`pppOptions.${issue.problem}`, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.updatePPPOptions(current, draft, secretSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("pppOptions.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("pppOptions.title")}
          </DialogTitle>
          <DialogDescription>{t("pppOptions.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <h4 className="text-sm font-medium">{t("pppOptions.ipNegotiation")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-ppp-ipv4">{t("pppOptions.ipv4")}</Label>
              <NamedListSelect
                id="pppoe-ppp-ipv4"
                value={draft.ipv4}
                names={values.ppp_negotiation_modes}
                onValueChange={(ipv4) => update({ ipv4 })}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pppoe-ppp-ipv6">{t("pppOptions.ipv6")}</Label>
              <NamedListSelect
                id="pppoe-ppp-ipv6"
                value={draft.ipv6}
                names={values.ppp_negotiation_modes}
                onValueChange={(ipv6) => update({ ipv6 })}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("pppOptions.encryption")}</h4>
          <div className="space-y-2">
            <Label htmlFor="pppoe-ppp-mppe">{t("pppOptions.mppe")}</Label>
            <NamedListSelect
              id="pppoe-ppp-mppe"
              value={draft.mppe}
              names={values.mppe_modes}
              labels={mppeLabels}
              onValueChange={(mppe) => update({ mppe })}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="disable-ccp" checked={draft.disable_ccp} onCheckedChange={(v) => update({ disable_ccp: !!v })} />
            <Label htmlFor="disable-ccp" className="cursor-pointer">{t("pppOptions.disableCcp")}</Label>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("pppOptions.mtuMru")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="pppoe-ppp-min-mtu"
              label={t("pppOptions.minMtu")}
              value={draft.min_mtu}
              onChange={(min_mtu) => update({ min_mtu })}
              range={capabilities.ranges.ppp_min_mtu}
            />
            <NumberField
              id="pppoe-ppp-mru"
              label={t("pppOptions.mru")}
              value={draft.mru}
              onChange={(mru) => update({ mru })}
              range={capabilities.ranges.ppp_mru}
            />
            <NumberField
              id="pppoe-ppp-cache"
              label={t("pppOptions.interfaceCache")}
              value={draft.interface_cache}
              onChange={(interface_cache) => update({ interface_cache })}
              range={capabilities.ranges.interface_cache}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("pppOptions.lcpEchoKeepalive")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="pppoe-lcp-failure"
              label={t("pppOptions.failure")}
              value={draft.lcp_echo_failure}
              onChange={(lcp_echo_failure) => update({ lcp_echo_failure })}
              range={null}
              placeholder={atLeast}
            />
            <NumberField
              id="pppoe-lcp-interval"
              label={t("pppOptions.interval")}
              value={draft.lcp_echo_interval}
              onChange={(lcp_echo_interval) => update({ lcp_echo_interval })}
              range={null}
              placeholder={atLeast}
            />
            <NumberField
              id="pppoe-lcp-timeout"
              label={t("timeout")}
              value={draft.lcp_echo_timeout}
              onChange={(lcp_echo_timeout) => update({ lcp_echo_timeout })}
              range={null}
              placeholder={atLeast}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("pppOptions.ipv6InterfaceIds")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-ipv6-intf-id">{t("pppOptions.interfaceId")}</Label>
              <Input
                id="pppoe-ipv6-intf-id"
                list="pppoe-ipv6-intf-id-keywords"
                value={draft.ipv6_interface_id}
                onChange={(e) => update({ ipv6_interface_id: e.target.value })}
                placeholder={t("examplePlaceholder", { example: INTERFACE_ID_EXAMPLE })}
              />
              <datalist id="pppoe-ipv6-intf-id-keywords">
                {values.ipv6_interface_id_keywords.map((k) => <option key={k} value={k} />)}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pppoe-ipv6-peer-id">{t("pppOptions.peerInterfaceId")}</Label>
              <Input
                id="pppoe-ipv6-peer-id"
                list="pppoe-ipv6-peer-id-keywords"
                value={draft.ipv6_peer_interface_id}
                onChange={(e) => update({ ipv6_peer_interface_id: e.target.value })}
                placeholder={t("examplePlaceholder", { example: INTERFACE_ID_EXAMPLE })}
              />
              <datalist id="pppoe-ipv6-peer-id-keywords">
                {values.ipv6_peer_interface_id_keywords.map((k) => <option key={k} value={k} />)}
              </datalist>
            </div>
          </div>
          {showSecret && (
            <div className="space-y-2">
              <Label htmlFor="pppoe-ipv6-peer-secret">{t("pppOptions.peerInterfaceIdSecret")}</Label>
              <SecretInput
                id="pppoe-ipv6-peer-secret"
                value={draft.ipv6_peer_interface_id_secret}
                onChange={(e) => update({ ipv6_peer_interface_id_secret: e.target.value })}
              />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Checkbox
              id="accept-peer-id"
              checked={draft.ipv6_accept_peer_interface_id}
              onCheckedChange={(v) => update({ ipv6_accept_peer_interface_id: !!v })}
            />
            <Label htmlFor="accept-peer-id" className="cursor-pointer">{t("pppOptions.acceptPeerInterfaceId")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
