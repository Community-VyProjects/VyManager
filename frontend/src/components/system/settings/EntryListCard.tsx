"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Edit2, Plus, Trash2 } from "lucide-react";
import type { VyOSResponse } from "@/lib/api/system-settings";
import type { NumberRange } from "@/lib/validators/number-range";
import { useSettingsSave } from "./EditableCard";
import { entryText } from "./settings-lists";

export interface Entry {
  name: string;
  /** "" when the entry has no value set. */
  value: string;
}

export type EntryField =
  | { kind: "text"; placeholder?: string }
  | { kind: "number"; range: NumberRange }
  | { kind: "select"; options: string[]; noneLabel?: string };

/** The field takes a whole number. */
function numericField(field: EntryField | undefined): boolean {
  return field?.kind === "number";
}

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
  /** Translated problem of a new entry (name and value trimmed; a numeric one without its leading zeros), or null. */
  checkAdd: (name: string, value: string) => string | null;
  /** Translated problem of an edited value (trimmed; a numeric one without its leading zeros), or null. */
  checkEdit?: (name: string, value: string) => string | null;
  onAdd: (name: string, value: string) => Promise<VyOSResponse>;
  onEdit?: (name: string, value: string) => Promise<VyOSResponse>;
  onRemove: (name: string) => Promise<VyOSResponse>;
  removeTitle: string;
  removeDescription: (name: string) => ReactNode;
  savedToast: string;
  removedToast: string;
  /** Reload the page config after a commit went through. */
  onChanged: () => Promise<void>;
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
  const { busy, run, confirmRun } = useSettingsSave(onChanged);

  const [adding, setAdding] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [valueDraft, setValueDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  // The action outlives close so the dialog text does not flip during the animation.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const closeForms = () => {
    setAdding(false);
    setEditing(null);
    setFormError(null);
  };

  const handleAdd = async () => {
    const name = entryText(nameDraft, numericField(nameField));
    const value = entryText(valueDraft, numericField(valueField));
    const problem = !name
      ? t("errors.required", { field: nameLabel })
      : entries.some((e) => entryText(e.name, numericField(nameField)) === name)
        ? tc("alreadyConfigured", { name })
        : checkAdd(name, value);
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    if (await run(() => onAdd(name, value), savedToast, setFormError)) closeForms();
  };

  /** An inline edit: its error names the entry, since it shows above the whole list. */
  const handleEdit = async () => {
    if (!editing || !onEdit) return;
    const name = editing;
    const fail = (message: string) => setFormError(tc("rowError", { name, error: message }));
    const value = entryText(editValue, numericField(valueField));
    const before = entries.find((e) => e.name === editing)?.value ?? "";
    if (value === entryText(before, numericField(valueField))) {
      closeForms();
      return;
    }
    const problem = checkEdit?.(name, value) ?? null;
    if (problem) {
      fail(problem);
      return;
    }
    setFormError(null);
    if (await run(() => onEdit(name, value), savedToast, fail)) closeForms();
  };

  const askRemove = (name: string) => {
    setConfirm({
      title: removeTitle,
      description: removeDescription(name),
      confirmLabel: tc("remove"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: () => confirmRun(() => onRemove(name), removedToast, tc("deleteFailed")),
    });
    setConfirmOpen(true);
  };

  /** `inTable`: the column heading shows the label, so the field names itself only to a screen reader. */
  const labelledField = (
    field: EntryField,
    fieldId: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    inTable = false,
  ) => {
    const className = inTable ? "" : "space-y-1";
    const labelClassName = inTable ? "sr-only" : "text-xs";
    if (field.kind === "number") {
      return (
        <NumberField
          id={fieldId}
          label={label}
          value={value}
          onChange={onChange}
          range={field.range}
          className={className}
          labelClassName={labelClassName}
          inputClassName="text-sm"
          mono
        />
      );
    }
    return (
      <div className={className}>
        <Label htmlFor={fieldId} className={labelClassName}>
          {label}
        </Label>
        {field.kind === "select" ? (
          <NamedListSelect id={fieldId} value={value} names={field.options} onValueChange={onChange} noneLabel={field.noneLabel} />
        ) : (
          <Input
            id={fieldId}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder}
            className="font-mono text-sm"
          />
        )}
      </div>
    );
  };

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
                setNameDraft("");
                setValueDraft("");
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
              {labelledField(nameField, `${id}-add-name`, nameLabel, nameDraft, setNameDraft)}
              {valueField && valueLabel && labelledField(valueField, `${id}-add-value`, valueLabel, valueDraft, setValueDraft)}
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
                          {labelledField(valueField, `${id}-edit-value`, valueLabel, editValue, setEditValue, true)}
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
                            onClick={() => askRemove(entry.name)}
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
      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </Card>
  );
}
