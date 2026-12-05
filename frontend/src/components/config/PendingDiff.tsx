"use client";

import { Fragment } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { PendingDiff, PendingDiffLine } from "@/lib/api/pending";
import { cn } from "@/lib/utils";
import { LongPart } from "./OperationList";
import { diffAuthors, diffLineKeys, diffOldValue, diffStatusKey, shortText, wordParts } from "./pending-changes";

/** The words of a line as a command writes them; a long value is shortened until asked for. */
function Words({ words }: { words: string[] }) {
  return (
    <>
      {wordParts(words).map((part, at) => (
        <Fragment key={at}>
          {at > 0 && " "}
          {part.cut === null ? part.text : <LongPart cut={part.cut} />}
        </Fragment>
      ))}
    </>
  );
}

const TONE: Record<PendingDiffLine["status"], string> = {
  added: "bg-green-500/10 text-green-800 dark:text-green-300",
  removed: "bg-red-500/10 text-red-800 dark:text-red-300",
  changed: "bg-yellow-500/15 text-yellow-900 dark:text-yellow-200",
  same: "text-muted-foreground",
};

const MARK: Record<PendingDiffLine["status"], string> = { added: "+", removed: "-", changed: "~", same: "" };

function Line({ line, diff }: { line: PendingDiffLine; diff: PendingDiff }) {
  const t = useTranslations("configChanges.pending");
  const locale = useLocale();
  const status = diffStatusKey(line.status);
  const old = diffOldValue(line);
  const authors = diffAuthors(line, diff);
  return (
    <li
      className={cn("relative rounded-sm py-0.5 pr-2 whitespace-pre-wrap [overflow-wrap:anywhere]", TONE[line.status])}
      style={{ paddingLeft: `${line.depth * 1.25 + 1.25}rem` }}
    >
      <span aria-hidden="true" className="absolute select-none" style={{ marginLeft: "-1rem" }}>{MARK[line.status]}</span>
      {status && <span className="sr-only">{t("diffLineStatus", { status: t(status) })}</span>}
      {line.more > 0 ? (
        <span className="italic">{t("diffMore", { count: line.more })}</span>
      ) : (
        <span className={cn(line.status === "removed" && "line-through decoration-red-500/60")}>
          <Words words={line.words} />
        </span>
      )}
      {line.status === "changed" && (
        <span className="ml-2 font-sans text-xs opacity-80">
          {old
            ? t.rich("diffWas", { value: shortText(old), old: (chunks) => <span className="font-mono">{chunks}</span> })
            : t("diffSecretChanged")}
        </span>
      )}
      {authors.length > 0 && (
        <span className="ml-2 font-sans text-xs text-muted-foreground">
          {new Intl.ListFormat(locale, { style: "narrow", type: "conjunction" }).format(
            authors.map((author) => (author.key === "authorNamed" ? author.name : t(author.key))),
          )}
        </span>
      )}
    </li>
  );
}

/**
 * The router's configuration as the pending changes would leave it: what they
 * add (green), remove (red) and change (yellow, with the value it replaces),
 * under the nodes they sit in. Unchanged entries beside them are counted, not shown.
 */
export function PendingDiffView({ diff, loading, error }: { diff: PendingDiff | null; loading: boolean; error: string | null }) {
  const t = useTranslations("configChanges.pending");
  if (error) {
    return <p role="alert" className="text-sm text-destructive whitespace-pre-wrap">{error}</p>;
  }
  if (!diff) {
    return loading ? (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("diffLoading")}
      </p>
    ) : null;
  }
  const differs = diff.lines.some((line) => line.status !== "same");
  const keys = diffLineKeys(diff.lines);
  // What was compared: none of the changes, when there are none or every one was left out.
  const compared = diff.changes.length > 0;
  return (
    <div className="space-y-2" aria-busy={loading}>
      {loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("diffLoading")}
        </p>
      )}
      {diff.left_out.length > 0 && (
        <p className="text-sm text-muted-foreground">{t("diffLeftOut", { count: diff.left_out.length })}</p>
      )}
      {differs ? (
        <ul className={cn("space-y-px font-mono text-xs", loading && "opacity-60")}>
          {diff.lines.map((line, index) => <Line key={keys[index]} line={line} diff={diff} />)}
        </ul>
      ) : compared ? (
        <p className="text-sm text-muted-foreground">{t("diffNothing")}</p>
      ) : diff.left_out.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      )}
    </div>
  );
}
