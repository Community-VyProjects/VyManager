"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { VrrpGroupRow } from "@/lib/site-dashboard";

/** One row per VRRP group across the site, with every router's state side by side. */
export function VrrpOverview({ groups }: { groups: VrrpGroupRow[] }) {
  const t = useTranslations("siteDashboard");
  if (groups.length === 0) return null;

  return (
    <div className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">{t("vrrp.title")}</h2>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("vrrp.group")}</TableHead>
              <TableHead>{t("vrrp.vrid")}</TableHead>
              <TableHead>{t("vrrp.routers")}</TableHead>
              <TableHead>{t("vrrp.health")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <TableRow key={g.key}>
                <TableCell className="font-medium">{g.name}</TableCell>
                <TableCell className="tabular-nums">{g.vrid ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {g.members.map((m) => (
                      <Badge
                        key={m.instance_id}
                        variant={
                          m.state?.toUpperCase() === "MASTER"
                            ? "default"
                            : m.state?.toUpperCase() === "FAULT"
                              ? "destructive"
                              : "secondary"
                        }
                        className="text-[11px]"
                      >
                        {m.router}: {m.state ?? "?"}
                        {m.priority != null && ` (${m.priority})`}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  {g.healthy ? (
                    <span className="flex items-center gap-1 text-xs text-green-500">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t("vrrp.ok")}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs text-red-500">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {g.masters === 0 ? t("vrrp.noMaster") : g.masters > 1 ? t("vrrp.splitBrain") : t("vrrp.fault")}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
