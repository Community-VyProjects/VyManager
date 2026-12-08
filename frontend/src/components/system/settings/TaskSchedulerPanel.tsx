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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Clock, Edit2, Plus, Trash2 } from "lucide-react";
import {
  leafText,
  systemSettingsService,
  type SystemConfig,
  type SystemCapabilities,
  type TaskSchedulerTask,
  type TaskValues,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { failedSaveMessage } from "./save-results";
import { taskProblem } from "./login-form";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

interface TaskModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = add a task */
  task: TaskSchedulerTask | null;
  /** Configured task names, refused on add. */
  existingNames: string[];
  onSuccess: () => void;
}

/** The panel passes a fresh `key` on every open, so the fields seed from the props. */
function TaskModal({ open, onOpenChange, task, existingNames, onSuccess }: TaskModalProps) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const { toast } = useToast();
  const [name, setName] = useState(task?.name ?? "");
  const [values, setValues] = useState<TaskValues>({
    crontabSpec: leafText(task?.crontab_spec),
    interval: leafText(task?.interval),
    executablePath: leafText(task?.executable_path),
    executableArguments: leafText(task?.executable_arguments),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<TaskValues>) => setValues((prev) => ({ ...prev, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async () => {
    const staged = beginSave();
    setError(null);
    const problem = taskProblem({ name, interval: values.interval }, task ? null : existingNames);
    if (problem) {
      setError(t(`scheduler.${problem}`));
      return;
    }
    setSaving(true);
    try {
      const result = await systemSettingsService.saveTask(task?.name ?? name.trim(), task, values);
      const refused = failedSaveMessage(result, task ? t("scheduler.updateFailed") : t("scheduler.createFailed"));
      if (refused) {
        setError(refused);
        return;
      }
      if (staged()) toast.staged(task ? t("scheduler.updated") : t("scheduler.created"));
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{task ? t("scheduler.editTask") : t("scheduler.addTask")}</DialogTitle>
          <DialogDescription>
            {task ? t("scheduler.editingDescription", { name: task.name }) : t("scheduler.createDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <FormErrorLine message={error} />
          <div className="space-y-2">
            <Label htmlFor="task-name">{t("scheduler.taskName")}</Label>
            <Input
              id="task-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="backup-config"
              disabled={!!task}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="task-crontab">{t("scheduler.cronExpression")}</Label>
              <Input
                id="task-crontab"
                value={values.crontabSpec}
                // interval and crontab-spec exclude each other on the router
                onChange={(e) => update(e.target.value ? { crontabSpec: e.target.value, interval: "" } : { crontabSpec: "" })}
                placeholder="0 2 * * *"
                className="font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground">{t("scheduler.cronHint")}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="task-interval">{t("scheduler.interval")}</Label>
              <Input
                id="task-interval"
                value={values.interval}
                onChange={(e) => update(e.target.value ? { interval: e.target.value, crontabSpec: "" } : { interval: "" })}
                placeholder="1d, 4h, 30m"
                className="font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground">{t("scheduler.intervalHint")}</p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="task-path">{t("scheduler.executablePath")}</Label>
            <Input
              id="task-path"
              value={values.executablePath}
              onChange={(e) => update({ executablePath: e.target.value })}
              placeholder="/config/scripts/backup.sh"
              className="font-mono text-sm"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="task-arguments">{t("scheduler.arguments")}</Label>
            <Input
              id="task-arguments"
              value={values.executableArguments}
              onChange={(e) => update({ executableArguments: e.target.value })}
              // eslint-disable-next-line vymanager/no-untranslated-text -- example value
              placeholder="--verbose --output /var/log/backup.log"
              className="font-mono text-sm"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? tc("saving") : task ? tc("saveChanges") : t("scheduler.createTask")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TaskSchedulerPanel({ config, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemSyslog");
  const tc = useTranslations("common");
  const { toast } = useToast();

  const [modalKey, setModalKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskSchedulerTask | null>(null);

  // The subject outlives close so the dialog text does not flip during the animation.
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const tasks = config.task_scheduler;

  const openModal = (task: TaskSchedulerTask | null) => {
    setEditingTask(task);
    setModalKey((k) => k + 1);
    setModalOpen(true);
  };

  const askDelete = (name: string) => {
    setDeleteTarget(name);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    const staged = beginSave();
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await systemSettingsService.deleteTask(deleteTarget);
      const refused = failedSaveMessage(result, t("scheduler.deleteFailed"));
      if (refused) {
        setDeleteError(refused);
        return;
      }
      if (staged()) toast.staged(t("scheduler.deleted"));
      setDeleteOpen(false);
      onRefresh();
    } catch (err) {
      setDeleteError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                {t("scheduler.title")}
              </CardTitle>
              <CardDescription>{t("scheduler.description")}</CardDescription>
            </div>
            {!isReadOnly && (
              <Button size="sm" onClick={() => openModal(null)}>
                <Plus className="h-4 w-4 mr-2" />{t("scheduler.addTask")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("name")}</TableHead>
                <TableHead>{t("scheduler.schedule")}</TableHead>
                <TableHead>{t("scheduler.executable")}</TableHead>
                <TableHead>{t("scheduler.arguments")}</TableHead>
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isReadOnly ? 4 : 5} className="text-center text-muted-foreground py-8">
                    {t("scheduler.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                tasks.map((task) => (
                  <TableRow key={task.name}>
                    <TableCell className="font-medium">{task.name}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {task.crontab_spec ? (
                        <span title={t("scheduler.cronExpressionTitle")}>{task.crontab_spec}</span>
                      ) : task.interval ? (
                        <span title={t("scheduler.interval")}>{task.interval}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs max-w-48 truncate">
                      {task.executable_path ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-xs max-w-32 truncate">
                      {task.executable_arguments ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    {!isReadOnly && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openModal(task)} aria-label={tc("edit")}>
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => askDelete(task.name)}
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
      </Card>

      <TaskModal
        key={modalKey}
        open={modalOpen}
        onOpenChange={setModalOpen}
        task={editingTask}
        existingNames={tasks.map((task) => task.name)}
        onSuccess={onRefresh}
      />

      <SettingsConfirmDialog
        open={deleteOpen}
        title={t("scheduler.deleteTitle")}
        description={t.rich("scheduler.deleteConfirm", {
          name: deleteTarget ?? "",
          strong: (chunks) => <strong>{chunks}</strong>,
        })}
        actionLabel={tc("delete")}
        busyLabel={tc("deleting")}
        busy={deleting}
        error={deleteError}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
