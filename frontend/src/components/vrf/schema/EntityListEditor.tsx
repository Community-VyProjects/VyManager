"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Plus, Pencil, Trash2, Layers } from "lucide-react";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { vrfService, type VrfDhcpValues } from "@/lib/api/vrf";
import { schemaDeleteOps } from "@/lib/api/vrf-schema-save-ops";
import { EntityGroupSpec } from "./types";
import { SchemaEditor } from "./SchemaEditor";
import { groupScope } from "./messageKeys";
import { useSchemaProblemText } from "./useSchemaProblemText";
import { useSchemaText } from "./useSchemaText";
import { caughtMessage } from "@/lib/api-error";
import type { NumberRange } from "@/lib/validators/number-range";

type Raw = Record<string, unknown> | null | undefined;

interface EntityListEditorProps<K extends string> {
  vrfName: string;
  /** Accumulated path args from ancestor entities. */
  contextArgs?: string[];
  group: EntityGroupSpec<K>;
  /** The served bounds the number fields name. */
  ranges: Record<K, NumberRange>;
  /** The served value lists the `valuesKey` fields offer. */
  valueLists?: VrfDhcpValues;
  /** Raw config object whose [group.rawKey] holds the entity map. */
  rawParent: Raw;
  /** The server's client classes, for the fields that name one. */
  clientClasses?: string[];
  canWrite: boolean;
  /** The host screen commits or re-reads the device. A nested list sits in a portal, outside the host's fieldset. */
  locked: boolean;
  onRefresh: () => void;
  /** Told while this list (or a list nested in it) deletes, so a host dialog stays open. */
  onBusyChange?: (busy: boolean) => void;
}

function entityMap(rawParent: Raw, key: string | string[]): Record<string, Raw> {
  const path = Array.isArray(key) ? key : [key];
  let node: unknown = rawParent;
  for (const k of path) {
    node = node && typeof node === "object" ? (node as Record<string, unknown>)[k] : undefined;
  }
  if (node && typeof node === "object") return node as Record<string, Raw>;
  return {};
}

