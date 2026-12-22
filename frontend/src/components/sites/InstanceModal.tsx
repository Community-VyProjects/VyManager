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
import { Loader2, Server } from "lucide-react";
import type { Instance, Site } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SSHKeySetup } from "@/components/monitoring/SSHKeySetup";
import { modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { type InstanceEditorTab } from "@/lib/query-tabs";
import { useSessionStore } from "@/store/session-store";
import {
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
  sshKeyGenerationBlock,
  submitInstanceCreate,
  submitInstanceUpdate,
  validateInstanceCreate,
  validateInstanceShared,
  type GeneratedApiKey,
  type InstanceDraft,
} from "./sites-form";
import { ApiCertificatePin } from "./ApiCertificatePin";
import { HttpWarning } from "./HttpWarning";
import { PrepareRouterBlock } from "./PrepareRouterBlock";

interface InstanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existing?: Instance | null;
  site?: Site | null;
  initialTab?: InstanceEditorTab;
}

/** Create or edit an instance. The draft is seeded when the dialog mounts: each caller mounts a new one per open. */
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
  const [error, setError] = useState<string | null>(null);
  const busy = loading || keyBusy;

  // A save or a key install in flight keeps the dialog open, so its failure is still shown.
  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };

  const patch = (fields: Partial<InstanceDraft>) => setDraft((d) => ({ ...d, ...fields }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const write = modalWriteKind(existing ? { name: existing.id } : null);
    const issue =
      (write.kind === "create" ? validateInstanceCreate(draft, site?.id) : validateInstanceShared(draft)) ??
      httpConfirmProblem(draft, httpConfirmed, existing);
    if (issue) {
      setError(t(`validation.${issue.problem}`, issue.params));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (write.kind === "update" && existing) {
        await submitInstanceUpdate(existing, draft);
      } else if (site) {
        await submitInstanceCreate(draft, site.id);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(
        answeredMessage(err, isEdit ? t("instanceModal.updateFailed") : t("instanceModal.createFailed")),
      );
    } finally {
      setLoading(false);
    }
  };

  const isAdmin = isEdit && isSystemAdministrator(session?.user);
  const keyGenerationBlock = existing
    ? sshKeyGenerationBlock({
        instanceId: existing.id,
        activeInstanceId,
        savedUsername: existing.ssh_username,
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
              <DialogTitle>{isEdit ? t("instanceModal.editTitle") : t("instanceModal.createTitle")}</DialogTitle>
              <DialogDescription>
                {isEdit
                  ? t("instanceModal.editDescription")
                  : site
                    ? t("instanceModal.createDescriptionToSite", { site: site.name })
                    : t("instanceModal.createDescription")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* `min-w-0`: a grid item and a fieldset start at min-content width, and the key setup's commands do not wrap. */}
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
                  <Label htmlFor="instance-description">{t("descriptionOptional")}</Label>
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
                      <span className="text-sm text-muted-foreground">{t("instanceModal.minutes")}</span>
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
                  {isEdit && <p className="text-sm font-medium">{t("instanceModal.updateCredentials")}</p>}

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
                    <Label htmlFor="instance-api-key" className={isEdit ? undefined : "required"}>
                      {isEdit ? t("instanceModal.newApiKey") : t("instanceModal.apiKey")}
                    </Label>
                    <Input
                      id="instance-api-key"
                      type="password"
                      autoComplete="new-password"
                      value={draft.apiKey}
                      onChange={(e) => patch({ apiKey: e.target.value })}
                      placeholder={isEdit ? t("instanceModal.apiKeyKeepPlaceholder") : undefined}
                      required={!isEdit}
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
                {isAdmin && existing && existing.protocol === "https" && !existing.verify_ssl && (
                  <div className="border-t pt-4 space-y-3">
                    <p className="text-sm font-medium">{t("apiCertificate.title")}</p>
                    <ApiCertificatePin key={existing.id} instanceId={existing.id} instanceName={existing.name} />
                  </div>
                )}
              </TabsContent>

              <TabsContent value="ssh" className="space-y-4 mt-4">
                <div className={isEdit ? "grid grid-cols-2 gap-4" : "space-y-4"}>
                  <div className="space-y-2">
                    <Label htmlFor="instance-ssh-username">{t("instanceModal.sshUsername")}</Label>
                    <Input
                      id="instance-ssh-username"
                      value={draft.sshUsername}
                      onChange={(e) => patch({ sshUsername: e.target.value })}
                      placeholder={tc("defaultPlaceholder", { value: "vyos" })}
                      // The key being installed goes to the saved username: it stays as it is meanwhile.
                      disabled={keyBusy}
                    />
                  </div>
                  <NumberField
                    id="instance-ssh-port"
                    label={t("instanceModal.sshPort")}
                    value={draft.sshPort}
                    onChange={(sshPort) => patch({ sshPort })}
                    range={INSTANCE_RANGES.port}
                  />
                </div>

                {isEdit && existing && !sessionPending && (
                  <div className="border-t pt-4 space-y-3">
                    <p className="text-sm font-medium">{t("instanceModal.sshKey")}</p>
                    {isAdmin ? (
                      <SSHKeySetup
                        key={existing.id}
                        instanceId={existing.id}
                        instanceName={existing.name}
                        sshUsername={existing.ssh_username}
                        generationBlocked={keyGenerationBlock && t(`instanceModal.${keyGenerationBlock}`)}
                        onBusyChange={setKeyBusy}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">{t("instanceModal.sshKeyAdminOnly")}</p>
                    )}
                  </div>
                )}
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
      </DialogContent>
    </Dialog>
  );
}
