"use client";

import { useCallback, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, ChevronRight, Loader2, Server } from "lucide-react";
import type { Instance, Site } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SSHKeySetup } from "@/components/monitoring/SSHKeySetup";
import { modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { type InstanceEditorTab } from "@/lib/query-tabs";
import { useSessionStore } from "@/store/session-store";
import {
  apiKeyNeeded,
  commitConfirmSupported,
  draftCommitConfirmEnabled,
  emptyInstanceDraft,
  generateApiKey,
  INSTANCE_RANGES,
  instanceDraftFrom,
  isSystemAdministrator,
  httpConfirmProblem,
  httpConfirmedFor,
  httpConfirmedHostAfter,
  httpConfirmRequired,
  httpWarningShown,
  setupFieldsUnsaved,
  sshKeyGenerationBlock,
  submitInstanceCreate,
  submitInstanceUpdate,
  validateInstanceCreate,
  validateInstanceUpdate,
  type GeneratedApiKey,
  type InstanceDraft,
} from "./sites-form";
import { ApiCertificatePin } from "./ApiCertificatePin";
import { HttpWarning } from "./HttpWarning";
import { PrepareRouterBlock } from "./PrepareRouterBlock";
import { RouterAccessPanel } from "./RouterAccessPanel";
import { sshUserKind, type SshRow } from "./router-access";
import { useSitesProblemText } from "./useSitesProblemText";
import { OptionalText } from "@/components/ui/optional-text";

interface InstanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existing?: Instance | null;
  site?: Site | null;
  initialTab?: InstanceEditorTab;
}

/**
 * Create or edit an instance. The draft is seeded when the dialog mounts: each caller mounts a new
 * one per open. Once an instance is created the dialog goes on to its router's setup.
 */