export function EntityListEditor<K extends string>({
  vrfName,
  contextArgs = [],
  group,
  ranges,
  valueLists,
  rawParent,
  clientClasses,
  canWrite,
  locked,
  onRefresh,
  onBusyChange,
}: EntityListEditorProps<K>) {
  const t = useTranslations("vrfProtocols");
  const tc = useTranslations("common");
  const st = useSchemaText();
  const problemText = useSchemaProblemText(groupScope(group), group.schema);
  const groupLabel = st.group(group, "label", group.label);
  const entities = entityMap(rawParent, group.rawKey);
  const ids = Object.keys(entities).sort();

  const [editId, setEditId] = useState<string | null>(null);
  const [childCtx, setChildCtx] = useState<{ id: string; index: number } | null>(null);
  const [newId, setNewId] = useState("");
  const [deleting, setDeleting] = useState(false);
  const busy = deleting || locked;
  const [childBusy, setChildBusy] = useState(false);
  // Kept after close so the dialog text does not change while it animates out.
  const [deleteAction, setDeleteAction] = useState<PageConfirmAction | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // The host hears this list's busy state combined with its nested list's,
  // told where either changes (refs: the other half is current in async handlers).
  const busyRef = useRef(false);
  const childBusyRef = useRef(false);
  const markBusy = (next: boolean) => {
    busyRef.current = next;
    setDeleting(next);
    onBusyChange?.(next || childBusyRef.current);
  };
  const handleChildBusy = (next: boolean) => {
    childBusyRef.current = next;
    setChildBusy(next);
    onBusyChange?.(busyRef.current || next);
  };

  // The nested list's dialog stays open while it deletes, so its error is not lost.
  const closeChild = (open: boolean) => {
    if (open || childBusy) return;
    setChildCtx(null);
  };

  const prefix = [vrfName, ...contextArgs];
  const pluralLabel = `${group.label}s`;

  // Throws the device or translated error, which the confirm dialog shows.
  const deleteEntity = async (id: string) => {
    const refused = group.deleteCheck?.(id, rawParent);
    if (refused) throw new Error(problemText(refused));
    markBusy(true);
    try {
      await vrfService.batchConfigure(schemaDeleteOps(group, prefix, id, ids));
    } catch (e) {
      throw new Error(caughtMessage(e, tc("deleteFailed")));
    } finally {
      markBusy(false);
    }
  };

  const confirmDelete = (id: string) => {
    setDeleteAction({
      title: t("entityList.deleteTitle", { label: groupLabel, id }),
      description: t("entityList.deleteDescription", { label: groupLabel, id, vrf: vrfName }),
      confirmLabel: tc("delete"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: () => deleteEntity(id),
      onSuccess: onRefresh,
    });
    setDeleteOpen(true);
  };

  const addFreeForm = () => {
    const id = newId.trim();
    if (!id) return;
    setNewId("");
    setEditId(id); // the editor's save creates the entity
  };

  return (
    <Card>
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <CardTitle className="text-base">
          {st.group(group, "plural", pluralLabel)} {ids.length > 0 && <Badge variant="secondary" className="ml-1">{ids.length}</Badge>}
        </CardTitle>
        {canWrite && (
          <div className="flex items-center gap-2">
            <Input
              className="h-8 w-[180px]"
              aria-label={st.group(group, "idPlaceholder", group.idPlaceholder)}
              placeholder={st.group(group, "idPlaceholder", group.idPlaceholder)}
              value={newId}
              disabled={busy}
              onChange={(e) => setNewId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addFreeForm()}
            />
            <Button size="sm" variant="outline" onClick={addFreeForm} disabled={busy || !newId.trim()}>
              <Plus className="h-3.5 w-3.5 mr-1" />
              {tc("add")}
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {ids.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">{st.group(group, "empty", `No ${pluralLabel.toLowerCase()} configured.`)}</p>
        ) : (
          <div className="space-y-1.5">
            {ids.map((id) => (
              <div key={id} className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="font-mono text-sm">{id}</span>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditId(id)} disabled={busy}>
                    <Pencil className="h-3.5 w-3.5 mr-1" />
                    {tc("edit")}
                  </Button>
                  {(group.children || []).map((cg, idx) => (
                    <Button key={cg.label + idx} size="sm" variant="ghost" onClick={() => setChildCtx({ id, index: idx })} disabled={busy}>
                      <Layers className="h-3.5 w-3.5 mr-1" />
                      {st.group(cg, "plural", `${cg.label}s`)}
                    </Button>
                  ))}
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={tc("delete")}
                      onClick={() => confirmDelete(id)}
                      disabled={busy}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <PageConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} action={deleteAction} />

      {/* Per-entity flat-field editor */}
      {editId && (
        <SchemaEditor
          open
          onOpenChange={(o) => !o && setEditId(null)}
          title={t("entityList.editTitle", { label: groupLabel, id: editId, vrf: vrfName })}
          vrfName={vrfName}
          sections={group.schema}
          ranges={ranges}
          valueLists={valueLists}
          scope={groupScope(group)}
          rawConfig={Object.hasOwn(entities, editId) ? entities[editId] : undefined}
          contextArgs={[...contextArgs, editId]}
          createOp={Object.hasOwn(entities, editId) ? undefined : group.createOp}
          clientClasses={clientClasses}
          siblings={ids.filter((id) => id !== editId).map((id) => entities[id])}
          canWrite={canWrite}
          onSaved={onRefresh}
        />
      )}

      {/* Nested child entity manager */}
      {childCtx !== null && group.children && group.children[childCtx.index] && (
        <Dialog open onOpenChange={closeChild}>
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {t("entityList.childTitle", {
                  plural: st.group(
                    group.children[childCtx.index],
                    "plural",
                    `${group.children[childCtx.index].label}s`
                  ),
                  label: groupLabel,
                  id: childCtx.id,
                })}
              </DialogTitle>
            </DialogHeader>
            <EntityListEditor
              vrfName={vrfName}
              contextArgs={[...contextArgs, childCtx.id]}
              group={group.children[childCtx.index]}
              ranges={ranges}
              valueLists={valueLists}
              rawParent={entities[childCtx.id]}
              clientClasses={clientClasses}
              canWrite={canWrite}
              locked={locked}
              onRefresh={onRefresh}
              onBusyChange={handleChildBusy}
            />
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
