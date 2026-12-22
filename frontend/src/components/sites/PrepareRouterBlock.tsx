"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { generateApiKey, prepareRouterCommands, prepareRouterOpen } from "./sites-form";

interface PrepareRouterBlockProps {
  vyosVersion: string;
  /** What the form's API key field holds. */
  apiKey: string;
  /** The key this block generated last, or null when it has generated none. */
  generatedKey: string | null;
  /** A new key was generated: the form puts it in its API key field. */
  onGenerate: (apiKey: string) => void;
}

/**
 * "Prepare the router" in a form that adds an instance: the commands that enable the router's API
 * with a key generated here. The key lives in the form only; it is stored when the instance is saved.
 */
export function PrepareRouterBlock({ vyosVersion, apiKey, generatedKey, onGenerate }: PrepareRouterBlockProps) {
  const t = useTranslations("sites");
  const [copied, setCopied] = useState(false);
  const open = prepareRouterOpen(apiKey, generatedKey);
  const commands = prepareRouterCommands(vyosVersion, apiKey).join("\n");

  const handleCopy = async () => {
    if (!(await copyText(commands))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{t("prepareRouter.title")}</p>
        {!open && (
          <Button type="button" variant="outline" size="sm" onClick={() => onGenerate(generateApiKey())}>
            {t("prepareRouter.generate")}
          </Button>
        )}
      </div>
      {open && (
        <div className="relative">
          <pre className="rounded-lg bg-muted p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all pr-10">
            {commands}
          </pre>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="absolute top-2 right-2"
            title={t("prepareRouter.copy")}
            aria-label={t("prepareRouter.copy")}
            onClick={handleCopy}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </Button>
        </div>
      )}
    </div>
  );
}
