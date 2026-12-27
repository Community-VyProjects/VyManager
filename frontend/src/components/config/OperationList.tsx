"use client";

import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { PendingOperation } from "@/lib/api/pending";
import { cn } from "@/lib/utils";
import { operationParts, operationText, type CommandPart } from "./pending-changes";

/**
 * A long word of a command: its start and end, and a control that shows all of it.
 * The middle is only out of view, not out of the page, so that a command that is
 * selected and copied is the whole command; it is placed against its own line
 * (`relative` there), or it would add its height to whatever box scrolls.
 */
export function LongPart({ cut }: { cut: NonNullable<CommandPart["cut"]> }) {
  const t = useTranslations("configChanges.pending");
  const [whole, setWhole] = useState(false);
  return (
    <>
      {cut.start}
      {/* sr-only would fold runs of spaces and line breaks in what is copied: keep them. */}
      <span className={cn(!whole && "sr-only whitespace-pre-wrap!")}>{cut.middle}</span>
      {!whole && <span aria-hidden="true" className="select-none">…</span>}
      {cut.end}{" "}
      <Button
        type="button"
        variant="link"
        className="h-auto p-0 align-baseline indent-0 font-sans text-xs select-none"
        onClick={() => setWhole((was) => !was)}
        aria-expanded={whole}
      >
        {whole ? t("hideValue") : t("showValue", { count: cut.length })}
      </Button>
    </>
  );
}

/**
 * Operations as the CLI commands they stand for, one to a line. A command
 * that wraps is indented under its first line and breaks between words.
 */
export function OperationList({ operations, className }: { operations: PendingOperation[]; className?: string }) {
  return (
    <ul className={cn("space-y-0.5 text-xs font-mono", className)}>
      {operations.map((operation, index) => (
        // Keyed by the command too: another command at this place starts with its long words shortened.
        <li
          key={`${index} ${operationText(operation)}`}
          className="relative pl-4 -indent-4 whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {operationParts(operation).map((part, at) => (
            <Fragment key={at}>
              {at > 0 && " "}
              {part.cut === null ? part.text : <LongPart cut={part.cut} />}
            </Fragment>
          ))}
        </li>
      ))}
    </ul>
  );
}
