"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, KeyRound, RefreshCw } from "lucide-react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { tokenService } from "@/lib/api/tokens";
import { sessionService, type Instance, type Site } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import {
  TOKEN_EXPIRY_DAYS,
  TOKEN_NAME_MAX,
  emptyTokenDraft,
  tokenCreateRequest,
  tokenDraftProblem,
  type TokenAccessMode,
  type TokenDraft,
  type TokenExpiry,
} from "./token-form";

interface CreateTokenDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

const EXPIRY_LABELS = {
  "0": "createToken.expiryNever",
  "30": "createToken.expiry30",
  "90": "createToken.expiry90",
  "365": "createToken.expiry365",
} as const satisfies Record<TokenExpiry, string>;

const ACCESS_MODES = [
  { value: "all", label: "createToken.accessAll" },
  { value: "sites", label: "createToken.accessSites" },
  { value: "instances", label: "createToken.accessInstances" },
] as const satisfies readonly { value: TokenAccessMode; label: string }[];

/** The sites and instances a token can be limited to, with the request the answer is for. */
interface ScopeLoad {
  reload: number;
  sites: { site: Site; instances: Instance[] }[];
  error: string | null;
}

async function readScope(): Promise<ScopeLoad["sites"]> {
  const sites = await sessionService.listSites();
  const lists = await Promise.all(sites.map((site) => sessionService.listInstances(site.id)));
  return sites.map((site, index) => ({ site, instances: lists[index] }));
}

const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);

/** The panel mounts this dialog anew per open, so every open starts from an empty draft. */
export function CreateTokenDialog({ open, onOpenChange, onCreated }: CreateTokenDialogProps) {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<TokenDraft>(emptyTokenDraft);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // The sites and instances are read once a limited access mode is chosen, and again on a retry.
  const [scopeReload, setScopeReload] = useState(0);
  const [scope, setScope] = useState<ScopeLoad | null>(null);
  const limited = draft.accessMode !== "all";
  const scopeWanted = open && limited && (scope === null || scope.reload !== scopeReload);

  useEffect(() => {
    if (!scopeWanted) return;
    let stale = false;
    readScope()
      .then((sites) => {
        if (!stale) setScope({ reload: scopeReload, sites, error: null });
      })
      .catch((err: unknown) => {
        if (!stale) setScope({ reload: scopeReload, sites: [], error: answeredMessage(err, t("createToken.loadScopeFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [scopeWanted, scopeReload, t]);

  const patch = (fields: Partial<TokenDraft>) => setDraft((current) => ({ ...current, ...fields }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = tokenDraftProblem(draft);
    if (problem) {
      setError(t(problem, { max: TOKEN_NAME_MAX }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await tokenService.create(tokenCreateRequest(draft));
      setCreatedToken(result.token);
      onCreated();
    } catch (err) {
      setError(answeredMessage(err, t("createToken.createFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const copyToken = async () => {
    if (!createdToken || !(await copyText(createdToken))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Closing waits for a create in flight: its answer holds the only copy of the token. Once the
  // token is shown nothing runs, so that view always closes.
  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  // The shown token does not outlive the dialog. Cleared once the dialog has closed, so the
  // form does not flash back while it fades out.
  const forgetToken = () => {
    setCreatedToken(null);
    setCopied(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" onCloseAutoFocus={forgetToken}>
        {createdToken ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="h-5 w-5" />
                {t("createToken.createdTitle")}
              </DialogTitle>
              <DialogDescription>{t("createToken.createdDescription")}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm font-mono">{createdToken}</code>
              <Button type="button" variant="outline" size="icon" onClick={copyToken} aria-label={t("createToken.copyToken")}>
                {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t("createToken.done")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="h-5 w-5" />
                {t("createToken.title")}
              </DialogTitle>
              <DialogDescription>{t("createToken.description")}</DialogDescription>
            </DialogHeader>

            <fieldset disabled={submitting} className="min-w-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="token-name">{tc("name")}</Label>
                <Input
                  id="token-name"
                  placeholder={t("createToken.namePlaceholder")}
                  value={draft.name}
                  onChange={(event) => patch({ name: event.target.value })}
                  maxLength={TOKEN_NAME_MAX}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="token-expiry">{t("createToken.expiry")}</Label>
                <Select
                  value={draft.expiry}
                  onValueChange={(value) => patch({ expiry: value as TokenExpiry })}
                  disabled={submitting}
                >
                  <SelectTrigger id="token-expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TOKEN_EXPIRY_DAYS.map((days) => (
                      <SelectItem key={days} value={days}>
                        {t(EXPIRY_LABELS[days])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-start gap-2">
                <Checkbox
                  id="token-readonly"
                  checked={draft.readOnly}
                  onCheckedChange={(checked) => patch({ readOnly: checked === true })}
                  disabled={submitting}
                />
                <div className="grid gap-1 leading-none">
                  <Label htmlFor="token-readonly">{t("tokens.scopeReadOnly")}</Label>
                  <p className="text-xs text-muted-foreground">{t("createToken.readOnlyHint")}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p id="token-access-label" className="text-sm font-medium leading-none">
                  {t("tokens.colAccess")}
                </p>
                <RadioGroup
                  aria-labelledby="token-access-label"
                  value={draft.accessMode}
                  onValueChange={(value) => patch({ accessMode: value as TokenAccessMode })}
                  disabled={submitting}
                >
                  {ACCESS_MODES.map((mode) => (
                    <div key={mode.value} className="flex items-center gap-2">
                      <RadioGroupItem value={mode.value} id={`token-access-${mode.value}`} />
                      <Label htmlFor={`token-access-${mode.value}`} className="font-normal">
                        {t(mode.label)}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              {limited && (
                <div className="rounded-md border p-3">
                  {scope === null ? (
                    <p className="text-sm text-muted-foreground">{tc("loading")}</p>
                  ) : scope.error ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <FormErrorLine message={scope.error} />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setScopeReload((count) => count + 1)}
                        disabled={scope.reload !== scopeReload}
                      >
                        <RefreshCw className={scope.reload !== scopeReload ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                        {tc("retry")}
                      </Button>
                    </div>
                  ) : scope.sites.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("createToken.noSites")}</p>
                  ) : draft.accessMode === "sites" ? (
                    <div role="group" aria-label={t("createToken.accessSites")} className="space-y-2">
                      {scope.sites.map(({ site }) => (
                        <label key={site.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={draft.siteIds.includes(site.id)}
                            onCheckedChange={() => patch({ siteIds: toggled(draft.siteIds, site.id) })}
                            disabled={submitting}
                          />
                          {site.name}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {scope.sites.map(({ site, instances }) => (
                        <div key={site.id} role="group" aria-labelledby={`token-site-${site.id}`} className="space-y-1">
                          <p id={`token-site-${site.id}`} className="text-xs font-semibold text-muted-foreground">
                            {site.name}
                          </p>
                          {instances.map((instance) => (
                            <label key={instance.id} className="flex items-center gap-2 pl-2 text-sm">
                              <Checkbox
                                checked={draft.instanceIds.includes(instance.id)}
                                onCheckedChange={() => patch({ instanceIds: toggled(draft.instanceIds, instance.id) })}
                                disabled={submitting}
                              />
                              {instance.name}
                            </label>
                          ))}
                          {instances.length === 0 && (
                            <p className="pl-2 text-xs text-muted-foreground">{t("createToken.noInstancesInSite")}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <FormErrorLine message={error} />
            </fieldset>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? tc("creating") : t("createToken.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
