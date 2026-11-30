"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Minus, Edit, FileJson } from "lucide-react";
import type { ConfigDiff } from "@/lib/api/config";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

function expandSetCommands(pathParts: string[], value: unknown): string[] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([k, v]) => expandSetCommands([...pathParts, k], v));
  }
  const pathStr = pathParts.join(" ");
  const valStr = formatCLIValue(value);
  return [`set ${pathStr}${valStr ? " " + valStr : ""}`];
}

function expandDeleteCommands(pathParts: string[], value: unknown): string[] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return [`delete ${pathParts.join(" ")}`];
  }
  const pathStr = pathParts.join(" ");
  const valStr = formatCLIValue(value);
  return [`delete ${pathStr}${valStr ? " " + valStr : ""}`];
}

function formatCLIValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value);
  if (/\s|'/.test(str)) return `'${str.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  return str;
}

function generateCommands(
  section: Record<string, unknown>,
  paths: string[][],
  type: "added" | "removed" | "modified",
): string[] {
  return Object.entries(section).flatMap(([dotPath, value], i) => {
    // Prefer structured path segments (unambiguous for dotted tag names) over
    // splitting the dotted key on ".".
    const pathParts = paths[i] && paths[i].length > 0 ? paths[i] : dotPath.split(".");
    if (type === "modified") return expandSetCommands(pathParts, (value as { old: unknown; new: unknown }).new);
    if (type === "added") return expandSetCommands(pathParts, value);
    return expandDeleteCommands(pathParts, value);
  });
}

interface ConfigDiffModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: ConfigDiff | null;
}

