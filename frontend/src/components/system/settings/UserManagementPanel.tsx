"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Plus, Trash2, UserPlus, Edit2 } from "lucide-react";
import {
  leafText,
  systemSettingsService,
  type LoginSettingsValues,
  type LoginSshKey,
  type LoginUser,
  type OperatorGroup,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { UserModal } from "./UserModal";
import { SshKeyModal } from "./SshKeyModal";
import { OperatorGroupModal } from "./OperatorGroupModal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { failedSaveMessage } from "./save-results";
import { LOGIN_TIMEOUT_BOUNDS, MAX_LOGIN_SESSION_BOUNDS } from "./login-form";
import { rangeProblem } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

/** What a page-level confirm removes. */
type Removal =
  | { kind: "user"; username: string }
  | { kind: "key"; username: string; keyName: string }
  | { kind: "group"; name: string };

function loginSettingsValues(config: SystemConfig): LoginSettingsValues {
  return {
    timeout: leafText(config.login.timeout),
    maxSessions: leafText(config.max_login_session),
    preBanner: config.login.banners.pre_login ?? "",
    postBanner: config.login.banners.post_login ?? "",
  };
}

export function UserManagementPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const { toast } = useToast();

  // Modals get a fresh key per open so their fields seed from props.
  const [modalKey, setModalKey] = useState(0);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<LoginUser | null>(null);
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [sshTarget, setSshTarget] = useState<{ user: LoginUser; key: LoginSshKey | null } | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<OperatorGroup | null>(null);

  // Page-level removal confirm; the subject outlives close so the text does not flip.
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removalOpen, setRemovalOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);

  // Login settings (draft saved by Save)
  const [editingLogin, setEditingLogin] = useState(false);
  const [loginDraft, setLoginDraft] = useState<LoginSettingsValues>(() => loginSettingsValues(config));
  const [loginSaving, setLoginSaving] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const supportsOperatorGroups = capabilities.login.supports_operator_group;
  const groups = config.login.operator_groups;

  const openUserModal = (user: LoginUser | null) => {
    setEditingUser(user);
    setModalKey((k) => k + 1);
    setUserModalOpen(true);
  };

  const openSshModal = (user: LoginUser, key: LoginSshKey | null) => {
    setSshTarget({ user, key });
    setModalKey((k) => k + 1);
    setSshModalOpen(true);
  };

  const openGroupModal = (group: OperatorGroup | null) => {
    setEditingGroup(group);
    setModalKey((k) => k + 1);
    setGroupModalOpen(true);
  };

  const askRemoval = (next: Removal) => {
    setRemoval(next);
    setRemovalError(null);
    setRemovalOpen(true);
  };

  const handleRemove = async () => {
    const staged = beginSave();
    if (!removal) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      const result =
        removal.kind === "user"
          ? await systemSettingsService.deleteUser(removal.username)
          : removal.kind === "key"
            ? await systemSettingsService.deleteSshKey(removal.username, removal.keyName)
            : await systemSettingsService.deleteOperatorGroup(removal.name);
      const fallback =
        removal.kind === "user"
          ? t("users.deleteUserFailed")
          : removal.kind === "key"
            ? t("users.deleteKeyFailed")
            : t("operatorGroups.deleteFailed");
      const refused = failedSaveMessage(result, fallback);
      if (refused) {
        setRemovalError(refused);
        return;
      }
      const done =
        removal.kind === "user"
          ? t("users.userDeleted")
          : removal.kind === "key"
            ? t("users.keyRemoved")
            : t("operatorGroups.deleted");
      if (staged()) toast.staged(done);
      setRemovalOpen(false);
      onRefresh();
    } catch (err) {
      setRemovalError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setRemoving(false);
    }
  };

  const startEditingLogin = () => {
    setLoginDraft(loginSettingsValues(config));
    setLoginError(null);
    setEditingLogin(true);
  };

  const handleSaveLoginSettings = async () => {
    const staged = beginSave();
    setLoginError(null);
    const out = rangeProblem<"sessionTimeout" | "maxLoginSessions">([
      ["sessionTimeout", loginDraft.timeout, LOGIN_TIMEOUT_BOUNDS],
      ["maxLoginSessions", loginDraft.maxSessions, MAX_LOGIN_SESSION_BOUNDS],
    ]);
    if (out) {
      setLoginError(tc("rangeError", { field: t(`users.${out.field}`), min: out.min, max: out.max }));
      return;
    }
    setLoginSaving(true);
    try {
      const result = await systemSettingsService.saveLoginSettings(loginSettingsValues(config), loginDraft);
      const refused = failedSaveMessage(result, t("users.saveLoginFailed"));
      if (refused) {
        setLoginError(refused);
        return;
      }
      if (staged()) toast.staged(t("users.loginSaved"));
      setEditingLogin(false);
      onRefresh();
    } catch (err) {
      setLoginError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setLoginSaving(false);
    }
  };

  const notSet = <span className="text-muted-foreground">{tc("notSet")}</span>;

  const removalTitle =
    removal?.kind === "user"
      ? t("users.deleteUserTitle")
      : removal?.kind === "key"
        ? t("users.removeKeyTitle")
        : t("operatorGroups.deleteTitle");
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;
  const removalDescription =
    removal?.kind === "user"
      ? t.rich("users.deleteUserConfirm", { name: removal.username, strong })
      : removal?.kind === "key"
        ? t.rich("users.removeKeyConfirm", { key: removal.keyName, user: removal.username, strong })
        : t.rich("operatorGroups.deleteConfirm", { name: removal?.kind === "group" ? removal.name : "", strong });

  return (
    <div className="space-y-6">
      {/* Users */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("users.title")}</CardTitle>
              <CardDescription>{t("users.description")}</CardDescription>
            </div>
            {!isReadOnly && (
              <Button size="sm" onClick={() => openUserModal(null)}>
                <UserPlus className="h-4 w-4 mr-2" />
                {tc("addUser")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("username")}</TableHead>
                <TableHead>{t("users.fullName")}</TableHead>
                <TableHead>{tc("password")}</TableHead>
                <TableHead>{t("users.sshKeys")}</TableHead>
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {config.login.users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isReadOnly ? 4 : 5} className="text-center text-muted-foreground py-6">
                    {t("users.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                config.login.users.map((user) => (
                  <TableRow key={user.username}>
                    <TableCell className="font-mono font-medium">{user.username}</TableCell>
                    <TableCell>{user.full_name || <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>
                      {user.has_password ? (
                        <Badge variant="secondary">{t("users.set")}</Badge>
                      ) : (
                        <Badge variant="outline">{tc("none")}</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {user.ssh_keys.map((k) => (
                          <div key={k.key_name} className="flex items-center gap-1">
                            {isReadOnly ? (
                              <Badge variant="outline" className="font-mono text-xs">
                                {k.key_name}
                                {k.key_type ? ` (${k.key_type})` : ""}
                              </Badge>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openSshModal(user, k)}
                                aria-label={t("users.editKey", { key: k.key_name })}
                              >
                                <Badge variant="outline" className="font-mono text-xs hover:bg-muted">
                                  {k.key_name}
                                  {k.key_type ? ` (${k.key_type})` : ""}
                                </Badge>
                              </button>
                            )}
                            {!isReadOnly && (
                              <button
                                type="button"
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => askRemoval({ kind: "key", username: user.username, keyName: k.key_name })}
                                aria-label={t("users.removeKey")}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ))}
                        {user.ssh_keys.length === 0 && (
                          <span className="text-muted-foreground text-xs">{tc("none")}</span>
                        )}
                        {!isReadOnly && (
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-primary ml-1"
                            onClick={() => openSshModal(user, null)}
                            aria-label={t("users.addSshKey")}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </TableCell>
                    {!isReadOnly && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openUserModal(user)}
                            aria-label={tc("edit")}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => askRemoval({ kind: "user", username: user.username })}
                            aria-label={tc("delete")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Login settings */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("users.loginTitle")}</CardTitle>
              <CardDescription>{t("users.loginDescription")}</CardDescription>
            </div>
            {!isReadOnly && !editingLogin && (
              <Button variant="outline" size="sm" onClick={startEditingLogin}>
                <Edit2 className="h-4 w-4 mr-2" />
                {tc("edit")}
              </Button>
            )}
            {editingLogin && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setEditingLogin(false); setLoginError(null); }}
                  disabled={loginSaving}
                >
                  {tc("cancel")}
                </Button>
                <Button size="sm" onClick={handleSaveLoginSettings} disabled={loginSaving}>
                  {loginSaving ? tc("saving") : tc("save")}
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormErrorLine message={loginError} />
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="login-timeout">{t("users.sessionTimeout")}</Label>
              {editingLogin ? (
                <Input
                  id="login-timeout"
                  inputMode="numeric"
                  value={loginDraft.timeout}
                  onChange={(e) => setLoginDraft({ ...loginDraft, timeout: e.target.value })}
                  placeholder={`${LOGIN_TIMEOUT_BOUNDS.min}-${LOGIN_TIMEOUT_BOUNDS.max}`}
                />
              ) : (
                <p className="text-sm font-medium">
                  {config.login.timeout != null ? `${config.login.timeout}s` : notSet}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="login-max-sessions">{t("users.maxLoginSessions")}</Label>
              {editingLogin ? (
                <Input
                  id="login-max-sessions"
                  inputMode="numeric"
                  value={loginDraft.maxSessions}
                  onChange={(e) => setLoginDraft({ ...loginDraft, maxSessions: e.target.value })}
                  placeholder={`${MAX_LOGIN_SESSION_BOUNDS.min}-${MAX_LOGIN_SESSION_BOUNDS.max}`}
                />
              ) : (
                <p className="text-sm font-medium">{config.max_login_session ?? notSet}</p>
              )}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="login-pre-banner">{t("users.preLoginBanner")}</Label>
              {editingLogin ? (
                <Textarea
                  id="login-pre-banner"
                  value={loginDraft.preBanner}
                  onChange={(e) => setLoginDraft({ ...loginDraft, preBanner: e.target.value })}
                  placeholder={t("users.preLoginPlaceholder")}
                  rows={3}
                />
              ) : (
                <p className="text-sm whitespace-pre-wrap font-mono text-xs bg-muted rounded p-2 min-h-[3rem]">
                  {config.login.banners.pre_login || <span className="text-muted-foreground font-sans">{tc("notSet")}</span>}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="login-post-banner">{t("users.postLoginBanner")}</Label>
              {editingLogin ? (
                <Textarea
                  id="login-post-banner"
                  value={loginDraft.postBanner}
                  onChange={(e) => setLoginDraft({ ...loginDraft, postBanner: e.target.value })}
                  placeholder={t("users.postLoginPlaceholder")}
                  rows={3}
                />
              ) : (
                <p className="text-sm whitespace-pre-wrap font-mono text-xs bg-muted rounded p-2 min-h-[3rem]">
                  {config.login.banners.post_login || <span className="text-muted-foreground font-sans">{tc("notSet")}</span>}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Operator groups (versions with ``system login operator-group``) */}
      {supportsOperatorGroups && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{t("users.operatorGroups")}</CardTitle>
                <CardDescription>{t("operatorGroups.description")}</CardDescription>
              </div>
              {!isReadOnly && (
                <Button size="sm" variant="outline" onClick={() => openGroupModal(null)}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("operatorGroups.addGroup")}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc("name")}</TableHead>
                  <TableHead>{t("operatorGroups.allow")}</TableHead>
                  {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isReadOnly ? 2 : 3} className="text-center text-muted-foreground py-6">
                      {t("operatorGroups.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  groups.map((group) => (
                    <TableRow key={group.name}>
                      <TableCell className="font-mono font-medium">{group.name}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {group.allow.map((cmd) => (
                            <Badge key={cmd} variant="outline" className="font-mono text-xs">{cmd}</Badge>
                          ))}
                        </div>
                      </TableCell>
                      {!isReadOnly && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="sm" onClick={() => openGroupModal(group)} aria-label={tc("edit")}>
                              <Edit2 className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              onClick={() => askRemoval({ kind: "group", name: group.name })}
                              aria-label={tc("delete")}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Modals */}
      <UserModal
        key={`user-${modalKey}`}
        open={userModalOpen}
        onOpenChange={setUserModalOpen}
        user={editingUser}
        existingNames={config.login.users.map((u) => u.username)}
        onSuccess={onRefresh}
      />

      {sshTarget && (
        <SshKeyModal
          key={`ssh-${modalKey}`}
          open={sshModalOpen}
          onOpenChange={setSshModalOpen}
          username={sshTarget.user.username}
          sshKey={sshTarget.key}
          existingNames={sshTarget.user.ssh_keys.map((k) => k.key_name)}
          keyTypes={capabilities.values.ssh_key_types}
          onSuccess={onRefresh}
        />
      )}

      {supportsOperatorGroups && (
        <OperatorGroupModal
          key={`group-${modalKey}`}
          open={groupModalOpen}
          onOpenChange={setGroupModalOpen}
          group={editingGroup}
          existingNames={groups.map((g) => g.name)}
          onSuccess={onRefresh}
        />
      )}

      <SettingsConfirmDialog
        open={removalOpen}
        title={removalTitle}
        description={removalDescription}
        actionLabel={removal?.kind === "user" ? tc("delete") : tc("remove")}
        busyLabel={removal?.kind === "user" ? tc("deleting") : tc("removing")}
        busy={removing}
        error={removalError}
        onCancel={() => setRemovalOpen(false)}
        onConfirm={handleRemove}
      />
    </div>
  );
}
