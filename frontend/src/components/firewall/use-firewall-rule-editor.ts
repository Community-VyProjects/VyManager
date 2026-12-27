"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { caughtMessage } from "@/lib/api-error";
import {
  firewallService,
  offeredRuleNodes,
  type ChainRef,
  type FirewallCapabilitiesResponse,
  type FirewallRule,
  type RuleNodes,
} from "@/lib/api/firewall-family";
import { flowtablesService } from "@/lib/api/firewall-flowtables";
import { firewallGroupsService } from "@/lib/api/firewall-groups";
import { allFirewallGroups } from "@/lib/api/firewall-groups-save-ops";
import { chainKey, nextRuleNumber, ruleNumberProblem, ruleProblem } from "@/lib/api/firewall-rule-save-ops";
import { vrfService } from "@/lib/api/vrf";
import { isRefused } from "@/lib/refused-reads";
import { tabOfNode, withPendingChips, type RuleTab } from "./firewall-rule-form";
import { useRuleMessages, type RuleFormLists } from "./FirewallRuleForm";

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
  const { problemText } = useRuleMessages();
  const [draft, setDraft] = useState<RuleNodes>(() => existing?.nodes ?? cloned ?? { action: ["accept"] });
  const [pending, setPending] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<RuleTab>("basic");
  const [typedNumber, setTypedNumber] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listsError, setListsError] = useState<string | null>(null);
  const [lists, setLists] = useState<Omit<RuleFormLists, "chains">>({ groups: [], flowtables: [], vrfs: [] });

  const { family } = capabilities;
  useEffect(() => {
    let current = true;
    const read = async <T,>(request: Promise<T>, pick: (result: T) => Partial<typeof lists>) => {
      try {
        const part = pick(await request);
        if (current) setLists((loaded) => ({ ...loaded, ...part }));
      } catch (err) {
        // A list this user may not read keeps only the values the rule holds.
        if (current && !isRefused(err)) setListsError(caughtMessage(err, t("dialog.listsFailed")));
      }
    };
    void read(firewallGroupsService.getConfig(), (config) => ({ groups: allFirewallGroups(config) }));
    void read(flowtablesService.getConfig(), (config) => ({ flowtables: config.flowtables.map(({ name }) => name) }));
    void read(vrfService.getConfig(), (config) => ({ vrfs: config.instances.map(({ name }) => name) }));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening; a language switch re-renders the page
  }, []);

  const offered = chain ? offeredRuleNodes(capabilities, chain) : [];
  const actions = chain ? (capabilities.actions[chainKey(chain.name, chain.isCustom)] ?? []) : [];
  // Until the user types a number, a new rule follows the chain picked for it.
  const numberText = existing ? null : (typedNumber ?? String(nextRuleNumber(rules, capabilities.rule_number) ?? ""));

  /** Saves the draft; false when a check or the device refused it. */
  const save = async (): Promise<boolean> => {
    if (!chain) return false;
    const number = numberText?.trim() ?? "";
    const numberIssue = existing ? null : ruleNumberProblem(number, rules, capabilities.rule_number);
    if (numberIssue) {
      setError(t(`form.${numberIssue.problem}`, numberIssue.params));
      setTab("basic");
      return false;
    }
    const next = withPendingChips(draft, pending);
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
      pending,
      onPendingChange: setPending,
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
