"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Edit, Minus, Plus } from "lucide-react";
import type { ConfigDiff } from "@/lib/api/config";
import { cn } from "@/lib/utils";
import { diffCommands, renderValue } from "./config-diff-commands";
import { pathText } from "./pending-changes";

/** Names, values and commands keep their spaces, and one with no space to break at still fits the box. */
const AS_WRITTEN = "whitespace-pre-wrap [overflow-wrap:anywhere]";

/**
 * The body of a config diff: summary badges, then added / removed / modified / commands tabs.
 * Fills its parent's height; the parent sets the size.
 */
export function ConfigDiffView({ diff }: { diff: ConfigDiff }) {
  const t = useTranslations("configChanges");
  const tc = useTranslations("common");
  const { added, removed, modified, summary } = diff;
  const hasAdded = summary.added > 0;
  const hasRemoved = summary.removed > 0;
  const hasModified = summary.modified > 0;
  const defaultTab = hasAdded ? "added" : hasRemoved ? "removed" : hasModified ? "modified" : "commands";
  const commands = diffCommands(diff);

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      <div className="flex items-center gap-3 pb-3 flex-shrink-0">
        {hasAdded && (
          <Badge variant="outline" className="bg-green-500/10 text-green-600 border-green-500/20">
            <Plus className="h-3 w-3 mr-1" />
            {t("diff.addedBadge", { count: summary.added })}
          </Badge>
        )}
        {hasRemoved && (
          <Badge variant="outline" className="bg-red-500/10 text-red-600 border-red-500/20">
            <Minus className="h-3 w-3 mr-1" />
            {t("diff.removedBadge", { count: summary.removed })}
          </Badge>
        )}
        {hasModified && (
          <Badge variant="outline" className="bg-yellow-500/10 text-yellow-600 border-yellow-500/20">
            <Edit className="h-3 w-3 mr-1" />
            {t("diff.modifiedBadge", { count: summary.modified })}
          </Badge>
        )}
        {!hasAdded && !hasRemoved && !hasModified && (
          <span className="text-sm text-muted-foreground">{t("diff.noDifferences")}</span>
        )}
      </div>

      <Tabs defaultValue={defaultTab} className="flex-1 min-h-0 overflow-hidden flex flex-col">
        <TabsList className="grid w-full grid-cols-4 flex-shrink-0">
          <TabsTrigger value="added" disabled={!hasAdded}>
            {t("diff.tabAdded", { count: summary.added })}
          </TabsTrigger>
          <TabsTrigger value="removed" disabled={!hasRemoved}>
            {t("diff.tabRemoved", { count: summary.removed })}
          </TabsTrigger>
          <TabsTrigger value="modified" disabled={!hasModified}>
            {t("diff.tabModified", { count: summary.modified })}
          </TabsTrigger>
          <TabsTrigger value="commands">{t("diff.tabCommands")}</TabsTrigger>
        </TabsList>

        <TabsContent value="added" className="flex-1 min-h-0 overflow-hidden mt-3">
          <ScrollArea className="h-full">
            {added.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">{t("diff.noAdded")}</div>
            ) : (
              <div className={cn("space-y-3 pr-4", AS_WRITTEN)}>
                {added.map(({ path, value }, i) => (
                  <div key={i} className="p-3 rounded-lg bg-green-500/5 border border-green-500/20">
                    <div className="flex items-start gap-2">
                      <Plus className="h-4 w-4 text-green-600 mt-1 flex-shrink-0" />
                      <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-semibold text-green-600">{pathText(path)}</p>
                        <div className="mt-2 text-sm">{renderValue(value)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="removed" className="flex-1 min-h-0 overflow-hidden mt-3">
          <ScrollArea className="h-full">
            {removed.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">{t("diff.noRemoved")}</div>
            ) : (
              <div className={cn("space-y-3 pr-4", AS_WRITTEN)}>
                {removed.map(({ path, value }, i) => (
                  <div key={i} className="p-3 rounded-lg bg-red-500/5 border border-red-500/20">
                    <div className="flex items-start gap-2">
                      <Minus className="h-4 w-4 text-red-600 mt-1 flex-shrink-0" />
                      <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-semibold text-red-600">{pathText(path)}</p>
                        <div className="mt-2 text-sm line-through opacity-60">{renderValue(value)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="modified" className="flex-1 min-h-0 overflow-hidden mt-3">
          <ScrollArea className="h-full">
            {modified.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">{t("diff.noModified")}</div>
            ) : (
              <div className={cn("space-y-3 pr-4", AS_WRITTEN)}>
                {modified.map((change, i) => (
                  <div key={i} className="p-3 rounded-lg bg-yellow-500/5 border border-yellow-500/20">
                    <div className="flex items-start gap-2">
                      <Edit className="h-4 w-4 text-yellow-600 mt-1 flex-shrink-0" />
                      <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-semibold text-yellow-600">{pathText(change.path)}</p>
                        <div className="mt-2 space-y-2">
                          <div>
                            <span className="text-xs font-semibold text-red-600">{tc("inlineLabel", { label: t("diff.old") })}</span>
                            <div className="text-sm line-through opacity-60">{renderValue(change.old)}</div>
                          </div>
                          <div>
                            <span className="text-xs font-semibold text-green-600">{tc("inlineLabel", { label: t("diff.new") })}</span>
                            <div className="text-sm">{renderValue(change.new)}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="commands" className="flex-1 min-h-0 overflow-hidden mt-3">
          <ScrollArea className="h-full">
            {commands.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">{t("diff.noCommands")}</div>
            ) : (
              <div className={cn("space-y-1 pr-4", AS_WRITTEN)}>
                {commands.map((cmd, i) => (
                  <div
                    key={i}
                    className={cn(
                      "px-3 py-1.5 rounded font-mono text-sm",
                      cmd.startsWith("set")
                        ? "bg-green-500/5 text-green-700 dark:text-green-400"
                        : "bg-red-500/5 text-red-700 dark:text-red-400",
                    )}
                  >
                    {cmd}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );
}
