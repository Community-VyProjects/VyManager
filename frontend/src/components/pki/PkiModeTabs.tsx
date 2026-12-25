"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type PkiMode = "import" | "acme" | "generate";

interface PkiModeTabsProps {
  mode: PkiMode;
  onModeChange: (mode: PkiMode) => void;
  importFields: ReactNode;
  /** Certificates only. */
  acmeFields?: ReactNode;
  generateFields: ReactNode;
}

/** The ways to add an item, one tab each. */
export function PkiModeTabs({ mode, onModeChange, importFields, acmeFields, generateFields }: PkiModeTabsProps) {
  const t = useTranslations("pki");
  return (
    <Tabs value={mode} onValueChange={(v) => onModeChange(v as PkiMode)}>
      <TabsList className="w-full">
        <TabsTrigger value="import" className="flex-1">{t("shared.import")}</TabsTrigger>
        {acmeFields && <TabsTrigger value="acme" className="flex-1">ACME</TabsTrigger>}
        <TabsTrigger value="generate" className="flex-1">{t("shared.generate")}</TabsTrigger>
      </TabsList>
      <TabsContent value="import" className="mt-4 space-y-4">{importFields}</TabsContent>
      {acmeFields && <TabsContent value="acme" className="mt-4 space-y-4">{acmeFields}</TabsContent>}
      <TabsContent value="generate" className="mt-4 space-y-4">{generateFields}</TabsContent>
    </Tabs>
  );
}
