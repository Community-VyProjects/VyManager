"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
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
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { HostMappingModal } from "./HostMappingModal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { failedSaveMessage } from "./save-results";

interface Props {
  config: SystemConfig;
  isReadOnly: boolean;
  onRefresh: () => void;
}

export function HostMappingPanel({ config, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemGeneral");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const [modalKey, setModalKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaticHostEntry | null>(null);
  // The subject outlives close so the dialog text does not flip during the animation.
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openModal = (entry: StaticHostEntry | null) => {
    setEditing(entry);
    setModalKey((k) => k + 1);
    setModalOpen(true);
  };

  const askDelete = (hostname: string) => {
    setDeleteTarget(hostname);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    const staged = beginSave();
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await systemSettingsService.deleteStaticHost(deleteTarget);
      const refused = failedSaveMessage(result, t("hostMap.deleteFailedDetail"));
      if (refused) {
        setDeleteError(refused);
        return;
      }
      if (staged()) toast.staged(t("hostMap.removed"));
      setDeleteOpen(false);
      onRefresh();
    } catch (err) {
      setDeleteError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5" />
              {t("hostMap.title")}
            </CardTitle>
            <CardDescription>{t("hostMap.description")}</CardDescription>
          </div>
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

      <SettingsConfirmDialog
        open={deleteOpen}
        title={t("hostMap.removeTitle")}
        description={t.rich("hostMap.removeConfirm", {
          name: deleteTarget ?? "",
          strong: (chunks) => <strong>{chunks}</strong>,
        })}
        actionLabel={tc("remove")}
        busyLabel={tc("removing")}
        busy={deleting}
        error={deleteError}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </Card>
  );
}