export function InstanceModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  site,
  initialTab = "basic",
}: InstanceModalProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const problemText = useSitesProblemText();
  const { data: session, isPending: sessionPending } = useSession();
  const activeInstanceId = useSessionStore((state) => state.activeSession?.instance_id);
  const isEdit = modalIsEdit(existing);
  // A new instance starts with a generated API key, shown in the commands of "Prepare the router".
  const [generated, setGenerated] = useState<GeneratedApiKey | null>(() => (existing ? null : generateApiKey()));
  const [draft, setDraft] = useState<InstanceDraft>(() =>
    existing ? instanceDraftFrom(existing) : { ...emptyInstanceDraft(), apiKey: generated?.key ?? "" },
  );
  // The host the plain-HTTP warning was confirmed for: another host asks again.
  const [httpConfirmedHost, setHttpConfirmedHost] = useState<string | null>(null);
  const httpConfirmed = httpConfirmedFor(httpConfirmedHost, draft);
  const [loading, setLoading] = useState(false);
  // The SSH key setup is generating, installing or deleting a key.
  const [keyBusy, setKeyBusy] = useState(false);
  // The router's setup is committing its changes or trying the SSH login.
  const [routerBusy, setRouterBusy] = useState(false);
  // The router's setup is reading a plan, whose answer replaces the SSH fields below.
  const [routerReading, setRouterReading] = useState(false);
  // The router's setup ran: it may have changed the instance's SSH fields.
  const [routerChanged, setRouterChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = loading || keyBusy || routerBusy;
  // The instance this dialog created: its router's setup is shown in place of the form.
  const [added, setAdded] = useState<Instance | null>(null);
  // The SSH fields the router's setup changes, as they are now: the setup writes them while the dialog is open.
  const [sshRow, setSshRow] = useState<SshRow>(() => ({
    ssh_username: existing?.ssh_username,
    ssh_key_configured: existing?.ssh_key_configured ?? false,
  }));
  // The row the dialog edits and saves against.
  const current = existing ? { ...existing, ...sshRow } : null;
  const userKind = sshUserKind(sshRow);
  // The setup runs only while the username typed is the saved one, and the field is locked while a plan is
  // read, so taking the row's loses nothing typed.
  const takeSshRow = useCallback((row: SshRow) => {
    setSshRow(row);
    setDraft((d) => ({ ...d, sshUsername: row.ssh_username ?? "" }));
  }, []);
  // The manual key setup marked, generated or deleted a key: the caller's list shows that too, however the
  // dialog is closed.
  const markKeyConfigured = (configured: boolean) => {
    if (configured !== sshRow.ssh_key_configured) setRouterChanged(true);
    setSshRow((row) => ({ ...row, ssh_key_configured: configured }));
  };
  // The SSH username and the manual key setup: open for an instance that has an SSH user or key of its own.
  const [advancedOpen, setAdvancedOpen] = useState(
    () => userKind === "custom" || (userKind === "unset" && sshRow.ssh_key_configured),
  );

  // A save, a key install or a router setup in flight keeps the dialog open, so its failure is still shown.
  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    // Read again only now: the caller's list is not re-read under the dialog that edits a row of it.
    if (!next && routerChanged) onSuccess();
    onOpenChange(next);
  };

  const patch = (fields: Partial<InstanceDraft>) => setDraft((d) => ({ ...d, ...fields }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const write = modalWriteKind(existing ? { name: existing.id } : null);
    const issue =
      (existing ? validateInstanceUpdate(existing, draft) : validateInstanceCreate(draft, site?.id)) ??
      httpConfirmProblem(draft, httpConfirmed, existing);
    if (issue) {
      setError(problemText(issue));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let created: Instance | null = null;
      if (write.kind === "update" && current) {
        await submitInstanceUpdate(current, draft);
      } else if (site) {
        created = await submitInstanceCreate(draft, site.id);
      }
      onSuccess();
      // Only a System Administrator gets this far: the create route refuses anyone else, as the setup's routes
      // do. They refuse an inactive instance as well, so one created inactive has no setup step.
      if (created?.is_active) setAdded(created);
      else onOpenChange(false);
    } catch (err) {
      setError(
        answeredMessage(err, isEdit ? t("instanceModal.updateFailed") : t("instanceModal.createFailed")),
      );
    } finally {
      setLoading(false);
    }
  };

  const apiKeyRequired = !existing || apiKeyNeeded(existing, draft);
  const isAdmin = isEdit && isSystemAdministrator(session?.user);
  // The manual key setup is on screen: not for the managed user, whose key the router's setup installed.
  const keySetupShown = advancedOpen && userKind !== "managed";
  const keyGenerationBlock = existing
    ? sshKeyGenerationBlock({
        instanceId: existing.id,
        activeInstanceId,
        savedUsername: sshRow.ssh_username,
        draftUsername: draft.sshUsername,
      })
    : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-primary/10 p-2">
              <Server className="h-5 w-5 text-primary" />
            </div>
            <div>
              <DialogTitle>
                {added
                  ? t("routerAccess.title")
                  : isEdit
                    ? t("instanceModal.editTitle")
                    : t("instanceModal.createTitle")}
              </DialogTitle>
              <DialogDescription>
                {added
                  ? t("routerAccess.addedDescription", { name: added.name })
                  : isEdit
                    ? t("instanceModal.editDescription")
                    : site
                      ? t("instanceModal.createDescriptionToSite", { site: site.name })
                      : t("instanceModal.createDescription")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {added ? (
          <RouterAccessPanel
            instanceId={added.id}
            instanceName={added.name}
            onChanged={() => setRouterChanged(true)}
            onBusyChange={setRouterBusy}
            onClose={() => handleOpenChange(false)}
          />
        ) : (
          // `min-w-0`: a grid item and a fieldset start at min-content width, and the key setup's commands do not wrap.
          <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
            <fieldset disabled={loading} className="min-w-0">
              <Tabs defaultValue={initialTab} className="w-full">
                {/* A tab change unmounts the panel left: none while a save or a key change runs. */}
                <TabsList className="grid w-full grid-cols-3">
                  <TabsTrigger value="basic" disabled={busy}>{t("instanceModal.tabBasic")}</TabsTrigger>
                  <TabsTrigger value="connection" disabled={busy}>{t("instanceModal.tabConnection")}</TabsTrigger>
                  <TabsTrigger value="ssh" disabled={busy}>{t("instanceModal.tabSsh")}</TabsTrigger>
                </TabsList>

                <TabsContent value="basic" className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="instance-name" className="required">
                      {t("instanceModal.nameLabel")}
                    </Label>
                    <Input
                      id="instance-name"
                      value={draft.name}
                      onChange={(e) => patch({ name: e.target.value })}
                      placeholder={t("instanceModal.namePlaceholder")}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="instance-description"><OptionalText label={tc("description")} /></Label>
                    <Textarea
                      id="instance-description"
                      value={draft.description}
                      onChange={(e) => patch({ description: e.target.value })}
                      rows={2}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="instance-vyos-version">{t("instanceModal.vyosVersion")}</Label>
                    <Select
                      value={draft.vyosVersion}
                      onValueChange={(value) => patch({ vyosVersion: value })}
                      disabled={loading}
                    >
                      <SelectTrigger id="instance-vyos-version">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1.4">VyOS 1.4</SelectItem>
                        <SelectItem value="1.5">VyOS 1.5</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="instance-is-active"
                      checked={draft.isActive}
                      onCheckedChange={(checked) => patch({ isActive: checked as boolean })}
                      disabled={loading}
                    />
                    <Label htmlFor="instance-is-active" className="cursor-pointer">
                      {t("instanceModal.isActive")}
                    </Label>
                  </div>

                  <div className="space-y-3 rounded-lg border p-3">
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="instance-commit-confirm"
                        checked={draftCommitConfirmEnabled(draft)}
                        onCheckedChange={(checked) =>
                          patch({ commitConfirmEnabled: checked as boolean })
                        }
                        disabled={loading || !commitConfirmSupported(draft.vyosVersion)}
                      />
                      <div>
                        <Label htmlFor="instance-commit-confirm" className="cursor-pointer">
                          {t("instanceModal.commitConfirmEnable")}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {!commitConfirmSupported(draft.vyosVersion)
                            ? t("instanceModal.commitConfirmUnsupported")
                            : t("instanceModal.commitConfirmHint")}
                        </p>
                      </div>
                    </div>
                    {draftCommitConfirmEnabled(draft) && (
                      <div className="flex items-center gap-3 pl-6">
                        <NumberField
                          id="instance-commit-confirm-minutes"
                          label={t("instanceModal.confirmWindow")}
                          value={draft.commitConfirmMinutes}
                          onChange={(commitConfirmMinutes) => patch({ commitConfirmMinutes })}
                          range={INSTANCE_RANGES.commitConfirmMinutes}
                          className="flex items-center gap-3"
                          labelClassName="whitespace-nowrap text-sm"
                          inputClassName="w-20"
                        />
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="connection" className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="instance-host" className="required">
                      {t("host")}
                    </Label>
                    <Input
                      id="instance-host"
                      value={draft.host}
                      onChange={(e) => patch({ host: e.target.value })}
                      placeholder={t("instanceModal.hostPlaceholder")}
                      required
                    />
                  </div>

                  <NumberField
                    id="instance-port"
                    label={t("instanceModal.apiPort")}
                    value={draft.port}
                    onChange={(port) => patch({ port })}
                    range={INSTANCE_RANGES.port}
                  />

                  <div className={isEdit ? "rounded-lg border border-border bg-muted/50 p-4 space-y-3" : "space-y-4"}>
                    {isEdit && (
                      <p className="text-sm font-medium">
                        {apiKeyRequired ? (
                          t("instanceModal.updateCredentials")
                        ) : (
                          <OptionalText label={t("instanceModal.updateCredentials")} />
                        )}
                      </p>
                    )}

                    <div className="space-y-2">
                      <Label htmlFor="instance-protocol">{t("instanceModal.protocol")}</Label>
                      <Select
                        value={draft.protocol}
                        onValueChange={(value) => patch({ protocol: value })}
                        disabled={loading}
                      >
                        <SelectTrigger id="instance-protocol">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="https">HTTPS</SelectItem>
                          <SelectItem value="http">HTTP</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {httpWarningShown(draft) && (
                      <HttpWarning
                        confirmRequired={httpConfirmRequired(draft, existing)}
                        confirmed={httpConfirmed}
                        onConfirmedChange={(ticked) => setHttpConfirmedHost(httpConfirmedHostAfter(ticked, draft))}
                        disabled={loading}
                      />
                    )}

                    <div className="space-y-2">
                      <Label htmlFor="instance-api-key" className={apiKeyRequired ? "required" : undefined}>
                        {apiKeyRequired ? t("instanceModal.apiKey") : t("instanceModal.newApiKey")}
                      </Label>
                      <Input
                        id="instance-api-key"
                        type="password"
                        autoComplete="new-password"
                        value={draft.apiKey}
                        onChange={(e) => patch({ apiKey: e.target.value })}
                        placeholder={apiKeyRequired ? undefined : t("instanceModal.apiKeyKeepPlaceholder")}
                        required={apiKeyRequired}
                      />
                    </div>

                    {!isEdit && (
                      <PrepareRouterBlock
                        vyosVersion={draft.vyosVersion}
                        apiKey={draft.apiKey}
                        generated={generated}
                        onGenerate={(next) => {
                          setGenerated(next);
                          patch({ apiKey: next.key });
                        }}
                      />
                    )}

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="instance-verify-ssl"
                        checked={draft.verifySsl}
                        onCheckedChange={(checked) => patch({ verifySsl: checked as boolean })}
                        disabled={loading}
                      />
                      <Label htmlFor="instance-verify-ssl" className="cursor-pointer">
                        {t("instanceModal.verifySsl")}
                      </Label>
                    </div>
                  </div>

                  <NumberField
                    id="instance-timeout"
                    label={t("instanceModal.timeout")}
                    value={draft.timeout}
                    onChange={(timeout) => patch({ timeout })}
                    range={INSTANCE_RANGES.timeout}
                  />

                  {/* Pinned only where no CA vouches for the certificate: HTTPS with "Verify SSL" off, as saved. */}
                  {isAdmin && existing && current && existing.protocol === "https" && !existing.verify_ssl && (
                    <div className="border-t pt-4 space-y-3">
                      <p className="text-sm font-medium">{t("apiCertificate.title")}</p>
                      <ApiCertificatePin
                        key={existing.id}
                        instanceId={existing.id}
                        instanceName={existing.name}
                        setupBlocked={
                          setupFieldsUnsaved(current, draft)
                            ? t("routerAccess.saveFirst")
                            : existing.is_active
                              ? null
                              : t("routerAccess.activateFirst")
                        }
                      />
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="ssh" className="space-y-4 mt-4">
                  <NumberField
                    id="instance-ssh-port"
                    label={t("instanceModal.sshPort")}
                    value={draft.sshPort}
                    onChange={(sshPort) => patch({ sshPort })}
                    range={INSTANCE_RANGES.port}
                  />

                  {isAdmin && current && !sessionPending && (
                    // One change at a time: the router's setup waits for a key change, and the key setup below for it.
                    <fieldset disabled={keyBusy} className="min-w-0 border-t pt-4 space-y-3">
                      <p className="text-sm font-medium">{t("routerAccess.title")}</p>
                      <RouterAccessPanel
                        key={current.id}
                        instanceId={current.id}
                        instanceName={current.name}
                        saved={sshRow}
                        onRowChange={takeSshRow}
                        blocked={setupFieldsUnsaved(current, draft) ? t("routerAccess.saveFirst") : null}
                        inactive={!current.is_active}
                        keySetupShown={keySetupShown}
                        onReadingChange={setRouterReading}
                        onChanged={() => setRouterChanged(true)}
                        onBusyChange={setRouterBusy}
                      />
                    </fieldset>
                  )}

                  <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen} className="border-t pt-2">
                    {/* Closing it unmounts the key setup: not while a change runs. */}
                    <CollapsibleTrigger asChild>
                      <Button type="button" variant="ghost" size="sm" className="px-1" disabled={busy}>
                        {advancedOpen ? <ChevronDown className="h-4 w-4 mr-1" /> : <ChevronRight className="h-4 w-4 mr-1" />}
                        {t("instanceModal.advanced")}
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent asChild>
                      <fieldset disabled={routerBusy} className="min-w-0 space-y-4 pt-2">
                        <div className="space-y-2">
                          <Label htmlFor="instance-ssh-username">{t("instanceModal.sshUsername")}</Label>
                          <Input
                            id="instance-ssh-username"
                            value={draft.sshUsername}
                            onChange={(e) => patch({ sshUsername: e.target.value })}
                            // The key being installed goes to the saved username: it stays as it is meanwhile. So it
                            // does while a plan is read, whose answer replaces it. The managed user's name changes
                            // only once its key is removed from the router.
                            disabled={keyBusy || routerReading || userKind === "managed"}
                          />
                        </div>

                        {/* Not for the managed user: a key generated here would replace the one the router's setup installed. */}
                        {isEdit && existing && !sessionPending && keySetupShown && (
                          <div className="border-t pt-4 space-y-3">
                            <p className="text-sm font-medium">{t("instanceModal.sshKey")}</p>
                            {isAdmin ? (
                              <SSHKeySetup
                                key={existing.id}
                                instanceId={existing.id}
                                instanceName={existing.name}
                                sshUsername={sshRow.ssh_username}
                                generationBlocked={keyGenerationBlock && t(`instanceModal.${keyGenerationBlock}`)}
                                onBusyChange={setKeyBusy}
                                onStatusChange={markKeyConfigured}
                              />
                            ) : (
                              <p className="text-sm text-muted-foreground">{t("instanceModal.sshKeyAdminOnly")}</p>
                            )}
                          </div>
                        )}
                      </fieldset>
                    </CollapsibleContent>
                  </Collapsible>
                </TabsContent>
              </Tabs>
            </fieldset>

            <FormErrorLine message={error} />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={busy}
              >
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {isEdit ? tc("saving") : tc("creating")}
                  </>
                ) : isEdit ? (
                  tc("saveChanges")
                ) : (
                  t("instanceModal.createButton")
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
