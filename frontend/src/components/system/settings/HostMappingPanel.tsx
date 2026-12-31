"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Edit2, MapPin, Plus, Trash2 } from "lucide-react";
import {
  systemSettingsService,
  type StaticHostEntry,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { HostMappingModal } from "./HostMappingModal";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { useSettingsSave } from "./EditableCard";

interface Props {
  config: SystemConfig;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

export function HostMappingPanel({ config, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const [modalKey, setModalKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaticHostEntry | null>(null);
  // The action outlives close so the dialog text does not flip during the animation.
  const [confirm, setConfirm] = useState<PageConfirmAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { confirmRun } = useSettingsSave(onRefresh);

  const openModal = (entry: StaticHostEntry | null) => {
    setEditing(entry);
    setModalKey((k) => k + 1);
    setModalOpen(true);
  };

  const askDelete = (hostname: string) => {
    setConfirm({
      title: t("hostMap.removeTitle"),
      description: t.rich("hostMap.removeConfirm", { name: hostname, strong: (chunks) => <strong>{chunks}</strong> }),
      confirmLabel: tc("remove"),
      failedMessage: tc("deleteFailed"),
      destructive: true,
      run: () => confirmRun(() => systemSettingsService.deleteStaticHost(hostname), t("hostMap.removed"), tc("deleteFailed")),
    });
    setConfirmOpen(true);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            {t("hostMap.title")}
          </CardTitle>
          {!isReadOnly && (
            <Button size="sm" onClick={() => openModal(null)}>
              <Plus className="h-4 w-4 mr-2" />
              {t("hostMap.addMapping")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("general.hostname")}</TableHead>
              <TableHead>{t("hostMap.ipAddress")}</TableHead>
              <TableHead>{t("hostMap.aliases")}</TableHead>
              {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {config.static_host_mapping.length === 0 ? (
              <TableRow>
                <TableCell colSpan={isReadOnly ? 3 : 4} className="text-center text-muted-foreground py-6">
                  {t("hostMap.empty")}
                </TableCell>
              </TableRow>
            ) : (
              config.static_host_mapping.map((entry) => (
                <TableRow key={entry.hostname}>
                  <TableCell className="font-mono">{entry.hostname}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {entry.inet.length > 0 ? entry.inet.map((ip) => (
                        <Badge key={ip} variant="outline" className="font-mono text-xs">
                          {ip}
                        </Badge>
                      )) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {entry.aliases.map((a) => (
                        <Badge key={a} variant="outline" className="font-mono text-xs">
                          {a}
                        </Badge>
                      ))}
                      {entry.aliases.length === 0 && (
                        <span className="text-muted-foreground text-xs">{tc("none")}</span>
                      )}
                    </div>
                  </TableCell>
                  {!isReadOnly && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openModal(entry)} aria-label={tc("edit")}>
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => askDelete(entry.hostname)}
                          aria-label={tc("delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>

      <HostMappingModal
        key={modalKey}
        open={modalOpen}
        onOpenChange={setModalOpen}
        entry={editing}
        existingNames={config.static_host_mapping.map((h) => h.hostname)}
        onSuccess={onRefresh}
      />

      <PageConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} action={confirm} />
    </Card>
  );
}
