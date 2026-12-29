"use client";

export const dynamic = 'force-dynamic';

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/layout/AppLayout";
import { ReadGate } from "@/components/layout/ReadGate";
import { useNavTitle } from "@/i18n/nav-title";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Search, RefreshCw, Route, AlertCircle } from "lucide-react";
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
  localRouteService,
  type LocalRouteCapabilitiesResponse,
  type LocalRouteRule,
  type LocalRouteType,
} from "@/lib/api/local-route";
import { familyLabel, reorderMoveCount, sectionType } from "@/lib/rule-list";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import { FeatureGroup } from "@/lib/api/user-management";
import { cn } from "@/lib/utils";
import { LocalRouteModal } from "@/components/policies/LocalRouteModal";
import { LocalRouteRuleRow } from "@/components/policies/LocalRouteRuleRow";
import { ruleSearchText } from "@/components/policies/local-route-form";
import { RuleReorderBanner } from "@/components/ui/rule-reorder-banner";
import { PageLoading } from "@/components/layout/PageStates";

const RULE_TYPES = ["ipv4", "ipv6"] as const satisfies readonly LocalRouteType[];

/** The rule dialog's subject, held as it was when the dialog opened; no rule is a create. */
interface ModalState {
  type: LocalRouteType;
  numbers: number[];
  rule: LocalRouteRule | null;
}

/** The rule a delete confirm removes. */
interface ConfirmSubject {
  type: LocalRouteType;
  rule: number;
}

/** An unsaved drag order, with the family it belongs to. */
interface PendingReorder {
  type: LocalRouteType;
  rules: LocalRouteRule[];
}

