"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Pencil, Save, X } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";

/**
 * One busy state for a screen of sections: every commit runs through `run`,
 * and `busy` is true while any of them (or the screen's own reload) does, so
 * two batches are never posted at once.
 */
export interface ScreenBusy {
  busy: boolean;
  run: <T>(work: () => Promise<T>) => Promise<T>;
}

/** `reloading`: the screen is re-reading the device. */
export function useScreenBusy(reloading = false): ScreenBusy {
  const [running, setRunning] = useState(0);
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    setRunning((count) => count + 1);
    try {
      return await work();
    } finally {
      setRunning((count) => count - 1);
    }
  }, []);
  return { busy: reloading || running > 0, run };
}

/**
 * Edit state of one Edit/Save section. `form` is null while not editing; the
 * open handler copies the loaded config in, so no effect mirrors props.
 * `problemText` turns a save check's result into the line the section shows.
 * With a `screen`, the commit counts into the screen's busy state.
 */
export function useSectionEditor<F, P>(failedText: string, problemText: (problem: P) => string, screen?: ScreenBusy) {
  const [form, setForm] = useState<F | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return {
    form,
    editing: form !== null,
    /** This section is committing: its inputs are locked. */
    saving,
    /** A commit or reload runs somewhere on the screen: nothing else may start. */
    busy: saving || (screen?.busy ?? false),
    error,
    /** A patch, or a function of the form as it is when the update lands (two updates in one event both count). */
    update: (patch: Partial<F> | ((form: F) => Partial<F>)) =>
      setForm((prev) => (prev === null ? prev : { ...prev, ...(typeof patch === "function" ? patch(prev) : patch) })),
    start: (loaded: F) => {
      setForm(loaded);
      setError(null);
    },
    cancel: () => {
      setForm(null);
      setError(null);
    },
    /** Shows a save check, or commits and leaves edit mode; a rejected commit stays open. */
    save: async (problem: P | null, commit: () => Promise<unknown>) => {
      if (problem) {
        setError(problemText(problem));
        return;
      }
      try {
        setSaving(true);
        setError(null);
        await (screen ? screen.run(commit) : commit());
        setForm(null);
      } catch (err) {
        setError(caughtMessage(err, failedText));
      } finally {
        setSaving(false);
      }
    },
  };
}

interface SectionActionsProps {
  editing: boolean;
  saving: boolean;
  /** Another commit or a reload runs: Edit and Save wait. */
  busy?: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}

/** The Edit, or Cancel and Save, buttons of a section. */
export function SectionActions({ editing, saving, busy = false, onEdit, onCancel, onSave }: SectionActionsProps) {
  const tc = useTranslations("common");
  if (!editing) {
    return (
      <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onEdit} disabled={busy || saving} aria-label={tc("edit")}>
        <Pencil className="h-3.5 w-3.5" />
      </Button>
    );
  }
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onCancel} disabled={saving} aria-label={tc("cancel")}>
        <X className="h-3.5 w-3.5" />
      </Button>
      <Button size="sm" className="h-7 px-2" onClick={onSave} disabled={busy || saving} aria-label={tc("save")}>
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
      </Button>
    </div>
  );
}

interface SectionCardProps extends SectionActionsProps {
  title: string;
  canEdit: boolean;
  error: string | null;
  className?: string;
  children: ReactNode;
}

/** A card whose fields are read-only until Edit; Save commits them in one batch. */
export function SectionCard({ title, canEdit, error, className, children, ...actions }: SectionCardProps) {
  return (
    <Card className={className}>
      <CardContent className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold">{title}</h3>
          {canEdit && <SectionActions {...actions} />}
        </div>
        {error && (
          <div className="mb-3">
            <FormErrorLine message={error} />
          </div>
        )}
        {children}
      </CardContent>
    </Card>
  );
}
