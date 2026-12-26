"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Edit2 } from "lucide-react";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { caughtMessage } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/api/system-settings";
import { failedSaveMessage } from "@/lib/failed-save-message";
import type { NumberRange } from "@/lib/validators/number-range";

/** The save runner of `useSettingsSave`, handed to dialogs and rows that share one busy state. */
export type SettingsRun = ReturnType<typeof useSettingsSave>["run"];

/**
 * The one save of every system settings control: sends, shows a refused commit or a thrown error
 * through `fail`, says "pending" only when something was staged, reloads the page config, and
 * answers whether it went through. The page's reload returns a promise; a save stays busy until it
 * landed, so nothing is edited, removed or reordered against the config from before the save.
 */
export function useSettingsSave(onRefresh: () => Promise<void>) {
  const tc = useTranslations("common");
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const run = async (send: () => Promise<VyOSResponse>, done: string, fail: (message: string) => void, fallback?: string) => {
    const staged = beginSave();
    setBusy(true);
    try {
      const refused = failedSaveMessage(await send(), fallback ?? tc("saveFailed"));
      if (refused) {
        fail(refused);
        return false;
      }
      if (staged()) toast.staged(done);
      await onRefresh();
      return true;
    } catch (err) {
      fail(caughtMessage(err, tc("unexpectedError")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** `run` as a `PageConfirmAction.run`: a refused or failed save throws its message, so the dialog stays open with it. */
  const confirmRun = async (send: () => Promise<VyOSResponse>, done: string, fallback?: string) => {
    let failure = "";
    const saved = await run(send, done, (message) => {
      failure = message;
    }, fallback);
    if (!saved) throw new Error(failure);
  };

  return { busy, run, confirmRun };
}

interface CardDraftOptions<T> {
  /** The card's values as loaded from the router. */
  loaded: T;
  /** The ops an edit sends; Save stays disabled while there are none. */
  opsOf: (before: T, after: T) => unknown[];
  save: (before: T, after: T) => Promise<VyOSResponse>;
  /** Translated save check of the draft, or null. */
  check: (draft: T) => string | null;
  savedToast: string;
  onRefresh: () => Promise<void>;
}

/** Draft state of an EditableCard: Edit copies the loaded values, Save sends one diffed commit. */
export function useCardDraft<T>({ loaded, opsOf, save, check, savedToast, onRefresh }: CardDraftOptions<T>) {
  const { busy, run } = useSettingsSave(onRefresh);
  const [draft, setDraft] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<T>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  const handleSave = async () => {
    if (!draft) return;
    const problem = check(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (await run(() => save(loaded, draft), savedToast, setError)) setDraft(null);
  };

  return {
    /** The draft while editing, else the loaded values. */
    shown: draft ?? loaded,
    editing: draft !== null,
    saving: busy,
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
  /** Page-level buttons beside Edit (remove the section, add an entry), hidden while editing. */
  actions?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}

/** A settings card whose fields are edited as a draft and saved in one commit. */
export function EditableCard({ title, description, card, canEdit, actions, id, className, children }: EditableCardProps) {
  const tc = useTranslations("common");
  return (
    <Card id={id} className={className}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {!card.editing && (actions || canEdit) && (
            <div className="flex gap-2">
              {actions}
              {canEdit && (
                <Button variant="outline" size="sm" onClick={card.onEdit}>
                  <Edit2 className="h-4 w-4 mr-2" />
                  {tc("edit")}
                </Button>
              )}
            </div>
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
        {/* Every field of the draft is locked while its save runs. */}
        <fieldset disabled={card.saving} className="space-y-4 min-w-0">
          {children}
        </fieldset>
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
  bounds,
  multiline = false,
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
  /** A whole number in these bounds: a numeric keypad (never ``type="number"``), the bounds as placeholder. */
  bounds?: NumberRange;
  /** A banner: a text area, shown with its line breaks. */
  multiline?: boolean;
  type?: "text" | "password";
  autoComplete?: string;
  /** Select the whole content on focus while it is exactly this text (a loaded secret mask). */
  selectAllWhen?: string;
}) {
  const tc = useTranslations("common");
  const hint = bounds ? tc("rangePlaceholder", { min: bounds.min, max: bounds.max }) : placeholder;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {editing && multiline ? (
        <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={hint} rows={3} />
      ) : editing ? (
        <Input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => {
            if (selectAllWhen !== undefined && e.target.value === selectAllWhen) e.target.select();
          }}
          placeholder={hint}
          inputMode={bounds ? "numeric" : undefined}
          autoComplete={autoComplete}
          className="font-mono text-sm"
        />
      ) : (
        <p
          id={id}
          className={
            value
              ? `text-sm font-medium font-mono break-all${multiline ? " whitespace-pre-wrap" : ""}`
              : "text-sm text-muted-foreground"
          }
        >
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

/** An interface leaf: the shared picker while editing (its empty item clears the leaf). */
export function InterfaceField({
  id,
  label,
  value,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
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
        <InterfaceSelect
          id={id}
          value={value}
          onValueChange={onChange}
          noneOption={{ label: tc("notSet"), value: "" }}
          className="font-mono text-sm"
        />
      ) : (
        <p id={id} className={value ? "text-sm font-medium font-mono" : "text-sm text-muted-foreground"}>
          {value || tc("notSet")}
        </p>
      )}
    </div>
  );
}

/** A VRF leaf: the shared VRF picker while editing (its empty item clears the leaf). */
export function VrfField({
  id,
  label,
  value,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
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
        <VrfSelect id={id} value={value} onValueChange={onChange} noneLabel={tc("default")} />
      ) : (
        <p id={id} className={value ? "text-sm font-medium font-mono" : "text-sm text-muted-foreground"}>
          {value || tc("default")}
        </p>
      )}
    </div>
  );
}

function Chips({ id, values }: { id: string; values: string[] }) {
  const tc = useTranslations("common");
  return values.length === 0 ? (
    <p id={id} className="text-sm text-muted-foreground">
      {tc("notConfigured")}
    </p>
  ) : (
    <div id={id} className="flex flex-wrap gap-2">
      {values.map((value) => (
        <Badge key={value} variant="secondary" className="font-mono">
          {value}
        </Badge>
      ))}
    </div>
  );
}

/** A multi-value interface leaf: the shared multi picker while editing, the names otherwise. */
export function InterfacesField({
  id,
  label,
  values,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  values: string[];
  editing: boolean;
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {editing ? <InterfaceMultiSelect id={id} values={values} onChange={onChange} /> : <Chips id={id} values={values} />}
    </div>
  );
}

/**
 * A multi-value text leaf: the shared chip editor while editing. `pending` is the text typed but not
 * yet added; the card folds it into the list when it saves (`withPendingValue`).
 */
export function ValuesField({
  id,
  label,
  values,
  pending,
  editing,
  onChange,
  onPendingChange,
  placeholder,
}: {
  id: string;
  label: string;
  values: string[];
  pending: string;
  editing: boolean;
  onChange: (values: string[]) => void;
  onPendingChange: (pending: string) => void;
  placeholder?: string;
}) {
  const tc = useTranslations("common");
  if (editing) {
    return (
      <MultiValueInput
        id={id}
        label={label}
        values={values}
        onChange={onChange}
        draft={pending}
        onDraftChange={onPendingChange}
        placeholder={placeholder}
        addLabel={tc("addValue", { label })}
        removeLabel={(value) => tc("removeValue", { value })}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Chips id={id} values={values} />
    </div>
  );
}