function LocalRouteScreen({ hasWrite }: { hasWrite: boolean }) {
  const t = useTranslations("localRoute");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();

  const [rules, setRules] = useState<Record<LocalRouteType, LocalRouteRule[]>>({ ipv4: [], ipv6: [] });
  const [capabilities, setCapabilities] = useState<LocalRouteCapabilitiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** A failed first load replaces the screen; a failed re-read is a line above it. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadError, setReloadError] = useState<string | null>(null);

  // The family comes from the URL (`?section=`, set by the sidebar or a search hit). The
  // user's own tab pick wins until the URL changes again.
  const url = searchParams.toString();
  const [typePick, setTypePick] = useState<{ value: LocalRouteType; url: string } | null>(null);
  const requestedType = typePick?.url === url ? typePick.value : (sectionType(searchParams.get("section"), RULE_TYPES) ?? "ipv4");
  const [searchQuery, setSearchQuery] = useState("");

  // The subject stays set after close so the text does not flip.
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
    const [config, caps] = await Promise.all([localRouteService.getConfig(refresh), localRouteService.getCapabilities()]);
    setRules({ ipv4: config.ipv4_rules, ipv6: config.ipv6_rules });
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

  // An unsaved order holds its family on screen: a `?section=` request applies once it is
  // saved or cancelled, so a refused save always has its banner.
  const selectedType = reorder?.type ?? requestedType;
  const hasReorder = reorder !== null;
  const currentRules = reorder?.rules ?? rules[selectedType];
  const writeDisabled = refreshing || savingReorder;
  const query = searchQuery.trim().toLowerCase();
  const filteredRules = query ? currentRules.filter((rule) => ruleSearchText(rule).includes(query)) : currentRules;

  const openModal = (rule: LocalRouteRule | null) => {
    if (!hasWrite) return;
    setModal({ type: selectedType, numbers: rules[selectedType].map((r) => r.rule_number), rule });
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openConfirm = (subject: ConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const pageConfirm = ({ type, rule }: ConfirmSubject): PageConfirmAction => ({
    title: t("confirm.title"),
    description: t("confirm.description", { type: familyLabel(type), number: rule }),
    confirmLabel: tc("delete"),
    failedMessage: t("confirm.failed"),
    destructive: true,
    run: answeredRun(() => localRouteService.deleteRule(type, rule), t("confirm.failed")),
    onSuccess: () => void reload(),
  });

  // The page stays mounted across a reload: a rule the reload dropped closes the confirm.
  const subjectPresent = !!confirmSubject && rules[confirmSubject.type].some((r) => r.rule_number === confirmSubject.rule);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const resetReorder = () => {
    setReorder(null);
    setReorderError(null);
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
      else setReorder({ type: selectedType, rules: next });
      // A refused save's error belongs to the order that was sent, not to a new one.
      setReorderError(null);
    }
  };

  const handleSaveReorder = async () => {
    if (!hasWrite || !reorder) return;
    setSavingReorder(true);
    setReorderError(null);
    try {
      // Every rule of the family, in the new order.
      await localRouteService.reorderRules(
        reorder.type,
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
    const type = sectionType(value, RULE_TYPES);
    if (hasReorder || !type || type === selectedType) return;
    setTypePick({ value: type, url });
    setSearchQuery("");
  };

  const family = familyLabel(selectedType);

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

  return (
    <AppLayout>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border bg-card/30 shrink-0">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Route className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-foreground">{t("page.title")}</h1>
                <p className="text-sm text-muted-foreground">{t("page.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button onClick={() => void reload()} variant="outline" size="sm" disabled={writeDisabled || hasReorder}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
              {hasWrite && (
                <Button onClick={() => openModal(null)} size="sm" disabled={writeDisabled || hasReorder}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("page.createRule")}
                </Button>
              )}
            </div>
          </div>

          <Tabs value={selectedType} onValueChange={handleTabChange}>
            <TabsList>
              {RULE_TYPES.map((type) => (
                <TabsTrigger key={type} value={type} disabled={hasReorder} className="flex items-center gap-2">
                  {familyLabel(type)}
                  <Badge variant="secondary" className="ml-1">
                    {rules[type].length}
                  </Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {reloadError !== null && (
          <div className="px-6 pt-4">
            <FormErrorLine message={reloadError} />
          </div>
        )}

        {reorder && (
          <RuleReorderBanner
            onSave={handleSaveReorder}
            onCancel={resetReorder}
            saving={savingReorder}
            count={reorderMoveCount(reorder.rules.map((r) => r.rule_number))}
            error={reorderError}
          />
        )}

        <div className="flex-1 p-6 overflow-auto">
          <div className="relative max-w-sm mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t("page.searchRules")}
              aria-label={t("page.searchRules")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          {filteredRules.length === 0 ? (
            <div className="border-2 border-dashed border-border rounded-lg p-12 text-center">
              <Route className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-foreground mb-2">
                {query ? t("page.noRulesMatch") : t("page.noRulesConfigured", { type: family })}
              </h3>
              {hasWrite && !query && (
                <>
                  <p className="text-sm text-muted-foreground mb-6">{t("page.createFirstHint")}</p>
                  <Button onClick={() => openModal(null)} disabled={writeDisabled}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t("page.createTypeRule", { type: family })}
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
                accessibility={ruleDragAccessibility(tc)}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">
                        <span className="sr-only">{t("page.colOrder")}</span>
                      </TableHead>
                      <TableHead className="w-24">{t("page.colRule")}</TableHead>
                      <TableHead>{t("page.colSource")}</TableHead>
                      <TableHead>{t("page.colDestination")}</TableHead>
                      <TableHead>{t("page.colProtocol")}</TableHead>
                      <TableHead>{t("page.colFwmark")}</TableHead>
                      <TableHead>{t("page.colInterface")}</TableHead>
                      <TableHead>{t("page.colTable")}</TableHead>
                      {capabilities?.features.vrf_support.supported && <TableHead>{tc("vrf")}</TableHead>}
                      <TableHead className="w-24 text-right">{tc("actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <SortableContext items={filteredRules.map((r) => r.rule_number)} strategy={verticalListSortingStrategy}>
                      {filteredRules.map((rule) => (
                        <LocalRouteRuleRow
                          key={rule.rule_number}
                          rule={rule}
                          showVrf={capabilities?.features.vrf_support.supported === true}
                          onEdit={openModal}
                          onDelete={(r) => openConfirm({ type: selectedType, rule: r.rule_number })}
                          canWrite={hasWrite}
                          dragDisabled={writeDisabled || query !== ""}
                          disabled={writeDisabled || hasReorder}
                        />
                      ))}
                    </SortableContext>
                  </TableBody>
                </Table>
              </DndContext>
            </div>
          )}
        </div>
      </div>

      {hasWrite && capabilities && modal && (
        <LocalRouteModal
          key={modalKey}
          open={modalOpen}
          onOpenChange={setModalOpen}
          onSuccess={() => void reload()}
          ruleType={modal.type}
          existing={modal.rule}
          ruleNumbers={modal.numbers}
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

function LocalRoutePageInner() {
  const navTitle = useNavTitle();
  return (
    <ReadGate feature={FeatureGroup.LOCAL_ROUTE} page={navTitle("Local Route")}>
      {({ hasWrite }) => <LocalRouteScreen hasWrite={hasWrite} />}
    </ReadGate>
  );
}

export default function LocalRoutePage() {
  return (
    <Suspense>
      <LocalRoutePageInner />
    </Suspense>
  );
}
