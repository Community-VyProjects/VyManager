"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { IsisCapabilities, IsisFrrGlobal, IsisWriteService } from "@/lib/api/isis";
import {
  ISIS_SPLIT_LEVELS,
  isisPriorityLimitFreeLevels,
  isisPriorityLimitProblem,
  isisRemotePrefixListFreeLevels,
  isisRemotePrefixListProblem,
  isisTiebreakerIndex,
  isisTiebreakerProblem,
  type IsisProblem,
} from "@/lib/api/isis-save-ops";
import { NONE_SENTINEL } from "@/lib/named-list-select-options";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { useIsisProblemText } from "./useIsisProblemText";

interface IsisFrrCardProps {
  frr: IsisFrrGlobal;
  capabilities: IsisCapabilities;
  prefixListNames: string[];
  /** Sends each change: the global service, or one VRF's. */
  service: IsisWriteService;
  canEdit: boolean;
  /** Blocks every change (IS-IS not configured yet); checked again before each confirm. */
  setupProblem: IsisProblem | null;
  /** Opens the Cancel / Apply dialog; ``run`` commits and reloads. */
  onConfirm: (confirm: PageConfirmAction) => void;
  /** A save or reload runs on the page: no change may start beside it. */
  busy: boolean;
  reload: () => Promise<void>;
}

/** Select value for a level, with ``NONE_SENTINEL`` standing for "all levels" (null). */
const toLevelValue = (level: string | null) => level ?? NONE_SENTINEL;
const fromLevelValue = (value: string) => (value === NONE_SENTINEL ? null : value);

