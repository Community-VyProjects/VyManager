"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  Search,
  MoreVertical,
  UserCog,
  Pencil,
  Trash2,
  Loader2,
  RefreshCw,
  Shield,
} from "lucide-react";
import { userManagementService, UserListItem } from "@/lib/api/user-management";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { cn } from "@/lib/utils";
import { UserModal } from "./UserModal";
import { ManageUserAccessView } from "./ManageUserAccessView";
import { roleValueKey, searchMatches, userDeletable } from "./user-form";

/** The user a delete was opened for: the row id, and the name its question shows. */
interface UserToRemove {
  id: string;
  name: string;
}

const NO_USERS: UserListItem[] = [];

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

export function UsersTab() {
  const t = useTranslations("userManagement");
  const ta = useTranslations("authentication");
  const tc = useTranslations("common");
  // The row menu is named as the sites screen names its own.
  const ts = useTranslations("sites");
  // Who is signed in: their own row has no Delete, and their own demotion has its own question.
  const { data: session, refetch: refetchSession } = useSession();
  const callerId = session?.user?.id ?? null;
  // After a change to the caller's own account the session is read again, so the tabs and pages
  // gated on it follow the stored role. The read keeps its own failure in the session's state;
  // it never shows as a failure of the save.
  const callerChanged = () => {
    void refetchSession();
  };
  const roleLabel = (role: string) => {
    const key = roleValueKey(role);
    return key ? ta(key) : role;
  };

  // The users are read once, and again whenever `reload` is bumped. A failed read keeps the users
  // of the last good one, so the access view of a user is not left because a reload failed.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<UserListItem> | null>(null);
  // The number of the last read that succeeded: the access view shows a role it saved until a later one.
  const [usersRead, setUsersRead] = useState(-1);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let stale = false;
    userManagementService
      .listUsers()
      .then((users) => {
        if (stale) return;
        setLoad(listRead(reload, users));
        setUsersRead(reload);
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("users.loadFailed"))));
      });
    return () => {
      stale = true;
    };
  }, [reload, t]);

  const users = load?.rows ?? NO_USERS;
  const error = load?.error ?? null;
  // While a reload runs, nothing that opens a dialog is offered: it would be seeded from the rows
  // the reload is about to replace.
  const refreshing = load?.reload !== reload;
  const reloadUsers = () => setReload((count) => count + 1);

  // The create and edit dialog is mounted anew per open (`key`), seeded from the row it opened for.
  const [editor, setEditor] = useState<{ key: number; existing: UserListItem | null }>({ key: 0, existing: null });
  const [editorOpen, setEditorOpen] = useState(false);

  // The user a delete was opened for stays set after the confirm closes, so its text does not change.
  const [removing, setRemoving] = useState<UserToRemove | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // The access view is shown for a user by id, read from the list each render: when a reload that
  // succeeded no longer lists that user, the list is shown again.
  const [accessUserId, setAccessUserId] = useState<string | null>(null);
  const accessUser = users.find((user) => user.id === accessUserId) ?? null;

  const openEditor = (existing: UserListItem | null) => {
    setEditor((previous) => ({ key: previous.key + 1, existing }));
    setEditorOpen(true);
  };

  const openRemove = (user: UserListItem) => {
    setRemoving({ id: user.id, name: user.name || user.email });
    setConfirmOpen(true);
  };

  const removeConfirm = (subject: UserToRemove): PageConfirmAction => ({
    title: t("users.deleteUser"),
    description: t.rich("users.deleteConfirm", { name: subject.name, strong }),
    confirmLabel: tc("delete"),
    failedMessage: t("users.deleteFailed"),
    destructive: true,
    run: answeredRun(() => userManagementService.deleteUser(subject.id), t("users.deleteFailed")),
    onSuccess: reloadUsers,
  });

  // The tab stays mounted across its reloads: a user that a read no longer lists closes the confirm.
  if (confirmOpen && !users.some((user) => user.id === removing?.id)) setConfirmOpen(false);

  if (accessUser) {
    return (
      <ManageUserAccessView
        key={accessUser.id}
        user={accessUser}
        callerId={callerId}
        onCallerChanged={callerChanged}
        onBack={() => setAccessUserId(null)}
        onChanged={reloadUsers}
        usersRequest={reload}
        usersRead={usersRead}
      />
    );
  }

  const query = searchQuery.trim();
  // A role is found by the label the table shows, in the language it is shown in.
  const filteredUsers = users.filter((user) =>
    searchMatches(query, [user.name, user.email, user.site_role, roleLabel(user.site_role)]),
  );

  return (
    <>
      <div className="space-y-4">
        {/* Header with actions */}
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-foreground">{t("tabs.users")}</h3>
            {load !== null && !error && (
              <p className="text-sm text-muted-foreground">
                {t("users.total", { count: users.length })}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={reloadUsers} variant="outline" size="sm" disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
              {tc("refresh")}
            </Button>
            <Button onClick={() => openEditor(null)} size="sm" disabled={refreshing}>
              <Plus className="h-4 w-4 mr-2" />
              {t("form.createTitle")}
            </Button>
          </div>
        </div>

        {error ? (
          // Kept while the retry runs, so the tab does not flash back to the spinner.
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <FormErrorLine message={error} />
            </div>
            <Button variant="ghost" size="sm" onClick={reloadUsers} disabled={refreshing}>
              <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              {tc("retry")}
            </Button>
          </div>
        ) : load === null ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label={t("users.searchPlaceholder")}
                placeholder={t("users.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            {/* Users table */}
            {filteredUsers.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-border rounded-lg">
                <p className="text-sm text-muted-foreground">
                  {query ? t("users.noMatches") : t("users.empty")}
                </p>
              </div>
            ) : (
              <div className="border border-border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tc("name")}</TableHead>
                      <TableHead>{t("form.email")}</TableHead>
                      <TableHead className="text-center">{t("users.colInstanceAccess")}</TableHead>
                      <TableHead>{t("form.siteRole")}</TableHead>
                      <TableHead className="w-[80px]">
                        <span className="sr-only">{tc("actions")}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredUsers.map((user) => (
                      <TableRow key={user.id}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
                              <span className="text-sm font-medium text-primary">
                                {user.name?.charAt(0).toUpperCase() || user.email.charAt(0).toUpperCase()}
                              </span>
                            </div>
                            <div>
                              <div className="font-medium text-sm text-foreground">
                                {user.name || t("unnamedUser")}
                              </div>
                              {!user.email_verified && (
                                <div className="text-xs text-muted-foreground">
                                  {t("users.emailNotVerified")}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-sm text-muted-foreground">{user.email}</span>
                        </TableCell>
                        <TableCell className="text-center">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent text-accent-foreground text-xs font-medium">
                            {tc("instanceCount", { count: user.instance_count })}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium",
                                user.site_role === "ADMIN" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                              )}
                            >
                              <Shield className="h-3 w-3" />
                              {roleLabel(user.site_role)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                disabled={refreshing}
                                aria-label={ts("actionsFor", { name: user.name || user.email })}
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => setAccessUserId(user.id)}>
                                <UserCog className="h-4 w-4 mr-2" />
                                {t("users.manageAccess")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => openEditor(user)}>
                                <Pencil className="h-4 w-4 mr-2" />
                                {t("form.editTitle")}
                              </DropdownMenuItem>
                              {/* The backend refuses a delete of the caller's own account. */}
                              {userDeletable(user.id, callerId) && (
                                <DropdownMenuItem
                                  onClick={() => openRemove(user)}
                                  className="text-destructive focus:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4 mr-2" />
                                  {t("users.deleteUser")}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </div>

      <UserModal
        key={`user-${editor.key}`}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        onSuccess={reloadUsers}
        callerId={callerId}
        onCallerChanged={callerChanged}
        existing={editor.existing}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={removing && removeConfirm(removing)}
      />
    </>
  );
}
