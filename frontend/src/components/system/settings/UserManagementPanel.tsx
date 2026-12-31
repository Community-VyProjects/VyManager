"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Card,
  CardContent,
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
import { Badge } from "@/components/ui/badge";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Plus, Trash2, UserPlus, Edit2 } from "lucide-react";
import {
  systemSettingsService,
  type LoginSshKey,
  type LoginUser,
  type OperatorGroup,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { loginSettingsOps, loginSettingsValues } from "@/lib/api/system-save-ops";
import { operatorGroupUsers } from "./login-form";
import { UserModal } from "./UserModal";
import { SshKeyModal } from "./SshKeyModal";
import { OperatorGroupModal } from "./OperatorGroupModal";
import { EditableCard, TextField, useCardDraft, useSettingsSave } from "./EditableCard";
import { firstRangeIssue } from "@/lib/save-issue";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

/** What a page-level confirm removes. */
type Removal =
  | { kind: "user"; username: string }
  | { kind: "key"; username: string; keyName: string }
  | { kind: "group"; name: string };

/** The values of a list leaf in a table cell; an em dash for none. */
function NameBadges({ names }: { names: string[] }) {
  if (names.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {names.map((name) => (
        <Badge key={name} variant="outline" className="font-mono text-xs whitespace-normal break-all text-left">{name}</Badge>
      ))}
    </div>
  );
}

export function UserManagementPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const locale = useLocale();

  // Modals get a fresh key per open so their fields seed from props.
  const [modalKey, setModalKey] = useState(0);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<LoginUser | null>(null);
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [sshTarget, setSshTarget] = useState<{ user: LoginUser; key: LoginSshKey | null } | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<OperatorGroup | null>(null);

  // Page-level removal confirm; the subject outlives close so the text does not flip.
  const [asked, setAsked] = useState<Removal | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { confirmRun } = useSettingsSave(onRefresh);

  const login = useCardDraft({
    loaded: loginSettingsValues(config),
    opsOf: loginSettingsOps,
    save: (before, after) => systemSettingsService.saveLoginSettings(before, after),
    check: (draft) => {
      const bad = firstRangeIssue(
        { timeout: draft.timeout, maxSessions: draft.maxSessions },
        { timeout: capabilities.ranges.login_timeout, maxSessions: capabilities.ranges.max_login_session },
      );
      if (!bad) {
        const quoted = [
          { field: t("users.preLoginBanner"), value: draft.preBanner },
          { field: t("users.postLoginBanner"), value: draft.postBanner },
        ].find(({ value }) => /['"]/.test(value));
        return quoted ? t("users.bannerQuote", { field: quoted.field }) : null;
      }
      const labels = { timeout: t("users.sessionTimeout"), maxSessions: t("users.maxLoginSessions") };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("users.loginSaved"),
    onRefresh,
  });

  const supportsOperatorGroups = capabilities.versioned_nodes["login operator-group"] === true;
  const supportsUserGroups = capabilities.versioned_nodes["login user operator"] === true;
  const supportsPrincipals = capabilities.versioned_nodes["login user authentication principal"] === true;
  const userColumns = 4 + [supportsPrincipals, supportsUserGroups, !isReadOnly].filter(Boolean).length;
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

  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

  const runRemoval = async (removal: Removal) => {
    if (removal.kind === "group") {
      // The router refuses this delete too, but says that the group does not exist.
      const members = operatorGroupUsers(removal.name, config.login.users);
      if (members.length > 0) {
        const users = new Intl.ListFormat(locale, { type: "conjunction" }).format(members);
        throw new Error(t("operatorGroups.inUse", { users }));
      }
    }
    const send = () =>
      removal.kind === "user"
        ? systemSettingsService.deleteUser(removal.username)
        : removal.kind === "key"
          ? systemSettingsService.deleteSshKey(removal.username, removal.keyName)
          : systemSettingsService.deleteOperatorGroup(removal.name);
    const done =
      removal.kind === "user"
        ? t("users.userDeleted")
        : removal.kind === "key"
          ? t("users.keyRemoved")
          : t("operatorGroups.deleted");
    await confirmRun(send, done, tc("deleteFailed"));
  };

  const askRemoval = (removal: Removal) => {
    setAsked(removal);
    setConfirmOpen(true);
  };

  // Built on every render, so Apply decides the removal from the users shown now.
  const confirm: PageConfirmAction | null = asked && {
    title:
      asked.kind === "user"
        ? t("users.deleteUserTitle")
        : asked.kind === "key"
          ? t("users.removeKeyTitle")
          : t("operatorGroups.deleteTitle"),
    description:
      asked.kind === "user"
        ? t.rich("users.deleteUserConfirm", { name: asked.username, strong })
        : asked.kind === "key"
          ? t.rich("users.removeKeyConfirm", { key: asked.keyName, user: asked.username, strong })
          : t.rich("operatorGroups.deleteConfirm", { name: asked.name, strong }),
    confirmLabel: asked.kind === "user" ? tc("delete") : tc("remove"),
    failedMessage: tc("deleteFailed"),
    destructive: true,
    run: () => runRemoval(asked),
  };

  /** The one-time password limits that are set; they commit without a key. */
  const otpLimits = ({ otp }: LoginUser) =>
    [
      { label: t("userModal.otpRateLimit"), value: otp?.rate_limit },
      { label: t("userModal.otpRateTime"), value: otp?.rate_time },
      { label: t("userModal.otpWindowSize"), value: otp?.window_size },
    ].filter((limit) => limit.value != null);

  return (
    <div className="space-y-6">
      {/* Users */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{t("users.title")}</CardTitle>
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
                {supportsPrincipals && <TableHead>{t("users.principals")}</TableHead>}
                {supportsUserGroups && <TableHead>{t("users.operatorGroups")}</TableHead>}
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {config.login.users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={userColumns} className="text-center text-muted-foreground py-6">
                    {t("users.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                config.login.users.map((user) => (
                  <TableRow key={user.username}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium">{user.username}</span>
                        {user.disabled && <Badge variant="secondary">{tc("disabled")}</Badge>}
                      </div>
                      {user.home_directory && (
                        <div className="font-mono text-xs text-muted-foreground whitespace-normal break-all">{user.home_directory}</div>
                      )}
                    </TableCell>
                    <TableCell>{user.full_name || <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {user.has_password ? (
                          <Badge variant="secondary">{t("users.set")}</Badge>
                        ) : (
                          <Badge variant="outline">{tc("none")}</Badge>
                        )}
                        {user.otp?.key && <Badge variant="secondary">{t("users.oneTimePassword")}</Badge>}
                      </div>
                      {otpLimits(user).length > 0 && (
                        <dl aria-label={t("users.oneTimePassword")} className="mt-1 text-xs text-muted-foreground">
                          {otpLimits(user).map(({ label, value }) => (
                            <div key={label} className="flex gap-1">
                              <dt>{label}</dt>
                              <dd className="font-mono">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        {user.ssh_keys.map((k) => (
                          <div key={k.key_name} className="flex items-center gap-1">
                            {isReadOnly ? (
                              <Badge variant="outline" className="font-mono text-xs whitespace-normal break-all text-left">
                                {k.key_name}
                                {k.key_type ? ` (${k.key_type})` : ""}
                              </Badge>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openSshModal(user, k)}
                                aria-label={t("users.editKey", { key: k.key_name })}
                              >
                                <Badge variant="outline" className="font-mono text-xs whitespace-normal break-all text-left hover:bg-muted">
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
                                aria-label={tc("removeValue", { value: k.key_name })}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                            {k.options && (
                              <span className="font-mono text-xs text-muted-foreground break-all">{k.options}</span>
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
                            aria-label={t("sshModal.title", { name: user.username })}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </TableCell>
                    {supportsPrincipals && <TableCell className="whitespace-normal"><NameBadges names={user.principals} /></TableCell>}
                    {supportsUserGroups && <TableCell className="whitespace-normal"><NameBadges names={user.operator_groups} /></TableCell>}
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
      <EditableCard title={t("users.loginTitle")} card={login} canEdit={!isReadOnly}>
        <div className="grid sm:grid-cols-3 gap-4">
          <TextField
            id="login-timeout"
            label={t("users.sessionTimeout")}
            value={login.shown.timeout}
            editing={login.editing}
            bounds={capabilities.ranges.login_timeout}
            onChange={(timeout) => login.update({ timeout })}
          />
          <TextField
            id="login-max-sessions"
            label={t("users.maxLoginSessions")}
            value={login.shown.maxSessions}
            editing={login.editing}
            bounds={capabilities.ranges.max_login_session}
            onChange={(maxSessions) => login.update({ maxSessions })}
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <TextField
            id="login-pre-banner"
            label={t("users.preLoginBanner")}
            value={login.shown.preBanner}
            editing={login.editing}
            multiline
            placeholder={t("users.preLoginPlaceholder")}
            onChange={(preBanner) => login.update({ preBanner })}
          />
          <TextField
            id="login-post-banner"
            label={t("users.postLoginBanner")}
            value={login.shown.postBanner}
            editing={login.editing}
            multiline
            placeholder={t("users.postLoginPlaceholder")}
            onChange={(postBanner) => login.update({ postBanner })}
          />
        </div>
      </EditableCard>

      {/* Operator groups (versions with ``system login operator-group``) */}
      {supportsOperatorGroups && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{t("users.operatorGroups")}</CardTitle>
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
                      <TableCell className="whitespace-normal">
                        <NameBadges names={group.allow} />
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
        capabilities={capabilities}
        groupNames={groups.map((g) => g.name)}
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

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </div>
  );
}
