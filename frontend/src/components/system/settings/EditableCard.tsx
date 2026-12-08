"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Edit2 } from "lucide-react";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { thrownMessage } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/api/system-settings";
import { failedSaveMessage } from "./save-results";

interface CardDraftOptions<T> {
  /** The card's values as loaded from the router. */
  loaded: T;
  /** The ops an edit sends; Save stays disabled while there are none. */
  opsOf: (before: T, after: T) => unknown[];
  save: (before: T, after: T) => Promise<VyOSResponse>;
  /** Translated save check of the draft, or null. */
  check: (draft: T) => string | null;
  savedToast: string;
  onRefresh: () => void;
}

/** Draft state of an EditableCard: Edit copies the loaded values, Save sends one diffed commit. */
export function useCardDraft<T>({ loaded, opsOf, save, check, savedToast, onRefresh }: CardDraftOptions<T>) {
  const tc = useTranslations("common");
  const { toast } = useToast();
  const [draft, setDraft] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<T>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  const handleSave = async () => {
    const staged = beginSave();
    if (!draft) return;
    const problem = check(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await save(loaded, draft);
      const failed = failedSaveMessage(result, tc("saveFailed"));
      if (failed) {
        setError(failed);
        return;
      }
      if (staged()) toast.staged(savedToast);
      setDraft(null);
      onRefresh();
    } catch (err) {
      setError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setSaving(false);
    }
  };

  return {
    /** The draft while editing, else the loaded values. */
    shown: draft ?? loaded,
    editing: draft !== null,
    saving,
    error,
    update,
    canSave: draft !== null && opsOf(loaded, draft).length > 0,
    onEdit: () => {
      setError(null);
      setDraft(loaded);
    },
    onCancel: () => {
      setError(null);
      setDraft(null);
    },
    onSave: () => void handleSave(),
  };
}

/** What EditableCard reads from useCardDraft. */
export interface CardControls {
  /** The card is being edited (its values are a draft saved by Save). */
  editing: boolean;
  saving: boolean;
  /** False while the draft sends nothing (no change). */
  canSave: boolean;
  error: string | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}

interface EditableCardProps {
  title: string;
  description?: string;
  card: CardControls;
  /** Whether the user may write: hides Edit when false. */
  canEdit: boolean;
  className?: string;
  children: ReactNode;
}

/** A settings card whose fields are edited as a draft and saved in one commit. */
export function EditableCard({ title, description, card, canEdit, className, children }: EditableCardProps) {
  const tc = useTranslations("common");
  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {canEdit && !card.editing && (
            <Button variant="outline" size="sm" onClick={card.onEdit}>
              <Edit2 className="h-4 w-4 mr-2" />
              {tc("edit")}
            </Button>
          )}
          {card.editing && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={card.onCancel} disabled={card.saving}>
                {tc("cancel")}
              </Button>
              <Button size="sm" onClick={card.onSave} disabled={card.saving || !card.canSave}>
                {card.saving ? tc("saving") : tc("save")}
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormErrorLine message={card.error} />
        {children}
      </CardContent>
    </Card>
  );
}

/** A flag leaf: a checkbox while editing, a disabled one otherwise. */
export function FlagField({
  id,
  label,
  checked,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  editing: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <Checkbox id={id} checked={checked} disabled={!editing} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

/** A value leaf typed as text: an input while editing, the value (or the unset label) otherwise. */
export function TextField({
  id,
  label,
  value,
  editing,
  onChange,
  placeholder,
  numeric = false,
  type = "text",
  autoComplete,
  selectAllWhen,
}: {
  id: string;
  label: string;
  value: string;
  editing: boolean;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Digits only: a numeric keypad on mobile (never ``type="number"``). */
  numeric?: boolean;
  type?: "text" | "password";
  autoComplete?: string;
  /** Select the whole content on focus while it is exactly this text (a loaded secret mask). */
  selectAllWhen?: string;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {editing ? (
        <Input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => {
            if (selectAllWhen !== undefined && e.target.value === selectAllWhen) e.target.select();
          }}
          placeholder={placeholder}
          inputMode={numeric ? "numeric" : undefined}
          autoComplete={autoComplete}
          className="font-mono text-sm"
        />
      ) : (
        <p id={id} className={value ? "text-sm font-medium font-mono break-all" : "text-sm text-muted-foreground"}>
          {value || tc("notSet")}
        </p>
      )}
    </div>
  );
}

/** A value leaf with a fixed value list: the shared picker while editing; its empty item clears the leaf. */
export function ListField({
  id,
  label,
  value,
  names,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  names: string[];
  editing: boolean;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {editing ? (
        <NamedListSelect id={id} value={value} names={names} onValueChange={onChange} noneLabel={tc("default")} />
      ) : (
        <p id={id} className={value ? "text-sm font-medium font-mono" : "text-sm text-muted-foreground"}>
          {value || tc("default")}
        </p>
      )}
    </div>
  );
}
