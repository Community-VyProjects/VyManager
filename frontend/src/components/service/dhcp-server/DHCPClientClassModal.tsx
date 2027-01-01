"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  dhcpServerService,
  type DHCPClientClass,
  type DHCPSharedNetwork,
} from "@/lib/api/dhcp-server";
import type { ClientClassIssue } from "@/lib/api/dhcp-client-class";
import {
  clientClassOperations,
  draftProblem,
  duplicateClassName,
  removeProblem,
  type ClientClassDraft,
} from "./dhcp-client-class";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { isTagName } from "@/lib/validators/tag-name";

interface DHCPClientClassModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  classes: DHCPClientClass[];
  /** The shared networks, whose subnets and ranges name the classes. */
  networks: DHCPSharedNetwork[];
  /** The page re-reads the device: `classes` and `networks` can still be the ones before the last save. */
  refreshing: boolean;
}

type Draft = ClientClassDraft;

const emptyDraft = (): Draft => ({
  name: "",
  disable: false,
  circuitId: "",
  remoteId: "",
  originalName: null,
});

export function DHCPClientClassModal({
  open,
  onOpenChange,
  onSuccess,
  classes,
  networks,
  refreshing,
}: DHCPClientClassModalProps) {
  const t = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  // The page's loaded classes; a save reloads them, so the list shows the device after each change.
  const rows = classes;
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = loading || refreshing;

  // Another class in the form: the last refusal was not about it.
  const editDraft = (next: Draft) => {
    setDraft(next);
    setError(null);
  };

  const issueText = ({ problem, params, field }: ClientClassIssue) =>
    t(problem, {
      field: field === "remote_id" ? t("clientClass.remoteId") : t("clientClass.circuitId"),
      name: "",
      users: "",
      value: "",
      ...params,
    });

  const saveDraft = async () => {
    const name = draft.name.trim();
    if (!isTagName(name)) {
      setError(t("clientClass.nameInvalid"));
      return;
    }
    if (duplicateClassName(name, rows, draft.originalName)) {
      setError(t("clientClass.nameTaken"));
      return;
    }
    const problem = draftProblem(draft, rows, networks);
    if (problem) {
      setError(issueText(problem));
      return;
    }
    setLoading(true);
    setError(null);
    const stored = rows.find((item) => item.name === (draft.originalName ?? name));
    const operations = clientClassOperations(draft, stored);
    try {
      await dhcpServerService.batchConfigure({
        network_name: "_global",
        operations,
      });
      onSuccess();
      setDraft(emptyDraft());
    } catch (err) {
      setError(caughtMessage(err, t("clientClass.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  const removeClass = async (item: DHCPClientClass) => {
    const problem = removeProblem(item, rows, networks);
    if (problem) {
      setError(issueText(problem));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await dhcpServerService.batchConfigure({
        network_name: "_global",
        operations: [{ op: "delete_client_class", value: item.name }],
      });
      onSuccess();
      if (draft.originalName === item.name) setDraft(emptyDraft());
    } catch (err) {
      setError(caughtMessage(err, t("clientClass.deleteFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("clientClass.title")}</DialogTitle>
          <DialogDescription>
            {t("clientClass.description")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="space-y-3 min-w-0">
          {rows.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("clientClass.none")}</p>
          )}
          {rows.map((item) => (
            <div key={item.name} className="flex items-center justify-between gap-2 rounded border px-3 py-2">
              <button
                type="button"
                className="text-left"
                disabled={busy}
                onClick={() =>
                  editDraft({
                    name: item.name,
                    disable: item.disable,
                    circuitId: item.circuit_id ?? "",
                    remoteId: item.remote_id ?? "",
                    originalName: item.name,
                  })
                }
              >
                <p className="font-medium">
                  {item.name}
                  {item.disable && <Badge variant="outline" className="ml-2">{tc("disabled")}</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[item.circuit_id && t("clientClass.circuit", { id: item.circuit_id }), item.remote_id && t("clientClass.remote", { id: item.remote_id })]
                    .filter(Boolean)
                    .join(" · ") || t("clientClass.noRelayMatch")}
                </p>
              </button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeClass(item)}
                disabled={busy}
                aria-label={tc("removeValue", { value: item.name })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <div className="space-y-3 border-t pt-3">
            <div>
              <Label htmlFor="class-name">{t("clientClass.className")}</Label>
              <Input
                id="class-name"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="class-disable"
                checked={draft.disable}
                onCheckedChange={(value) => setDraft({ ...draft, disable: value === true })}
              />
              <Label htmlFor="class-disable">{t("toggle.disable")}</Label>
            </div>
            <div>
              <Label htmlFor="class-circuit">{t("clientClass.circuitId")}</Label>
              <Input
                id="class-circuit"
                value={draft.circuitId}
                onChange={(event) => setDraft({ ...draft, circuitId: event.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="class-remote">{t("clientClass.remoteId")}</Label>
              <Input
                id="class-remote"
                value={draft.remoteId}
                onChange={(event) => setDraft({ ...draft, remoteId: event.target.value })}
              />
            </div>
          </div>
          <FormErrorLine message={error} />
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => editDraft(emptyDraft())} disabled={busy}>
            <Plus className="h-4 w-4 mr-2" />
            {t("clientClass.new")}
          </Button>
          <Button onClick={saveDraft} disabled={busy || !draft.name.trim()}>
            {loading ? tc("saving") : t("clientClass.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
