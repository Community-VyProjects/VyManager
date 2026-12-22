"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Plus, Search, RefreshCw, AlertCircle, ListFilter, Trash2, Pencil } from "lucide-react";
import {
  DndContext,
  type Announcements,
  type DragEndEvent,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  POLICY_LIST_SERVICES,
  type PolicyList,
  type PolicyListCapabilities,
  type PolicyListKind,
  type PolicyListRule,
} from "@/lib/api/policy-list";
import { reorderMoveCount } from "@/lib/api/prefix-list-save-ops";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import { CreatePolicyListModal } from "./CreatePolicyListModal";
import { EditPolicyListModal } from "./EditPolicyListModal";
import { PolicyListRuleModal } from "./PolicyListRuleModal";
import { PolicyListRuleRow } from "./PolicyListRuleRow";
import { PolicyListReorderBanner } from "./PolicyListReorderBanner";
import { KIND_FEATURE, KIND_MESSAGES, actionMessageKey } from "./policy-list-kinds";

type ModalKind = "createList" | "editList" | "createRule" | "editRule";

interface ModalState {
  kind: ModalKind;
  list: PolicyList | null;
  rule: PolicyListRule | null;
}

/** What a delete confirm removes: a list, or one rule of it. */
interface ConfirmSubject {
  list: string;
  rule: number | null;
}