/** Global LFA controls. Each change goes through a confirm dialog that shows a failed commit. */
export function IsisFrrCard({
  frr,
  capabilities,
  prefixListNames,
  service,
  canEdit,
  setupProblem,
  onConfirm,
  busy,
  reload,
}: IsisFrrCardProps) {
  const t = useTranslations("isis");
  const tc = useTranslations("common");
  const problemText = useIsisProblemText();
  const priorities = capabilities.lfa_priority_limit_values;
  const tbTypes = capabilities.lfa_tiebreaker_values;

  const [plPriority, setPlPriority] = useState(priorities[0] ?? "");
  const [plLevel, setPlLevel] = useState<string>(ISIS_SPLIT_LEVELS[0]);
  const [tiebreakerTypeDraft, setTiebreakerTypeDraft] = useState(tbTypes[0] ?? "");
  const [tiebreakerIndexDraft, setTiebreakerIndexDraft] = useState("");
  const [tiebreakerLevelDraft, setTiebreakerLevelDraft] = useState<string>(ISIS_SPLIT_LEVELS[0]);
  const [rplName, setRplName] = useState("");
  const [rplLevel, setRplLevel] = useState<string>(NONE_SENTINEL);
  const [error, setError] = useState<string | null>(null);

  // verify: one priority-limit per level; Add offers only free levels.
  const plLevels = isisPriorityLimitFreeLevels(frr.lfa_priority_limit);
  const plLevelShown = plLevels.includes(plLevel) ? plLevel : plLevels[0] ?? "";
  const levelText = (level: string | null) => level ?? t("advanced.allLevels");
  // A bare priority-limit / tiebreaker has no level; FRR ignores it, so it is not "all levels".
  const bareLevelText = (level: string | null) => level ?? t("advanced.noLevelInactive");

  // verify counts remote prefix-list names: once one exists, only its free levels can be added.
  const rplExisting = frr.lfa_remote_prefix_list[0]?.prefix_list ?? null;
  const rplLevels = isisRemotePrefixListFreeLevels(frr.lfa_remote_prefix_list).map(toLevelValue);
  const rplLevelShown = rplLevels.includes(rplLevel) ? rplLevel : rplLevels[0] ?? "";
  const rplNameShown = rplExisting ?? rplName;

  /** Shows a save check, or opens the confirm dialog. */
  const ask = (
    problem: IsisProblem | null,
    description: string,
    confirmLabel: string,
    commit: () => Promise<unknown>,
    destructive = false,
  ) => {
    const blocked = setupProblem ?? problem;
    if (blocked) {
      setError(problemText(blocked));
      return;
    }
    setError(null);
    onConfirm({
      title: t("confirm.title"),
      description,
      confirmLabel,
      failedMessage: t("confirm.failed"),
      destructive,
      run: async () => {
        await commit();
        await reload();
      },
    });
  };

  const levelSelect = (id: string, value: string, onChange: (v: string) => void, levels: readonly string[]) => (
    <Select value={value} onValueChange={onChange} disabled={busy}>
      <SelectTrigger id={id} className="h-8 w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {levels.map((l) => (
          <SelectItem key={l} value={l}>{levelText(fromLevelValue(l))}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const removeButton = (onClick: () => void) =>
    canEdit && (
      <button type="button" aria-label={tc("delete")} disabled={busy} onClick={onClick} className="ml-1 hover:text-destructive disabled:opacity-50">
        <X className="h-3 w-3" />
      </button>
    );

  // The bare node covers every level, so it and the per-level nodes exclude each other on screen.
  const perLevelOn = frr.lfa_load_sharing_disable_level1 || frr.lfa_load_sharing_disable_level2;
  const loadSharing: { level: string | null; id: string; label: string; on: boolean; disabled: boolean }[] = [
    { level: null, id: "isis-lfa-ls-all", label: t("advanced.disableLoadSharingAll"),
      on: frr.lfa_load_sharing_disable, disabled: perLevelOn },
    { level: "level-1", id: "isis-lfa-ls-l1", label: t("advanced.disableLoadSharingL1"),
      on: frr.lfa_load_sharing_disable_level1, disabled: frr.lfa_load_sharing_disable },
    { level: "level-2", id: "isis-lfa-ls-l2", label: t("advanced.disableLoadSharingL2"),
      on: frr.lfa_load_sharing_disable_level2, disabled: frr.lfa_load_sharing_disable },
  ];

  const chip = "flex items-center gap-1 bg-secondary text-secondary-foreground text-xs px-2 py-0.5 rounded-md font-mono";

  return (
    <Card className="col-span-2">
      <CardContent className="p-6 space-y-4">
        <h3 className="font-semibold">{t("advanced.fastRerouteLfa")}</h3>

        <FormErrorLine message={error} />

        <div className="flex flex-wrap gap-4">
          {loadSharing.map(({ level, id, label, on, disabled }) => (
            <div key={id} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={on}
                disabled={!canEdit || busy || disabled}
                onCheckedChange={(v) =>
                  ask(
                    null,
                    t(v === true ? "confirm.loadSharingDisable" : "confirm.loadSharingEnable", { level: levelText(level) }),
                    tc("apply"),
                    () => service.setFrrLoadSharingDisable(frr, level, v === true),
                  )
                }
              />
              <Label htmlFor={id}>{label}</Label>
            </div>
          ))}
        </div>

        <div>
          <p className="text-xs text-muted-foreground mb-2">{t("advanced.priorityLimit")}</p>
          <div className="flex flex-wrap gap-1 mb-2">
            {frr.lfa_priority_limit.map((e) => (
              <span key={`${e.priority}|${e.level ?? ""}`} className={chip}>
                {e.priority} {bareLevelText(e.level)}
                {removeButton(() => ask(
                  null,
                  t("confirm.removePriorityLimit", { name: e.priority, level: bareLevelText(e.level) }),
                  tc("remove"),
                  () => service.removeFrrPriorityLimit(frr.lfa_priority_limit, e),
                  true,
                ))}
              </span>
            ))}
          </div>
          {canEdit && plLevels.length > 0 && (
            <div className="flex flex-wrap gap-2 items-end">
              <div className="space-y-1">
                <Label htmlFor="isis-pl-priority" className="text-xs">{t("advanced.priorityLimit")}</Label>
                <Select value={plPriority} onValueChange={setPlPriority} disabled={busy}>
                  <SelectTrigger id="isis-pl-priority" className="h-8 w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {priorities.map((p) => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="isis-pl-level" className="text-xs">{t("fields.level")}</Label>
                {levelSelect("isis-pl-level", plLevelShown, setPlLevel, plLevels)}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !plPriority || !plLevelShown}
                onClick={() => ask(
                  isisPriorityLimitProblem(frr.lfa_priority_limit, plLevelShown),
                  t("confirm.addPriorityLimit", { name: plPriority, level: plLevelShown }),
                  tc("apply"),
                  () => service.addFrrPriorityLimit(plPriority, plLevelShown),
                )}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                {tc("add")}
              </Button>
            </div>
          )}
        </div>

        <div>
          <p className="text-xs text-muted-foreground mb-2">{t("advanced.tiebreaker")}</p>
          <div className="flex flex-wrap gap-1 mb-2">
            {frr.lfa_tiebreaker.map((e) => (
              <span key={`${e.tb_type}|${e.index}|${e.level ?? ""}`} className={chip}>
                {e.tb_type} {e.index} {bareLevelText(e.level)}
                {removeButton(() => ask(
                  null,
                  t("confirm.removeTiebreaker", { name: e.tb_type, index: e.index, level: bareLevelText(e.level) }),
                  tc("remove"),
                  () => service.removeFrrTiebreaker(frr.lfa_tiebreaker, e),
                  true,
                ))}
              </span>
            ))}
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2 items-end">
              <div className="space-y-1">
                <Label htmlFor="isis-tb-type" className="text-xs">{t("advanced.type")}</Label>
                <Select value={tiebreakerTypeDraft} onValueChange={setTiebreakerTypeDraft} disabled={busy}>
                  <SelectTrigger id="isis-tb-type" className="h-8 w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tbTypes.map((v) => (
                      <SelectItem key={v} value={v}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <NumberField
                id="isis-tb-index"
                label={t("advanced.index")}
                value={tiebreakerIndexDraft}
                onChange={setTiebreakerIndexDraft}
                range={capabilities.ranges.tiebreaker_index}
                disabled={busy}
                className="space-y-1"
                labelClassName="text-xs"
                inputClassName="h-8 w-24"
              />
              <div className="space-y-1">
                <Label htmlFor="isis-tb-level" className="text-xs">{t("fields.level")}</Label>
                {levelSelect("isis-tb-level", tiebreakerLevelDraft, setTiebreakerLevelDraft, ISIS_SPLIT_LEVELS)}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !tiebreakerTypeDraft}
                onClick={() => {
                  const index = isisTiebreakerIndex(frr.lfa_tiebreaker, tiebreakerTypeDraft, tiebreakerIndexDraft);
                  ask(
                    isisTiebreakerProblem(frr.lfa_tiebreaker, tiebreakerTypeDraft, tiebreakerIndexDraft, tiebreakerLevelDraft, capabilities.ranges),
                    t("confirm.addTiebreaker", { name: tiebreakerTypeDraft, index, level: tiebreakerLevelDraft }),
                    tc("apply"),
                    () => service.addFrrTiebreaker(frr.lfa_tiebreaker, tiebreakerTypeDraft, tiebreakerIndexDraft, tiebreakerLevelDraft),
                  );
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                {tc("add")}
              </Button>
            </div>
          )}
        </div>

        <div>
          <p className="text-xs text-muted-foreground mb-2">{t("advanced.remotePrefixList")}</p>
          <div className="flex flex-wrap gap-1 mb-2">
            {frr.lfa_remote_prefix_list.map((e) => (
              <span key={`${e.prefix_list}|${e.level ?? ""}`} className={chip}>
                {e.prefix_list} {levelText(e.level)}
                {removeButton(() => ask(
                  null,
                  t("confirm.removeRemotePrefixList", { name: e.prefix_list, level: levelText(e.level) }),
                  tc("remove"),
                  () => service.removeFrrRemotePrefixList(frr.lfa_remote_prefix_list, e),
                  true,
                ))}
              </span>
            ))}
          </div>
          {canEdit && rplLevels.length > 0 && (
            <div className="flex flex-wrap gap-2 items-end">
              <div className="space-y-1 w-48">
                <Label htmlFor="isis-rpl-name" className="text-xs">{t("advanced.prefixList")}</Label>
                <NamedListSelect
                  id="isis-rpl-name"
                  value={rplNameShown}
                  names={prefixListNames}
                  onValueChange={setRplName}
                  disabled={busy || rplExisting !== null}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="isis-rpl-level" className="text-xs">{t("fields.level")}</Label>
                {levelSelect("isis-rpl-level", rplLevelShown, setRplLevel, rplLevels)}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !rplLevelShown}
                onClick={() => {
                  const level = fromLevelValue(rplLevelShown);
                  ask(
                    isisRemotePrefixListProblem(frr.lfa_remote_prefix_list, rplNameShown, level),
                    t("confirm.addRemotePrefixList", { name: rplNameShown, level: levelText(level) }),
                    tc("apply"),
                    () => service.addFrrRemotePrefixList(rplNameShown, level),
                  );
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                {tc("add")}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
