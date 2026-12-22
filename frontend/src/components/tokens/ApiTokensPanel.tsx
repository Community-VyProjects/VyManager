"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { KeyRound, Plus, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { tokenService, type ApiTokenMetadata } from "@/lib/api/tokens";
import { answeredMessage, answeredRun } from "@/lib/api-error";
import { listRead, listReadFailed, type ListLoad } from "@/lib/list-load";
import { utcDate } from "@/lib/utc-timestamp";
import { cn } from "@/lib/utils";
import { CreateTokenDialog } from "./CreateTokenDialog";
import { tokenAccess, tokenRevocable, tokenStatus, type TokenStatus } from "./token-form";

const NO_TOKENS: ApiTokenMetadata[] = [];

const STATUS: Record<TokenStatus, { label: `tokens.status${"Revoked" | "Expired" | "Active"}`; variant: "default" | "secondary" | "destructive" }> = {
  revoked: { label: "tokens.statusRevoked", variant: "destructive" },
  expired: { label: "tokens.statusExpired", variant: "secondary" },
  active: { label: "tokens.statusActive", variant: "default" },
};

const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
const dash = <span className="text-muted-foreground">—</span>;

export function ApiTokensPanel() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const format = useFormatter();

  // The tokens are read once, and again whenever `reload` is bumped. A failed read keeps the tokens
  // of the last good one. `readAt` is when that good read arrived: expiry is judged against it.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<ListLoad<ApiTokenMetadata> | null>(null);
  const [readAt, setReadAt] = useState(0);

  useEffect(() => {
    let stale = false;
    tokenService
      .list()
      .then((tokens) => {
        if (stale) return;
        setLoad(listRead(reload, tokens));
        setReadAt(Date.now());
      })
      .catch((err: unknown) => {
        if (!stale) setLoad(listReadFailed(reload, answeredMessage(err, t("tokens.loadFailed"))));
      });
    return () => {
      stale = true;
    };
  }, [reload, t]);

  const tokens = load?.rows ?? NO_TOKENS;
  const error = load?.error ?? null;
  // While a reload runs, nothing that opens a dialog is offered.
  const refreshing = load?.reload !== reload;
  const reloadTokens = () => setReload((count) => count + 1);

  // The create dialog is mounted anew per open (`key`).
  const [createKey, setCreateKey] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);

  // The token a revoke was opened for stays set after the confirm closes, so its text does not change.
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openCreate = () => {
    setCreateKey((key) => key + 1);
    setCreateOpen(true);
  };

  const openRevoke = (token: ApiTokenMetadata) => {
    setRevoking({ id: token.id, name: token.name });
    setConfirmOpen(true);
  };

  const revokeConfirm = (subject: { id: string; name: string }): PageConfirmAction => ({
    title: t("tokens.revokeTitle"),
    description: t.rich("tokens.revokeConfirm", { name: subject.name, strong }),
    confirmLabel: t("tokens.revoke"),
    failedMessage: t("tokens.revokeFailed"),
    destructive: true,
    run: answeredRun(() => tokenService.revoke(subject.id), t("tokens.revokeFailed")),
    onSuccess: reloadTokens,
  });

  // The panel stays mounted across its reloads: a token that a read no longer lists, or shows as
  // revoked, closes the confirm.
  if (confirmOpen && !(revoking && tokenRevocable(tokens, revoking.id))) setConfirmOpen(false);

  // The backend's timestamps are UTC without a zone.
  const date = (value: string | null) =>
    value ? format.dateTime(utcDate(value), { year: "numeric", month: "short", day: "numeric" }) : dash;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <KeyRound className="h-5 w-5" />
            {t("tokens.title")}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">{t("tokens.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="icon"
            onClick={reloadTokens}
            disabled={refreshing}
            className="h-9 w-9"
            aria-label={tc("refresh")}
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
          </Button>
          <Button onClick={openCreate} disabled={refreshing}>
            <Plus className="h-4 w-4 mr-2" />
            {t("tokens.new")}
          </Button>
        </div>
      </div>

      {error ? (
        // Kept while the retry runs, so the panel does not flash back to the loading row.
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <FormErrorLine message={error} />
          </div>
          <Button variant="ghost" size="sm" onClick={reloadTokens} disabled={refreshing}>
            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {tc("retry")}
          </Button>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("name")}</TableHead>
                <TableHead>{t("tokens.colToken")}</TableHead>
                <TableHead>{t("tokens.colScope")}</TableHead>
                <TableHead>{t("tokens.colAccess")}</TableHead>
                <TableHead>{t("tokens.colLastUsed")}</TableHead>
                <TableHead>{t("tokens.colExpires")}</TableHead>
                <TableHead>{tc("status")}</TableHead>
                <TableHead className="text-right">{tc("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {load === null ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground">
                    {tc("loading")}
                  </TableCell>
                </TableRow>
              ) : tokens.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground">
                    {t("tokens.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                tokens.map((token) => {
                  const status = STATUS[tokenStatus(token, readAt)];
                  const access = tokenAccess(token);
                  const readOnly = token.scopes.includes("read");
                  return (
                    <TableRow key={token.id}>
                      <TableCell className="font-medium">{token.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{token.prefix}…</TableCell>
                      <TableCell>
                        <Badge variant={readOnly ? "secondary" : "outline"}>
                          {readOnly ? t("tokens.scopeReadOnly") : t("tokens.scopeFull")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {access.kind === "instances"
                          ? tc("instanceCount", { count: access.count })
                          : access.kind === "sites"
                            ? t("tokens.accessSites", { count: access.count })
                            : t("tokens.accessAll")}
                      </TableCell>
                      <TableCell>{date(token.last_used_at)}</TableCell>
                      <TableCell>{date(token.expires_at)}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{t(status.label)}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {!token.revoked_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            aria-label={t("tokens.revokeNamed", { name: token.name })}
                            onClick={() => openRevoke(token)}
                            disabled={refreshing}
                          >
                            {t("tokens.revoke")}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <CreateTokenDialog
        key={`token-${createKey}`}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={reloadTokens}
      />

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={revoking && revokeConfirm(revoking)}
      />
    </div>
  );
}