export function ConfigDiffModal({ open, onOpenChange, diff }: ConfigDiffModalProps) {
  const t = useTranslations("configChanges");
  if (!diff) return null;

  const { added, removed, modified, added_paths, removed_paths, modified_paths, summary } = diff;
  const hasAdded = summary.added > 0;
  const hasRemoved = summary.removed > 0;
  const hasModified = summary.modified > 0;

  const renderValue = (value: unknown, depth: number = 0): ReactNode => {
    const indent = depth * 16;

    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return (
        <div style={{ marginLeft: `${indent}px` }}>
          {Object.entries(value).map(([key, val]) => (
            <div key={key} className="my-1">
              <span className="text-blue-600 dark:text-blue-400 font-mono">{key}:</span>
              {typeof val === "object" && val !== null ? (
                renderValue(val, depth + 1)
              ) : (
                <span className="ml-2 text-foreground font-mono">{String(val)}</span>
              )}
            </div>
          ))}
        </div>
      );
    } else if (Array.isArray(value)) {
      return (
        <div style={{ marginLeft: `${indent}px` }} className="text-foreground font-mono">
          [{value.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(", ")}]
        </div>
      );
    } else {
      return <span className="text-foreground font-mono">{String(value)}</span>;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileJson className="h-5 w-5" />
            {t("diff.title")}
          </DialogTitle>
          <DialogDescription>
            {t("diff.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-4 py-2">
          {hasAdded && (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-green-500/10 text-green-600 border-green-500/20">
                <Plus className="h-3 w-3 mr-1" />
                {t("diff.addedBadge", { count: summary.added })}
              </Badge>
            </div>
          )}
          {hasRemoved && (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-red-500/10 text-red-600 border-red-500/20">
                <Minus className="h-3 w-3 mr-1" />
                {t("diff.removedBadge", { count: summary.removed })}
              </Badge>
            </div>
          )}
          {hasModified && (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-yellow-500/10 text-yellow-600 border-yellow-500/20">
                <Edit className="h-3 w-3 mr-1" />
                {t("diff.modifiedBadge", { count: summary.modified })}
              </Badge>
            </div>
          )}
        </div>

        <Tabs defaultValue={hasAdded ? "added" : hasRemoved ? "removed" : hasModified ? "modified" : "commands"} className="flex-1 overflow-hidden flex flex-col">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="added" disabled={!hasAdded}>
              {t("diff.tabAdded", { count: summary.added })}
            </TabsTrigger>
            <TabsTrigger value="removed" disabled={!hasRemoved}>
              {t("diff.tabRemoved", { count: summary.removed })}
            </TabsTrigger>
            <TabsTrigger value="modified" disabled={!hasModified}>
              {t("diff.tabModified", { count: summary.modified })}
            </TabsTrigger>
            <TabsTrigger value="commands">
              {t("diff.tabCommands")}
            </TabsTrigger>
          </TabsList>

          {/* Added Tab */}
          <TabsContent value="added" className="flex-1 overflow-hidden mt-4">
            <ScrollArea className="h-[calc(80vh-280px)]">
              {Object.keys(added).length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {t("diff.noAdded")}
                </div>
              ) : (
                <div className="space-y-3 pr-4">
                  {Object.entries(added).map(([path, value]) => (
                    <div
                      key={path}
                      className="p-3 rounded-lg bg-green-500/5 border border-green-500/20"
                    >
                      <div className="flex items-start gap-2">
                        <Plus className="h-4 w-4 text-green-600 mt-1 flex-shrink-0" />
                        <div className="flex-1 overflow-hidden">
                          <p className="text-sm font-semibold text-green-600 break-all">
                            {path}
                          </p>
                          <div className="mt-2 text-sm">
                            {renderValue(value)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </TabsContent>

          {/* Removed Tab */}
          <TabsContent value="removed" className="flex-1 overflow-hidden mt-4">
            <ScrollArea className="h-[calc(80vh-280px)]">
              {Object.keys(removed).length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {t("diff.noRemoved")}
                </div>
              ) : (
                <div className="space-y-3 pr-4">
                  {Object.entries(removed).map(([path, value]) => (
                    <div
                      key={path}
                      className="p-3 rounded-lg bg-red-500/5 border border-red-500/20"
                    >
                      <div className="flex items-start gap-2">
                        <Minus className="h-4 w-4 text-red-600 mt-1 flex-shrink-0" />
                        <div className="flex-1 overflow-hidden">
                          <p className="text-sm font-semibold text-red-600 break-all">
                            {path}
                          </p>
                          <div className="mt-2 text-sm line-through opacity-60">
                            {renderValue(value)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </TabsContent>

          {/* Modified Tab */}
          <TabsContent value="modified" className="flex-1 overflow-hidden mt-4">
            <ScrollArea className="h-[calc(80vh-280px)]">
              {Object.keys(modified).length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {t("diff.noModified")}
                </div>
              ) : (
                <div className="space-y-3 pr-4">
                  {(Object.entries(modified) as [string, { old: unknown; new: unknown }][]).map(([path, change]) => (
                    <div
                      key={path}
                      className="p-3 rounded-lg bg-yellow-500/5 border border-yellow-500/20"
                    >
                      <div className="flex items-start gap-2">
                        <Edit className="h-4 w-4 text-yellow-600 mt-1 flex-shrink-0" />
                        <div className="flex-1 overflow-hidden">
                          <p className="text-sm font-semibold text-yellow-600 break-all">
                            {path}
                          </p>
                          <div className="mt-2 space-y-2">
                            <div>
                              <span className="text-xs font-semibold text-red-600">{t("diff.old")}</span>
                              <div className="text-sm line-through opacity-60">
                                {renderValue(change.old)}
                              </div>
                            </div>
                            <div>
                              <span className="text-xs font-semibold text-green-600">{t("diff.new")}</span>
                              <div className="text-sm">
                                {renderValue(change.new)}
                              </div>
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

          {/* Commands Tab */}
          <TabsContent value="commands" className="flex-1 overflow-hidden mt-4">
            <ScrollArea className="h-[calc(80vh-280px)]">
              {(() => {
                const cmds = [
                  ...generateCommands(added, added_paths, "added"),
                  ...generateCommands(modified, modified_paths, "modified"),
                  ...generateCommands(removed, removed_paths, "removed"),
                ];
                return cmds.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">{t("diff.noCommands")}</div>
                ) : (
                  <div className="space-y-1 pr-4">
                    {cmds.map((cmd, i) => (
                      <div
                        key={i}
                        className={cn(
                          "px-3 py-1.5 rounded font-mono text-sm",
                          cmd.startsWith("set")
                            ? "bg-green-500/5 text-green-700 dark:text-green-400"
                            : "bg-red-500/5 text-red-700 dark:text-red-400"
                        )}
                      >
                        {cmd}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