/** The screen of one policy list family: its lists, the rules of the selected list, and their order. */
export function PolicyListContent({ kind }: { kind: PolicyListKind }) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const family = KIND_MESSAGES[kind];
  const service = POLICY_LIST_SERVICES[kind];
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(KIND_FEATURE[kind]);

  const [lists, setLists] = useState<PolicyList[]>([]);
  const [capabilities, setCapabilities] = useState<PolicyListCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** A failed first load replaces the screen; a failed re-read is a line above it. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadError, setReloadError] = useState<string | null>(null);

  const [selectedListName, setSelectedListName] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [ruleSearchQuery, setRuleSearchQuery] = useState("");

  // One modal at a time; the subject stays set after close so the text does not flip.
  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // The delete confirm; its action is built from the subject each render.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [reorderedRules, setReorderedRules] = useState<PolicyListRule[]>([]);
  const [savingReorder, setSavingReorder] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const applyConfig = useCallback(
    async (refresh: boolean) => {
      const [loaded, caps] = await Promise.all([service.getLists(refresh), service.getCapabilities()]);
      setLists(loaded);
      setCapabilities(caps);
      setReorderedRules([]);
      setReorderError(null);
    },
    [service],
  );

  const loadData = useCallback(async () => {
    try {
      await applyConfig(false);
      setLoadError(null);
    } catch (err) {
      setLoadError(caughtMessage(err, t(`kinds.${family}.loadFailed`)));
    } finally {
      setLoading(false);
    }
  }, [applyConfig, family, t]);

  /** Re-read from the device without swapping the screen (and open dialogs) for the spinner. */
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await applyConfig(true);
      setReloadError(null);
    } catch (err) {
      setReloadError(caughtMessage(err, t(`kinds.${family}.loadFailed`)));
    } finally {
      setRefreshing(false);
    }
  }, [applyConfig, family, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const retry = () => {
    setLoading(true);
    void loadData();
  };

  const selectedListData = lists.find((l) => l.name === selectedListName) ?? lists[0];
  const hasReorder = reorderedRules.length > 0;
  const currentRules = hasReorder ? reorderedRules : selectedListData?.rules || [];
  const writeDisabled = refreshing || savingReorder;
  const ruleCount = lists.reduce((count, list) => count + list.rules.length, 0);

  const filteredLists = lists.filter((list) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return list.name.toLowerCase().includes(query) || (list.description ?? "").toLowerCase().includes(query);
  });

  /** The action text the table shows, plus the raw values. */
  const ruleSearchText = (rule: PolicyListRule) => {
    const actionKey = actionMessageKey(rule.action);
    return [String(rule.rule_number), rule.description ?? "", rule.action, actionKey ? t(actionKey) : "", rule.regex ?? ""]
      .join("\n")
      .toLowerCase();
  };

  const filteredRules = currentRules.filter((rule) => {
    const query = ruleSearchQuery.trim().toLowerCase();
    if (!query) return true;
    return ruleSearchText(rule).includes(query);
  });

  const openModal = (modalKind: ModalKind, list: PolicyList | null = null, rule: PolicyListRule | null = null) => {
    if (!hasWrite) return;
    setModal({ kind: modalKind, list, rule });
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const pageConfirm = ({ list, rule }: ConfirmSubject): PageConfirmAction =>
    rule === null
      ? {
          title: t(`kinds.${family}.deleteList`),
          description: t(`kinds.${family}.deleteListConfirm`, { name: list }),
          confirmLabel: tc("delete"),
          failedMessage: t(`kinds.${family}.deleteListFailed`),
          destructive: true,
          run: answeredRun(() => service.deleteList(list), t(`kinds.${family}.deleteListFailed`)),
          onSuccess: () => {
            setSelectedListName((selected) => (selected === list ? null : selected));
            void reload();
          },
        }
      : {
          title: t("deleteRule"),
          description: t("deleteRuleConfirm", { number: rule, name: list }),
          confirmLabel: tc("delete"),
          failedMessage: t("deleteRuleFailed"),
          destructive: true,
          run: answeredRun(() => service.deleteRule(list, rule), t("deleteRuleFailed")),
          onSuccess: () => void reload(),
        };

  // The screen stays mounted across a reload: a subject the reload dropped closes the confirm.
  const confirmList = confirmSubject ? lists.find((l) => l.name === confirmSubject.list) : undefined;
  const subjectPresent =
    !!confirmList && (confirmSubject?.rule == null || confirmList.rules.some((r) => r.rule_number === confirmSubject.rule));
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const resetReorder = () => {
    setReorderedRules([]);
    setReorderError(null);
  };

  const dragAnnouncements: Announcements = {
    onDragStart: ({ active }) => tc("ruleDrag.start", { number: String(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? tc("ruleDrag.over", { number: String(active.id), target: String(over.id) })
        : tc("ruleDrag.overNone", { number: String(active.id) }),
    onDragEnd: ({ active, over }) =>
      over
        ? tc("ruleDrag.end", { number: String(active.id), target: String(over.id) })
        : tc("ruleDrag.endNone", { number: String(active.id) }),
    onDragCancel: ({ active }) => tc("ruleDrag.cancel", { number: String(active.id) }),
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = currentRules.findIndex((r) => r.rule_number === active.id);
    const newIndex = currentRules.findIndex((r) => r.rule_number === over.id);
    if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
      const next = arrayMove(currentRules, oldIndex, newIndex);
      // Dragged back to the stored order: nothing left to save.
      if (reorderMoveCount(next.map((r) => r.rule_number)) === 0) resetReorder();
      else setReorderedRules(next);
    }
  };

  const handleSaveReorder = async () => {
    if (!hasWrite || !selectedListData || !hasReorder) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      // Every rule of the list, in the new order.
      await service.reorderRules(
        selectedListData.name,
        reorderedRules.map((r) => r.rule_number),
      );
    } catch (err) {
      setReorderError(caughtMessage(err, t("reorder.failed")));
      return;
    } finally {
      setSavingReorder(false);
    }
    resetReorder();
    void reload();
  };

  const handleListSelect = (name: string) => {
    setSelectedListName(name);
    setRuleSearchQuery("");
  };

  const handleListCreated = (name: string) => {
    setSelectedListName(name);
    setRuleSearchQuery("");
    void reload();
  };

  const afterSave = () => void reload();

  const ruleIds = filteredRules.map((r) => r.rule_number);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (loadError !== null) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
          <h2 className="text-xl font-semibold text-foreground">{t(`kinds.${family}.errorLoading`)}</h2>
          <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{loadError}</p>
          <Button onClick={retry} variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" />
            {tc("retry")}
          </Button>
        </div>
      </div>
    );
  }

  const refreshButton = (
    <Button onClick={() => void reload()} variant="outline" size="sm" disabled={refreshing || savingReorder}>
      <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
      {tc("refresh")}
    </Button>
  );

  return (
    <>
      <div className="flex h-full">
        {/* Left sidebar: the lists */}
        <div className="w-80 border-r border-border bg-card/50 flex flex-col">
          <div className="p-6 pb-4 shrink-0">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <ListFilter className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground">{t(`kinds.${family}.pageTitle`)}</h1>
                <p className="text-xs text-muted-foreground">{t("listSummary", { lists: lists.length, rules: ruleCount })}</p>
              </div>
            </div>

            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t("searchLists")}
                aria-label={t("searchLists")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {hasWrite && (
              <Button onClick={() => openModal("createList")} className="w-full" size="sm" disabled={writeDisabled || hasReorder}>
                <Plus className="h-4 w-4 mr-2" />
                {t(`kinds.${family}.createList`)}
              </Button>
            )}
          </div>

          <Separator className="shrink-0" />

          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {filteredLists.length === 0 ? (
                <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                  {searchQuery.trim() ? t(`kinds.${family}.noListsMatch`) : t(`kinds.${family}.noListsConfigured`)}
                </p>
              ) : (
                filteredLists.map((list) => (
                  <div
                    key={list.name}
                    className={cn(
                      "group relative rounded-lg transition-all",
                      selectedListData?.name === list.name ? "bg-accent text-accent-foreground shadow-sm" : "hover:bg-accent/50",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleListSelect(list.name)}
                      disabled={savingReorder || hasReorder}
                      className="w-full text-left px-3 py-2.5 pr-10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center justify-between mb-1">
                        <span className="font-medium text-sm font-mono truncate">{list.name}</span>
                        <Badge variant="secondary" className="ml-2 shrink-0">
                          {list.rules.length}
                        </Badge>
                      </span>
                      {list.description && (
                        <span className="block text-xs text-muted-foreground truncate">{list.description}</span>
                      )}
                    </button>
                    {hasWrite && (
                      <div className="absolute right-2 top-2.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                          aria-label={t(`kinds.${family}.deleteListNamed`, { name: list.name })}
                          disabled={writeDisabled || hasReorder}
                          onClick={() => openConfirm({ list: list.name, rule: null })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Main area: the rules of the selected list */}
        <div className="flex-1 flex flex-col">
          {reloadError !== null && (
            <div className="px-6 pt-4">
              <FormErrorLine message={reloadError} />
            </div>
          )}
          {selectedListData ? (
            <>
              <div className="p-6 pb-4 border-b border-border">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <div className="flex items-center gap-3">
                      <h2 className="text-2xl font-bold text-foreground font-mono">{selectedListData.name}</h2>
                      {hasWrite && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t(`kinds.${family}.editListNamed`, { name: selectedListData.name })}
                          disabled={writeDisabled || hasReorder}
                          onClick={() => openModal("editList", selectedListData)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {selectedListData.description && (
                      <p className="text-sm text-muted-foreground mt-1">{selectedListData.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {refreshButton}
                    {hasWrite && (
                      <Button
                        onClick={() => openModal("createRule", selectedListData)}
                        size="sm"
                        disabled={writeDisabled || hasReorder}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        {t("addRule")}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder={t("searchRules")}
                    aria-label={t("searchRules")}
                    value={ruleSearchQuery}
                    onChange={(e) => setRuleSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>

              {hasReorder && (
                <PolicyListReorderBanner
                  onSave={handleSaveReorder}
                  onCancel={resetReorder}
                  saving={savingReorder}
                  count={reorderMoveCount(reorderedRules.map((r) => r.rule_number))}
                  error={reorderError}
                />
              )}

              <div className="flex-1 p-6 pt-4 overflow-hidden">
                {filteredRules.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <ListFilter className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {ruleSearchQuery.trim() ? t("noRulesMatch") : t("noRulesConfigured")}
                      </h3>
                      {(ruleSearchQuery.trim() || hasWrite) && (
                        <p className="text-sm text-muted-foreground text-center max-w-sm">
                          {ruleSearchQuery.trim() ? t("adjustSearch") : t("addRulesHint")}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                ) : (
                  <Card>
                    <ScrollArea className="h-[calc(100vh-350px)]">
                      <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleDragEnd}
                        accessibility={{
                          screenReaderInstructions: { draggable: tc("ruleDrag.instructions") },
                          announcements: dragAnnouncements,
                        }}
                      >
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="w-12">
                                <span className="sr-only">{t("colOrder")}</span>
                              </TableHead>
                              <TableHead>{t("ruleNumber")}</TableHead>
                              <TableHead>{t("action")}</TableHead>
                              <TableHead>{t("regex")}</TableHead>
                              <TableHead>{tc("description")}</TableHead>
                              <TableHead className="text-right">{tc("actions")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            <SortableContext items={ruleIds} strategy={verticalListSortingStrategy}>
                              {filteredRules.map((rule) => (
                                <PolicyListRuleRow
                                  key={rule.rule_number}
                                  rule={rule}
                                  onEdit={(r) => openModal("editRule", selectedListData, r)}
                                  onDelete={(r) => openConfirm({ list: selectedListData.name, rule: r.rule_number })}
                                  canWrite={hasWrite}
                                  dragDisabled={writeDisabled || ruleSearchQuery.trim() !== ""}
                                  disabled={writeDisabled || hasReorder}
                                />
                              ))}
                            </SortableContext>
                          </TableBody>
                        </Table>
                      </DndContext>
                    </ScrollArea>
                  </Card>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center space-y-4">
                <ListFilter className="h-16 w-16 text-muted-foreground mx-auto" />
                <h2 className="text-xl font-semibold text-foreground">{t(`kinds.${family}.noListsConfigured`)}</h2>
                {hasWrite && <p className="text-muted-foreground max-w-md">{t(`kinds.${family}.createToStart`)}</p>}
                {refreshButton}
              </div>
            </div>
          )}
        </div>
      </div>

      {hasWrite && capabilities && modal?.kind === "createList" && (
        <CreatePolicyListModal
          key={modalKey}
          kind={kind}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={handleListCreated}
          existingNames={lists.map((l) => l.name)}
          capabilities={capabilities}
        />
      )}

      {hasWrite && capabilities && modal?.kind === "editList" && modal.list && (
        <EditPolicyListModal
          key={modalKey}
          kind={kind}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={afterSave}
          list={modal.list}
          capabilities={capabilities}
        />
      )}

      {hasWrite && capabilities && (modal?.kind === "createRule" || modal?.kind === "editRule") && modal.list && (
        <PolicyListRuleModal
          key={modalKey}
          kind={kind}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={afterSave}
          list={modal.list}
          existing={modal.kind === "editRule" ? modal.rule : null}
          capabilities={capabilities}
        />
      )}

      {hasWrite && (
        <PageConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          action={confirmSubject && pageConfirm(confirmSubject)}
        />
      )}
    </>
  );
}
