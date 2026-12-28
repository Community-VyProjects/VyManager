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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import type { WebProxyAuthentication, WebProxyCapabilities } from "@/lib/api/webproxy";
import {
  WEBPROXY_RANGES,
  webProxyAuthDraft,
  webProxyAuthFromDraft,
  webProxyAuthProblem,
  webProxyAuthSecretProblem,
  type WebProxyAuthDraft,
  type WebProxyAuthNumberField,
} from "@/lib/api/webproxy-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  auth: WebProxyAuthentication;
  caps: WebProxyCapabilities;
  onSubmit: (auth: WebProxyAuthentication) => Promise<void>;
}

export function WebProxyAuthModal({ open, onOpenChange, auth, caps, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<WebProxyAuthDraft>(() => webProxyAuthDraft(auth));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<WebProxyAuthDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const methodLabels = Object.fromEntries(caps.options.auth_method.map((m) => [m, m.toUpperCase()]));
  const fieldLabels: Record<WebProxyAuthNumberField, string> = {
    children: t("content.helperProcesses"),
    credentialsTtl: t("auth.credentialsTtlMin"),
    port: tc("port"),
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = webProxyAuthProblem(draft);
    if (problem) {
      setError(tc("rangeError", { ...problem.values, field: fieldLabels[problem.field] }));
      return;
    }
    const mask = webProxyAuthSecretProblem(auth, draft);
    if (mask) {
      setError(tc(mask, { field: t("auth.bindPassword") }));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(webProxyAuthFromDraft(draft));
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("content.proxyAuthentication")}</DialogTitle>
          <DialogDescription>{t("auth.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="wp-method">{t("content.method")}</Label>
              <NamedListSelect
                id="wp-method"
                value={draft.method}
                names={caps.options.auth_method}
                labels={methodLabels}
                onValueChange={(method) => update({ method })}
                noneLabel={tc("notSet")}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wp-realm">{t("content.realm")}</Label>
              <Input id="wp-realm" value={draft.realm} onChange={(e) => update({ realm: e.target.value })} placeholder={t("auth.realmPlaceholder")} />
            </div>
            <NumberField
              id="wp-children"
              label={t("content.helperProcesses")}
              range={WEBPROXY_RANGES.authChildren}
              value={draft.children}
              onChange={(children) => update({ children })}
              mono
            />
            <NumberField
              id="wp-ttl"
              label={t("auth.credentialsTtlMin")}
              range={WEBPROXY_RANGES.authCredentialsTtl}
              value={draft.credentialsTtl}
              onChange={(credentialsTtl) => update({ credentialsTtl })}
              mono
            />
          </div>

          <div role="group" aria-labelledby="wp-ldap-heading" className="border-t pt-4">
            <p id="wp-ldap-heading" className="font-semibold text-sm mb-3">{t("auth.ldapSettings")}</p>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="wp-ldap-server">{tc("server")}</Label>
                <Input id="wp-ldap-server" value={draft.server} onChange={(e) => update({ server: e.target.value })} placeholder="ldap.example.com" className="font-mono" />
              </div>
              <NumberField
                id="wp-ldap-port"
                label={tc("port")}
                range={WEBPROXY_RANGES.ldapPort}
                value={draft.port}
                onChange={(port) => update({ port })}
                mono
              />
              <div className="space-y-2">
                <Label htmlFor="wp-ldap-version">{t("auth.protocolVersion")}</Label>
                <NamedListSelect
                  id="wp-ldap-version"
                  value={draft.version}
                  names={caps.options.ldap_version}
                  onValueChange={(version) => update({ version })}
                  noneLabel={t("content.withDefault", { value: "3" })}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wp-ldap-userattr">{t("auth.usernameAttribute")}</Label>
                <Input id="wp-ldap-userattr" value={draft.usernameAttribute} onChange={(e) => update({ usernameAttribute: e.target.value })} placeholder="cn" className="font-mono" />
              </div>
              <div className="space-y-2 col-span-2">
                {/* eslint-disable-next-line vymanager/no-untranslated-text -- LDAP terms */}
                <Label htmlFor="wp-ldap-basedn">Base DN</Label>
                <Input id="wp-ldap-basedn" value={draft.baseDn} onChange={(e) => update({ baseDn: e.target.value })} placeholder="dc=example,dc=com" className="font-mono" />
              </div>
              <div className="space-y-2 col-span-2">
                {/* eslint-disable-next-line vymanager/no-untranslated-text -- LDAP terms */}
                <Label htmlFor="wp-ldap-binddn">Bind DN</Label>
                <Input id="wp-ldap-binddn" value={draft.bindDn} onChange={(e) => update({ bindDn: e.target.value })} placeholder="cn=admin,dc=example,dc=com" className="font-mono" />
              </div>
              <div className="space-y-2 col-span-2">
                <Label htmlFor="wp-ldap-pass">{t("auth.bindPassword")}</Label>
                <SecretInput
                  id="wp-ldap-pass"
                  value={draft.password}
                  onChange={(e) => update({ password: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2 col-span-2">
                <Label htmlFor="wp-ldap-filter">{t("auth.filterExpression")}</Label>
                <Input id="wp-ldap-filter" value={draft.filterExpression} onChange={(e) => update({ filterExpression: e.target.value })} placeholder="(uid=%s)" className="font-mono" />
              </div>
            </div>
            <div className="flex items-center gap-6 mt-4">
              <div className="flex items-center gap-2">
                <Checkbox id="wp-ldap-ssl" checked={draft.useSsl} onCheckedChange={(c) => update({ useSsl: c === true })} />
                <Label htmlFor="wp-ldap-ssl" className="cursor-pointer">{t("content.useSslTls")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="wp-ldap-persist"
                  checked={draft.persistentConnection}
                  onCheckedChange={(c) => update({ persistentConnection: c === true })}
                />
                <Label htmlFor="wp-ldap-persist" className="cursor-pointer">{t("auth.persistentConnection")}</Label>
              </div>
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : t("auth.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
