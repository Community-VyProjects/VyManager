"use client";

import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { PendingOperation } from "@/lib/api/pending";
import { cn } from "@/lib/utils";
import { operationParts, type CommandPart } from "./pending-changes";

/** A long word of a command: its start and end, and a control that shows all of it. */
function LongPart({ part }: { part: CommandPart }) {
  const t = useTranslations("configChanges.pending");
  const [whole, setWhole] = useState(false);
  return (
    <>
      {whole ? part.text : part.short}{" "}
      <Button
        type="button"
        variant="link"
        className="h-auto p-0 align-baseline font-sans text-xs select-none"
        onClick={() => setWhole((was) => !was)}
        aria-expanded={whole}
      >
        {whole ? t("hideValue") : t("showValue", { count: part.length })}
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
        <li key={index} className="pl-4 -indent-4 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {operationParts(operation).map((part, at) => (
            <Fragment key={at}>
              {at > 0 && " "}
              {part.short === null ? part.text : <LongPart part={part} />}
            </Fragment>
          ))}
        </li>
      ))}
    </ul>
  );
}
