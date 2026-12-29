"use client";

export const dynamic = 'force-dynamic';

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Plus, Search, RefreshCw, AlertCircle, ListFilter, Trash2, Pencil } from "lucide-react";
import {
  DndContext,
  type DragEndEvent,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  accessListService,
  type AccessList,
  type AccessListCapabilitiesResponse,
  type AccessListRule,
  type AccessListType,
} from "@/lib/api/access-list";
import { actionMessageKey, familyLabel, reorderMoveCount, sectionType } from "@/lib/rule-list";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { endpointParts } from "@/components/policies/access-list-rule-form";
import { FeatureGroup } from "@/lib/api/user-management";
import { cn } from "@/lib/utils";
import { CreateAccessListModal } from "@/components/policies/CreateAccessListModal";
import { EditAccessListModal } from "@/components/policies/EditAccessListModal";
import { AccessListRuleModal } from "@/components/policies/AccessListRuleModal";
import { AccessListRuleRow } from "@/components/policies/AccessListRuleRow";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { PageLoading } from "@/components/layout/PageStates";
import { SplitPage, SplitPageContent, SplitPageSide } from "@/components/layout/SplitPage";

type ModalKind = "createList" | "editList" | "createRule" | "editRule";

const LIST_TYPES = ["ipv4", "ipv6"] as const satisfies readonly AccessListType[];

/** The open dialog's subject, held as it was when the dialog opened. */
interface ModalState {
  kind: ModalKind;
  /** The family a create dialog writes to, and the names that family holds. */
  type: AccessListType;
  names: string[];
  list: AccessList | null;
  rule: AccessListRule | null;
}

/** What a delete confirm removes: a list, or one rule of it. */
interface ConfirmSubject {
  type: AccessListType;
  list: string;
  rule: number | null;
}

/** An unsaved drag order, with the list it belongs to. */
interface PendingReorder {
  type: AccessListType;
  list: string;
  rules: AccessListRule[];
}

function AccessListScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("accessList");
  const tr = useTranslations("accessList.row");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();

  const [ipv4Lists, setIpv4Lists] = useState<AccessList[]>([]);
  const [ipv6Lists, setIpv6Lists] = useState<AccessList[]>([]);
  const [capabilities, setCapabilities] = useState<AccessListCapabilitiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** A failed first load replaces the screen; a failed re-read is a line above it. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadError, setReloadError] = useState<string | null>(null);

  // The list type comes from the URL (`?section=`, set by the sidebar or a search hit). The
  // user's own tab pick wins until the URL changes again.
  const url = searchParams.toString();
  const [typePick, setTypePick] = useState<{ value: AccessListType; url: string } | null>(null);
  const requestedType = typePick?.url === url ? typePick.value : (sectionType(searchParams.get("section"), LIST_TYPES) ?? "ipv4");
  const [selected, setSelected] = useState<{ type: AccessListType; name: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [ruleSearchQuery, setRuleSearchQuery] = useState("");

  // One modal at a time; the subject stays set after close so the text does not flip.
  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  // The delete confirm; its action is built from the subject each render.
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [reorder, setReorder] = useState<PendingReorder | null>(null);
  const [savingReorder, setSavingReorder] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const applyConfig = useCallback(async (refresh: boolean) => {
    const [config, caps] = await Promise.all([accessListService.getConfig(refresh), accessListService.getCapabilities()]);
    setIpv4Lists(config.ipv4_lists);
    setIpv6Lists(config.ipv6_lists);
    setCapabilities(caps);
    setReorder(null);
    setReorderError(null);
  }, []);

  const loadData = useCallback(async () => {
    try {
      await applyConfig(false);
      setLoadError(null);
    } catch (err) {
      setLoadError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [applyConfig, t]);

  /** Re-read from the device without swapping the page (and open dialogs) for the spinner. */
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await applyConfig(true);
      setReloadError(null);
    } catch (err) {
      setReloadError(caughtMessage(err, t("page.loadFailed")));
    } finally {
      setRefreshing(false);
    }
  }, [applyConfig, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const retry = () => {
    setLoading(true);
    void loadData();
  };

  const listsOf = (type: AccessListType) => (type === "ipv4" ? ipv4Lists : ipv6Lists);
  // An unsaved order holds its list type and list on screen: a `?section=` request applies
  // once it is saved or cancelled, so a refused save always has its banner.
  const selectedListType = reorder?.type ?? requestedType;
  const lists = listsOf(selectedListType);
  const selectedName = reorder?.list ?? (selected?.type === selectedListType ? selected.name : null);
  const selectedListData = lists.find((l) => l.number === selectedName) ?? lists[0];
  const hasReorder = reorder !== null;
  const currentRules = reorder?.rules ?? selectedListData?.rules ?? [];
  const writeDisabled = refreshing || savingReorder;

  const filteredLists = lists.filter((list) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return list.number.toLowerCase().includes(query) || (list.description ?? "").toLowerCase().includes(query);
  });

  /** The action and endpoint text the table shows, plus the raw values. */
  const ruleSearchText = (rule: AccessListRule) => {
    const actionKey = actionMessageKey(rule.action);
    const endpoints = (["source", "destination"] as const).flatMap((which) =>
      endpointParts(rule, which).map((part) => tr(part.key, part)),
    );
    return [String(rule.rule_number), rule.description ?? "", rule.action ?? "", actionKey ? t(`form.${actionKey}`) : "", ...endpoints]
      .join("\n")
      .toLowerCase();
  };

  const filteredRules = currentRules.filter((rule) => {
    const query = ruleSearchQuery.trim().toLowerCase();
    if (!query) return true;
    return ruleSearchText(rule).includes(query);
  });

  const openModal = (kind: ModalKind, list: AccessList | null = null, rule: AccessListRule | null = null) => {
    if (!hasWrite) return;
    setModal({ kind, type: selectedListType, names: lists.map((l) => l.number), list, rule });
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const pageConfirm = ({ type, list, rule }: ConfirmSubject): PageConfirmAction =>
    rule === null
      ? {
          title: t("confirm.deleteListTitle"),
          description: t("confirm.deleteList", { name: list }),
          confirmLabel: tc("delete"),
          failedMessage: t("confirm.deleteListFailed"),
          destructive: true,
          run: answeredRun(() => accessListService.deleteAccessList(type, list), t("confirm.deleteListFailed")),
          onSuccess: () => {
            setSelected((current) => (current?.type === type && current.name === list ? null : current));
            void reload();
          },
        }
      : {
          title: t("confirm.deleteRuleTitle"),
          description: t("confirm.deleteRule", { number: rule, name: list }),
          confirmLabel: tc("delete"),
          failedMessage: t("confirm.deleteRuleFailed"),
          destructive: true,
          run: answeredRun(() => accessListService.deleteRule(type, list, rule), t("confirm.deleteRuleFailed")),
          onSuccess: () => void reload(),
        };

  // The page stays mounted across a reload: a subject the reload dropped closes the confirm.
  const confirmList = confirmSubject ? listsOf(confirmSubject.type).find((l) => l.number === confirmSubject.list) : undefined;
  const subjectPresent =
    !!confirmList && (confirmSubject?.rule == null || confirmList.rules.some((r) => r.rule_number === confirmSubject.rule));
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const resetReorder = () => {
    setReorder(null);
    setReorderError(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!selectedListData || !over || active.id === over.id) return;
    const oldIndex = currentRules.findIndex((r) => r.rule_number === active.id);
    const newIndex = currentRules.findIndex((r) => r.rule_number === over.id);
    if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
      const next = arrayMove(currentRules, oldIndex, newIndex);
      // Dragged back to the stored order: nothing left to save.
      if (reorderMoveCount(next.map((r) => r.rule_number)) === 0) resetReorder();
      else setReorder({ type: selectedListType, list: selectedListData.number, rules: next });
      // A refused save's error belongs to the order that was sent, not to a new one.
      setReorderError(null);
    }
  };

  const handleSaveReorder = async () => {
    if (!hasWrite || !reorder) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      // Every rule of the list, in the new order.
      await accessListService.reorderRules(
        reorder.type,
        reorder.list,
        reorder.rules.map((r) => r.rule_number),
      );
    } catch (err) {
      setReorderError(caughtMessage(err, t("page.reorderFailed")));
      return;
    } finally {
      setSavingReorder(false);
    }
    resetReorder();
    void reload();
  };

  const handleTabChange = (value: string) => {
    const type = sectionType(value, LIST_TYPES);
    if (hasReorder || !type || type === selectedListType) return;
    setTypePick({ value: type, url });
    setSearchQuery("");
    setRuleSearchQuery("");
  };

  const handleListSelect = (name: string) => {
    setSelected({ type: selectedListType, name });
    setRuleSearchQuery("");
  };

  /** The created list is selected in the family its dialog was opened for. */
  const handleListCreated = (type: AccessListType, name: string) => {
    setSelected({ type, name });
    setRuleSearchQuery("");
    void reload();
  };

  const afterSave = () => void reload();

  const ruleIds = filteredRules.map((r) => r.rule_number);
  const family = familyLabel(selectedListType);

  if (loading) {
    return (
      <AppLayout>
        <PageLoading />
      </AppLayout>
    );
  }

  if (loadError !== null) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-full">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <h2 className="text-xl font-semibold text-foreground">{t("page.errorLoading")}</h2>
            <p className="text-muted-foreground max-w-md whitespace-pre-wrap">{loadError}</p>
            <Button onClick={retry} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              {tc("retry")}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  const refreshButton = (
    <Button onClick={() => void reload()} variant="outline" size="sm" disabled={writeDisabled || hasReorder}>
      <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
      {tc("refresh")}
    </Button>
  );

  return (
    <AppLayout>
      <SplitPage>
        {/* Left sidebar: the lists */}
        <SplitPageSide className="w-80 bg-card/50">
          <div className="p-6 pb-4 shrink-0">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <ListFilter className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground">{t("page.title")}</h1>
                <p className="text-xs text-muted-foreground">
                  {t("page.totals", { ipv4: ipv4Lists.length, ipv6: ipv6Lists.length })}
                </p>
              </div>
            </div>

            <Tabs value={selectedListType} onValueChange={handleTabChange} className="mb-4">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="ipv4" disabled={hasReorder}>
                  {familyLabel("ipv4")}
                </TabsTrigger>
                <TabsTrigger value="ipv6" disabled={hasReorder}>
                  {familyLabel("ipv6")}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t("page.searchLists")}
                aria-label={t("page.searchLists")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {hasWrite && (
              <Button
                onClick={() => openModal("createList")}
                className="w-full"
                size="sm"
                disabled={writeDisabled || hasReorder}
              >
                <Plus className="h-4 w-4 mr-2" />
                {t("page.createList")}
              </Button>
            )}
          </div>

          <Separator className="shrink-0" />

          <ScrollArea className="flex-1 px-3 min-h-0">
            <div className="space-y-1 py-3">
              {filteredLists.length === 0 ? (
                <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                  {searchQuery.trim() ? t("page.noListsMatch") : t("page.noListsConfigured")}
                </p>
              ) : (
                filteredLists.map((list) => (
                  <div
                    key={list.number}
                    className={cn(
                      "group relative rounded-lg transition-all",
                      selectedListData?.number === list.number ? "bg-accent text-accent-foreground shadow-sm" : "hover:bg-accent/50",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleListSelect(list.number)}
                      disabled={hasReorder}
                      className="w-full text-left px-3 py-2.5 pr-10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center justify-between mb-1">
                        <span className="font-medium text-sm font-mono truncate">{list.number}</span>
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
                          aria-label={t("page.deleteList", { name: list.number })}
                          disabled={writeDisabled || hasReorder}
                          onClick={() => openConfirm({ type: selectedListType, list: list.number, rule: null })}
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
        </SplitPageSide>

        {/* Main area: the rules of the selected list */}
        <SplitPageContent className="flex flex-col">
          {reloadError !== null && (
            <div className="px-6 pt-4">
              <FormErrorLine message={reloadError} />
            </div>
          )}
          {selectedListData ? (
            <>
              <div className="p-6 pb-4 border-b border-border">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-2xl font-bold text-foreground font-mono min-w-0">{selectedListData.number}</h2>
                      <Badge variant="outline">{family}</Badge>
                      {hasWrite && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("page.editList", { name: selectedListData.number })}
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
                  <div className="flex flex-wrap items-center gap-3">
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
                    placeholder={t("page.searchRules")}
                    aria-label={t("page.searchRules")}
                    value={ruleSearchQuery}
                    onChange={(e) => setRuleSearchQuery(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>

              {reorder && (
                <RuleReorderBanner
                  onSave={handleSaveReorder}
                  onCancel={resetReorder}
                  saving={savingReorder}
                  count={reorderMoveCount(reorder.rules.map((r) => r.rule_number))}
                  error={reorderError}
                />
              )}

              <div className="flex-1 min-h-0 p-6 pt-4 overflow-y-auto">
                {filteredRules.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <ListFilter className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold text-foreground mb-2">
                        {ruleSearchQuery.trim() ? t("page.noRulesMatch") : t("page.noRulesConfigured")}
                      </h3>
                      {(ruleSearchQuery.trim() || hasWrite) && (
                        <p className="text-sm text-muted-foreground text-center max-w-sm">
                          {ruleSearchQuery.trim() ? t("page.adjustSearch") : t("page.addRulesHint")}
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
                        accessibility={ruleDragAccessibility(tc)}
                      >
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="w-12">
                                <span className="sr-only">{t("page.colOrder")}</span>
                              </TableHead>
                              <TableHead>{t("page.colRule")}</TableHead>
                              <TableHead>{t("form.action")}</TableHead>
                              <TableHead>{tc("description")}</TableHead>
                              <TableHead>{t("form.source")}</TableHead>
                              {selectedListType === "ipv4" && <TableHead>{t("form.destination")}</TableHead>}
                              <TableHead className="text-right">{tc("actions")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            <SortableContext items={ruleIds} strategy={verticalListSortingStrategy}>
                              {filteredRules.map((rule) => (
                                <AccessListRuleRow
                                  key={rule.rule_number}
                                  rule={rule}
                                  listType={selectedListType}
                                  onEdit={(r) => openModal("editRule", selectedListData, r)}
                                  onDelete={(r) =>
                                    openConfirm({ type: selectedListType, list: selectedListData.number, rule: r.rule_number })
                                  }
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
                <h2 className="text-xl font-semibold text-foreground">{t("page.noListsConfigured")}</h2>
                {hasWrite && <p className="text-muted-foreground max-w-md">{t("page.createToStart")}</p>}
                {refreshButton}
              </div>
            </div>
          )}
        </SplitPageContent>
      </SplitPage>

      {hasWrite && capabilities && modal?.kind === "createList" && (
        <CreateAccessListModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={(name) => handleListCreated(modal.type, name)}
          listType={modal.type}
          existingNames={modal.names}
          capabilities={capabilities}
        />
      )}

      {hasWrite && capabilities && modal?.kind === "editList" && modal.list && (
        <EditAccessListModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={afterSave}
          accessList={modal.list}
          capabilities={capabilities}
        />
      )}

      {hasWrite && capabilities && (modal?.kind === "createRule" || modal?.kind === "editRule") && modal.list && (
        <AccessListRuleModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={afterSave}
          accessList={modal.list}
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
    </AppLayout>
  );
}

function AccessListPageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.ACCESS_LIST} page={navTitle("Access List")}>
      {({ hasWrite }) => <AccessListScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function AccessListPage() {
  return (
    <Suspense>
      <AccessListPageInner />
    </Suspense>
  );
}
