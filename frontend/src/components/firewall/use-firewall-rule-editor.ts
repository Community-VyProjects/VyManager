"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import {
  firewallService,
  offeredRuleNodes,
  type ChainRef,
  type FirewallCapabilitiesResponse,
  type FirewallRule,
  type RuleNodes,
} from "@/lib/api/firewall-family";
import { allFirewallGroups } from "@/lib/api/firewall-groups-save-ops";
import { chainKey, nextRuleNumber, ruleNumberProblem, ruleProblem } from "@/lib/api/firewall-rule-save-ops";
import { tabOfNode, withDrafts, type RuleTab } from "./firewall-rule-form";
import { useRuleMessages, type RuleFormLists } from "./FirewallRuleForm";

const PICKS = ["firewallGroups", "flowtables", "vrfs"] as const;

interface RuleEditorOptions {
  /** Null until a zone pair names one. */
  chain: ChainRef | null;
  capabilities: FirewallCapabilitiesResponse;
  /** Rules of the chain: a new rule takes the next number. */
  rules: readonly FirewallRule[];
  existing: FirewallRule | null;
  /** Leaves a new rule starts with. */
  cloned: RuleNodes | null;
  /** Names of the custom chains a rule can jump to. */
  customChains: string[];
}

/** State and save of a rule form, shared by the policies modal and the zone panel. Mount it per opening. */
export function useFirewallRuleEditor({ chain, capabilities, rules, existing, cloned, customChains }: RuleEditorOptions) {
  const t = useTranslations("firewallRuleModal");
  const tc = useTranslations("common");
  const { problemText } = useRuleMessages();
  const [draft, setDraft] = useState<RuleNodes>(() => existing?.nodes ?? cloned ?? { action: ["accept"] });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<RuleTab>("basic");
  const [typedNumber, setTypedNumber] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { family } = capabilities;
  const { lists: picks, error: listsError } = usePickLists(PICKS);
  const lists: Omit<RuleFormLists, "chains"> = {
    groups: picks.firewallGroups ? allFirewallGroups(picks.firewallGroups) : [],
    flowtables: picks.flowtables,
    vrfs: picks.vrfs.map(({ name }) => name),
  };

  const offered = chain ? offeredRuleNodes(capabilities, chain) : [];
  const actions = chain ? (capabilities.actions[chainKey(chain.name, chain.isCustom)] ?? []) : [];
  // Until the user types a number, a new rule follows the chain picked for it.
  const numberText = existing ? null : (typedNumber ?? String(nextRuleNumber(rules, capabilities.ranges.rule_number) ?? ""));

  /** Saves the draft; false when a check or the device refused it. */
  const save = async (): Promise<boolean> => {
    if (!chain) return false;
    const number = numberText?.trim() ?? "";
    const numberIssue = existing ? null : ruleNumberProblem(number, rules, capabilities.ranges.rule_number);
    if (numberIssue) {
      setError(
        numberIssue.problem === "ruleNumberRange"
          ? tc("rangeError", { field: t("form.ruleNumber"), ...numberIssue.params })
          : t(`form.${numberIssue.problem}`, numberIssue.params),
      );
      setTab("basic");
      return false;
    }
    const next = withDrafts(draft, drafts);
    const problem = ruleProblem(next, existing?.nodes ?? null, offered, capabilities);
    if (problem) {
      setError(problemText(problem));
      setTab(tabOfNode(problem.node));
      return false;
    }
    setSaving(true);
    setError(null);
    try {
      const service = firewallService(family);
      if (existing) await service.updateRule(chain, existing, next, capabilities);
      else await service.createRule(chain, Number(number), next, capabilities);
      return true;
    } catch (err) {
      setError(caughtMessage(err, existing ? t("dialog.updateFailed") : t("dialog.createFailed")));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    saving,
    save,
    error,
    setError,
    listsError,
    form: {
      draft,
      onDraftChange: setDraft,
      drafts,
      onDraftsChange: setDrafts,
      tab,
      onTabChange: setTab,
      offered,
      actions,
      capabilities,
      lists: { ...lists, chains: customChains },
      numberText,
      onNumberTextChange: setTypedNumber,
      chain: chain?.isCustom ? chain.name : "",
    },
  };
}
