"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { oauthConfigService, type OAuthProviderConfig, type WellKnownProvider } from "@/lib/api/oauth";
import { answeredMessage } from "@/lib/api-error";
import { CallbackUrlBox } from "./CallbackUrlBox";
import {
  discoveryExample,
  providerCreateInput,
  providerDraftFrom,
  providerDraftProblem,
  providerUpdateInput,
  type ProviderDraft,
} from "./authentication-form";

interface ProviderConfigFormProps {
  provider: WellKnownProvider;
  /** The stored provider to edit, or null to add one. The form is mounted once it is known. */
  existing: OAuthProviderConfig | null;
  onSaved: () => void;
  onCancel: () => void;
  /** Reported when a save starts and when it ends, so the dialog does not close meanwhile. */
  onBusyChange: (busy: boolean) => void;
}

/** The fields of one OAuth provider, for the Add dialog and the Edit dialog. */
export function ProviderConfigForm({ provider, existing, onSaved, onCancel, onBusyChange }: ProviderConfigFormProps) {
  const t = useTranslations("authentication");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<ProviderDraft>(() => providerDraftFrom(provider, existing));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editing = existing !== null;
  const example = discoveryExample(provider.providerId);
  const requiresManualEndpoints = provider.requiresManualEndpoints ?? false;
  const patch = (fields: Partial<ProviderDraft>) => setDraft((current) => ({ ...current, ...fields }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = providerDraftProblem(provider, draft, editing);
    if (problem) {
      setError(t(problem));
      return;
    }
    setSaving(true);
    onBusyChange(true);
    setError(null);
    try {
      if (existing) {
        await oauthConfigService.updateProvider(provider.providerId, providerUpdateInput(provider, existing, draft));
      } else {
        await oauthConfigService.saveProvider(providerCreateInput(provider, draft));
      }
    } catch (err) {
      setError(answeredMessage(err, t("form.saveProviderFailed")));
      return;
    } finally {
      setSaving(false);
      onBusyChange(false);
    }
    onSaved();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        {/* The callback URL has to be registered at the provider first. */}
        <CallbackUrlBox providerId={provider.providerId} />

        <FormErrorLine message={error} />

        <div className="space-y-1.5">
          <Label htmlFor="provider-display-name">{t("form.displayName")}</Label>
          <Input
            id="provider-display-name"
            value={draft.displayName}
            onChange={(event) => patch({ displayName: event.target.value })}
            placeholder={provider.displayName}
          />
          <p className="text-xs text-muted-foreground">{t("form.displayNameHint")}</p>
        </div>

        {/* A provider without a fixed discovery document: its URL is typed. */}
        {example !== null && (
          <div className="space-y-1.5">
            <Label htmlFor="provider-discovery-url">{t("form.discoveryUrl")}</Label>
            <Input
              id="provider-discovery-url"
              value={draft.discoveryUrl}
              onChange={(event) => patch({ discoveryUrl: event.target.value })}
              placeholder={example}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="provider-client-id">{t("form.clientId")}</Label>
          <Input
            id="provider-client-id"
            value={draft.clientId}
            onChange={(event) => patch({ clientId: event.target.value })}
            autoComplete="off"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="provider-client-secret">
            {t("form.clientSecret")}
            {editing && <span className="text-muted-foreground font-normal ml-1">{t("form.keepExisting")}</span>}
          </Label>
          <div className="relative">
            <Input
              id="provider-client-secret"
              type={showSecret ? "text" : "password"}
              value={draft.clientSecret}
              onChange={(event) => patch({ clientSecret: event.target.value })}
              placeholder={editing ? "••••••••" : undefined}
              autoComplete="new-password"
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowSecret((shown) => !shown)}
              aria-label={showSecret ? t("form.hideSecret") : t("form.showSecret")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="provider-scopes">{t("form.scopes")}</Label>
          <Input
            id="provider-scopes"
            value={draft.scopes}
            onChange={(event) => patch({ scopes: event.target.value })}
            placeholder={provider.defaultScopes}
          />
          <p className="text-xs text-muted-foreground">{t("form.scopesHint")}</p>
        </div>

        {/* A provider with fixed endpoints: they can be overridden. */}
        {example === null && (
          <div className="border border-border rounded-lg">
            <button
              type="button"
              onClick={() => setShowAdvanced((shown) => !shown)}
              aria-expanded={showAdvanced}
              className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <span>{t("form.advanced")}</span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showAdvanced && (
              <div className="px-4 pb-4 space-y-3 border-t border-border pt-3">
                {requiresManualEndpoints ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="provider-authorization-url">{t("form.authorizationUrl")}</Label>
                      <Input
                        id="provider-authorization-url"
                        value={draft.authorizationUrl}
                        onChange={(event) => patch({ authorizationUrl: event.target.value })}
                        placeholder={provider.authorizationUrl}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="provider-token-url">{t("form.tokenUrl")}</Label>
                      <Input
                        id="provider-token-url"
                        value={draft.tokenUrl}
                        onChange={(event) => patch({ tokenUrl: event.target.value })}
                        placeholder={provider.tokenUrl}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="provider-user-info-url">{t("form.userInfoUrl")}</Label>
                      <Input
                        id="provider-user-info-url"
                        value={draft.userInfoUrl}
                        onChange={(event) => patch({ userInfoUrl: event.target.value })}
                        placeholder={provider.userInfoUrl}
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="provider-discovery-url">{t("form.discoveryUrl")}</Label>
                    <Input
                      id="provider-discovery-url"
                      value={draft.discoveryUrl}
                      onChange={(event) => patch({ discoveryUrl: event.target.value })}
                      placeholder={provider.discoveryUrl}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {saving ? tc("saving") : editing ? t("form.update") : t("form.saveProvider")}
        </Button>
      </DialogFooter>
    </form>
  );
}
