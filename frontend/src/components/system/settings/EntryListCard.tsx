"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Edit2, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { thrownMessage } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/api/system-settings";
import { failedSaveMessage } from "./save-results";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";

export interface Entry {
  name: string;
  /** "" when the entry has no value set. */
  value: string;
}

export type EntryField =
  | { kind: "text"; placeholder?: string; numeric?: boolean }
  | { kind: "select"; options: string[]; noneLabel?: string };

interface Props {
  /** Prefix of the element ids in this list. */
  id: string;
  title: string;
  description?: string;
  emptyText: string;
  nameLabel: string;
  /** Omitted for a list of bare names. */
  valueLabel?: string;
  entries: Entry[];
  canEdit: boolean;
  nameField: EntryField;
  valueField?: EntryField;
  /** Translated problem of a new entry (name and value trimmed), or null. */
  checkAdd: (name: string, value: string) => string | null;
  /** Translated problem of an edited value, or null. */
  checkEdit?: (name: string, value: string) => string | null;
  onAdd: (name: string, value: string) => Promise<VyOSResponse>;
  onEdit?: (name: string, value: string) => Promise<VyOSResponse>;
  onRemove: (name: string) => Promise<VyOSResponse>;
  removeTitle: string;
  removeDescription: (name: string) => ReactNode;
  savedToast: string;
  removedToast: string;
  /** Reload the page config after a commit went through. */
  onChanged: () => void;
}

/** A list of named entries: each add, value edit and (confirmed) removal is one commit. */
export function EntryListCard({
  id,
  title,
  description,
  emptyText,
  nameLabel,
  valueLabel,
  entries,
  canEdit,
  nameField,
  valueField,
  checkAdd,
  checkEdit,
  onAdd,
  onEdit,
  onRemove,
  removeTitle,
  removeDescription,
  savedToast,
  removedToast,
  onChanged,
}: Props) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const { toast } = useToast();

  const [adding, setAdding] = useState(false);
  const [addName, setAddName] = useState("");
  const [addValue, setAddValue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const closeForms = () => {
    setAdding(false);
    setEditing(null);
    setFormError(null);
  };

  const handleAdd = async () => {
    const staged = beginSave();
    const name = addName.trim();
    const value = addValue.trim();
    const problem = !name
      ? t("errors.required", { field: nameLabel })
      : entries.some((e) => e.name === name)
        ? tc("alreadyConfigured", { name })
        : checkAdd(name, value);
    if (problem) {
      setFormError(problem);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const result = await onAdd(name, value);
      const failed = failedSaveMessage(result, tc("saveFailed"));
      if (failed) {
        setFormError(failed);
        return;
      }
      if (staged()) toast.staged(savedToast);
      closeForms();
      onChanged();
    } catch (err) {
      setFormError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async () => {
    const staged = beginSave();
    if (!editing || !onEdit) return;
    const value = editValue.trim();
    const before = entries.find((e) => e.name === editing)?.value ?? "";
    if (value === before) {
      closeForms();
      return;
    }
    const problem = checkEdit?.(editing, value) ?? null;
    if (problem) {
      setFormError(problem);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const result = await onEdit(editing, value);
      const failed = failedSaveMessage(result, tc("saveFailed"));
      if (failed) {
        setFormError(failed);
        return;
      }
      if (staged()) toast.staged(savedToast);
      closeForms();
      onChanged();
    } catch (err) {
      setFormError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    const staged = beginSave();
    if (!removeTarget) return;
    setBusy(true);
    setRemoveError(null);
    try {
      const result = await onRemove(removeTarget);
      const failed = failedSaveMessage(result, tc("deleteFailed"));
      if (failed) {
        setRemoveError(failed);
        return;
      }
      if (staged()) toast.staged(removedToast);
      setRemoveOpen(false);
      onChanged();
    } catch (err) {
      setRemoveError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setBusy(false);
    }
  };

  const fieldControl = (field: EntryField, fieldId: string, value: string, onChange: (v: string) => void) =>
    field.kind === "select" ? (
      <NamedListSelect id={fieldId} value={value} names={field.options} onValueChange={onChange} noneLabel={field.noneLabel} />
    ) : (
      <Input
        id={fieldId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        inputMode={field.numeric ? "numeric" : undefined}
        className="font-mono text-sm"
      />
    );

  const formOpen = adding || editing !== null;
  const columns = 1 + (valueLabel ? 1 : 0) + (canEdit ? 1 : 0);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {canEdit && !formOpen && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAddName("");
                setAddValue("");
                setFormError(null);
                setAdding(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              {tc("add")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {adding && (
          <div className="rounded-lg border p-4 space-y-3 bg-muted/30">
            <FormErrorLine message={formError} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor={`${id}-add-name`} className="text-xs">
                  {nameLabel}
                </Label>
                {fieldControl(nameField, `${id}-add-name`, addName, setAddName)}
              </div>
              {valueField && valueLabel && (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-add-value`} className="text-xs">
                    {valueLabel}
                  </Label>
                  {fieldControl(valueField, `${id}-add-value`, addValue, setAddValue)}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={handleAdd} disabled={busy}>
                {busy ? tc("saving") : tc("add")}
              </Button>
              <Button size="sm" variant="outline" onClick={closeForms} disabled={busy}>
                {tc("cancel")}
              </Button>
            </div>
          </div>
        )}
        {editing !== null && <FormErrorLine message={formError} />}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{nameLabel}</TableHead>
              {valueLabel && <TableHead>{valueLabel}</TableHead>}
              {canEdit && <TableHead className="text-right">{tc("actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns} className="text-center text-muted-foreground py-4">
                  {emptyText}
                </TableCell>
              </TableRow>
            ) : (
              entries.map((entry) => (
                <TableRow key={entry.name}>
                  <TableCell className="font-mono text-sm">{entry.name}</TableCell>
                  {valueLabel && (
                    <TableCell className="font-mono text-sm">
                      {editing === entry.name && valueField ? (
                        <div className="max-w-xs">
                          {fieldControl(valueField, `${id}-edit-value`, editValue, setEditValue)}
                        </div>
                      ) : (
                        entry.value || <span className="text-muted-foreground">{tc("default")}</span>
                      )}
                    </TableCell>
                  )}
                  {canEdit && (
                    <TableCell className="text-right">
                      {editing === entry.name ? (
                        <div className="flex justify-end gap-2">
                          <Button size="sm" onClick={handleEdit} disabled={busy}>
                            {busy ? tc("saving") : tc("save")}
                          </Button>
                          <Button size="sm" variant="outline" onClick={closeForms} disabled={busy}>
                            {tc("cancel")}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex justify-end gap-1">
                          {onEdit && valueField && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tc("edit")}
                              disabled={formOpen}
                              onClick={() => {
                                setEditValue(entry.value);
                                setFormError(null);
                                setEditing(entry.name);
                              }}
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={tc("remove")}
                            className="text-destructive hover:text-destructive"
                            disabled={formOpen}
                            onClick={() => {
                              setRemoveTarget(entry.name);
                              setRemoveError(null);
                              setRemoveOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
      <SettingsConfirmDialog
        open={removeOpen}
        title={removeTitle}
        description={removeDescription(removeTarget ?? "")}
        actionLabel={tc("remove")}
        busyLabel={tc("removing")}
        busy={busy}
        error={removeError}
        onCancel={() => setRemoveOpen(false)}
        onConfirm={() => void handleRemove()}
      />
    </Card>
  );
}
