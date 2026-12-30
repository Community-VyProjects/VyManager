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
import { l2tpService, L2TPCapabilities, L2TPPPPOptions } from "@/lib/api/l2tp";
import {
  CALLING_SID,
  pppOptionsProblem,
  type L2TPPppOptionsDraft,
} from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

/** The lab takes four colon-separated decimal digit groups for both interface ids. */
const INTERFACE_ID_EXAMPLE = "1:2:3:4";

interface PPPOptionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  currentOptions: L2TPPPPOptions;
  capabilities: L2TPCapabilities;
}

/** Labels for the `ppp-options mppe` values; the page's PPP option rows read the same map. */
export function mppeModeLabels(
  t: (key: "ppp.mppeRequire" | "ppp.mppePrefer" | "ppp.mppeDeny") => string,
): Record<string, string> {
  return {
    require: t("ppp.mppeRequire"),
    prefer: t("ppp.mppePrefer"),
    deny: t("ppp.mppeDeny"),
  };
}

/** Mounted with a fresh key on every open, so the fields start from the options on screen. */
export function PPPOptionsModal({ open, onOpenChange, onSuccess, currentOptions, capabilities }: PPPOptionsModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const rangeLabels = {
    minMtuRange: t("ppp.minMtu"),
    mruRange: t("ppp.mru"),
    interfaceCacheRange: t("ppp.interfaceCache"),
  };
  // The optional peer-id secret loads as the mask: the mask keeps it, blank deletes it.
  const [draft, setDraft] = useState<L2TPPppOptionsDraft>(() => ({
    ipv4: currentOptions.ipv4 || "",
    ipv6: currentOptions.ipv6 || "",
    mppe: currentOptions.mppe || "",
    disable_ccp: currentOptions.disable_ccp,
    interface_cache: currentOptions.interface_cache || "",
    min_mtu: currentOptions.min_mtu || "",
    mru: currentOptions.mru || "",
    lcp_echo_failure: currentOptions.lcp_echo_failure || "",
    lcp_echo_interval: currentOptions.lcp_echo_interval || "",
    lcp_echo_timeout: currentOptions.lcp_echo_timeout || "",
    ipv6_interface_id: currentOptions.ipv6_interface_id || "",
    ipv6_peer_interface_id: currentOptions.ipv6_peer_interface_id || "",
    ipv6_peer_interface_id_secret: currentOptions.ipv6_peer_interface_id_secret || "",
    ipv6_accept_peer_interface_id: currentOptions.ipv6_accept_peer_interface_id,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const values = capabilities.values;
  const secretSupported = capabilities.features.ipv6_peer_interface_id_secret;
  const showSecret = secretSupported && draft.ipv6_peer_interface_id.trim() === CALLING_SID;
  const mppeLabels = mppeModeLabels(t);
  // The LCP echo leaves are `numeric --positive`: a lower bound and no upper one.
  const atLeast = t("ppp.atLeastPlaceholder", { min: capabilities.ranges.lcp_echo.min });
  const update = (patch: Partial<L2TPPppOptionsDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = pppOptionsProblem(currentOptions, draft, capabilities.ranges, secretSupported, {
      interfaceId: values.ipv6_interface_id_keywords,
      peerInterfaceId: values.ipv6_peer_interface_id_keywords,
    });
    if (issue) {
      const { problem, params } = issue;
      setError(
        isSecretMaskProblem(problem) ? tc(problem, { field: t("ppp.peerInterfaceIdSecret") })
          : isFieldRange(rangeLabels, problem) ? tc("rangeError", { field: rangeLabels[problem], ...params })
          : t(`ppp.${problem}`, params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.updatePPPOptions(currentOptions, draft, secretSupported);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("ppp.updateFailed")));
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
            {t("ppp.title")}
          </DialogTitle>
          <DialogDescription>{t("ppp.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-ppp-ipv4">{t("ppp.ipv4Mode")}</Label>
              <NamedListSelect
                id="l2tp-ppp-ipv4"
                value={draft.ipv4}
                names={values.ppp_negotiation_modes}
                onValueChange={(ipv4) => update({ ipv4 })}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-ppp-ipv6">{t("ppp.ipv6Mode")}</Label>
              <NamedListSelect
                id="l2tp-ppp-ipv6"
                value={draft.ipv6}
                names={values.ppp_negotiation_modes}
                onValueChange={(ipv6) => update({ ipv6 })}
                noneLabel={tc("default")}
                disabled={loading}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-ppp-mppe">{t("ppp.mppe")}</Label>
            <NamedListSelect
              id="l2tp-ppp-mppe"
              value={draft.mppe}
              names={values.mppe_modes}
              labels={mppeLabels}
              onValueChange={(mppe) => update({ mppe })}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-disable-ccp" checked={draft.disable_ccp} onCheckedChange={(v) => update({ disable_ccp: !!v })} />
            <Label htmlFor="l2tp-disable-ccp" className="cursor-pointer">{t("ppp.disableCcp")}</Label>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("ppp.lcpEcho")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="l2tp-lcp-failure"
              label={t("ppp.failure")}
              value={draft.lcp_echo_failure}
              onChange={(lcp_echo_failure) => update({ lcp_echo_failure })}
              range={null}
              placeholder={atLeast}
            />
            <NumberField
              id="l2tp-lcp-interval"
              label={t("ppp.interval")}
              value={draft.lcp_echo_interval}
              onChange={(lcp_echo_interval) => update({ lcp_echo_interval })}
              range={null}
              placeholder={atLeast}
            />
            <NumberField
              id="l2tp-lcp-timeout"
              label={t("timeout")}
              value={draft.lcp_echo_timeout}
              onChange={(lcp_echo_timeout) => update({ lcp_echo_timeout })}
              range={null}
              placeholder={atLeast}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("ppp.mtuMru")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="l2tp-ppp-min-mtu"
              label={t("ppp.minMtu")}
              value={draft.min_mtu}
              onChange={(min_mtu) => update({ min_mtu })}
              range={capabilities.ranges.ppp_min_mtu}
            />
            <NumberField
              id="l2tp-ppp-mru"
              label={t("ppp.mru")}
              value={draft.mru}
              onChange={(mru) => update({ mru })}
              range={capabilities.ranges.ppp_mru}
            />
            <NumberField
              id="l2tp-ppp-cache"
              label={t("ppp.interfaceCache")}
              value={draft.interface_cache}
              onChange={(interface_cache) => update({ interface_cache })}
              range={capabilities.ranges.interface_cache}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("ppp.ipv6InterfaceIds")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipv6-intf-id">{t("ppp.interfaceId")}</Label>
              <Input
                id="l2tp-ipv6-intf-id"
                list="l2tp-ipv6-intf-id-keywords"
                value={draft.ipv6_interface_id}
                onChange={(e) => update({ ipv6_interface_id: e.target.value })}
                placeholder={t("examplePlaceholder", { example: INTERFACE_ID_EXAMPLE })}
              />
              <datalist id="l2tp-ipv6-intf-id-keywords">
                {values.ipv6_interface_id_keywords.map((k) => <option key={k} value={k} />)}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipv6-peer-id">{t("ppp.peerInterfaceId")}</Label>
              <Input
                id="l2tp-ipv6-peer-id"
                list="l2tp-ipv6-peer-id-keywords"
                value={draft.ipv6_peer_interface_id}
                onChange={(e) => update({ ipv6_peer_interface_id: e.target.value })}
                placeholder={t("examplePlaceholder", { example: INTERFACE_ID_EXAMPLE })}
              />
              <datalist id="l2tp-ipv6-peer-id-keywords">
                {values.ipv6_peer_interface_id_keywords.map((k) => <option key={k} value={k} />)}
              </datalist>
            </div>
          </div>
          {showSecret && (
            <div className="space-y-2">
              <Label htmlFor="l2tp-ipv6-peer-secret">{t("ppp.peerInterfaceIdSecret")}</Label>
              <SecretInput
                id="l2tp-ipv6-peer-secret"
                value={draft.ipv6_peer_interface_id_secret}
                onChange={(e) => update({ ipv6_peer_interface_id_secret: e.target.value })}
              />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Checkbox
              id="l2tp-accept-peer-id"
              checked={draft.ipv6_accept_peer_interface_id}
              onCheckedChange={(v) => update({ ipv6_accept_peer_interface_id: !!v })}
            />
            <Label htmlFor="l2tp-accept-peer-id" className="cursor-pointer">{t("ppp.acceptPeerInterfaceId")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
