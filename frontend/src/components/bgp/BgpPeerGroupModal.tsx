"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { caughtMessage } from "@/lib/api-error";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import type { BgpCapabilities, BgpPeerGroup } from "@/lib/api/bgp";
import { remoteAsWords, type PeerGroupMember } from "@/lib/api/bgp-ranges";
import { bgpPeerGroupDraft, bgpPeerGroupProblem, type BgpPeerGroupDraft } from "@/lib/api/bgp-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { BgpPeerFields } from "./BgpPeerFields";
import type { BgpPolicyNames } from "./BgpPeerAfFields";
import { bgpProblemText } from "./bgp-problem-text";

interface BgpPeerGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Commits the form; a refused commit throws. */
  onSubmit: (draft: BgpPeerGroupDraft) => Promise<void>;
  /** The page remounts the modal per open (`key`), so this seeds the form once. */
  existingPeerGroup: BgpPeerGroup | null;
  configuredNames: string[];
  systemAs: string | null;
  /** Configured neighbors of each peer group, by peer-group name. */
  peerGroupMembers: Record<string, PeerGroupMember[]>;
  capabilities: BgpCapabilities | null;
  policyNames: BgpPolicyNames;
  /** `parameters deterministic-med` is set (addpath-tx-per-as needs it). */
  deterministicMed: boolean;
  bfdProfileNames: string[];
  /** The router's own addresses, for an update-source address. */
  localAddresses: string[];
  /** The catalog name of an address family. */
  formatAfi: (afi: string) => string;
}

export function BgpPeerGroupModal({
  open,
  onOpenChange,
  onSubmit,
  existingPeerGroup,
  configuredNames,
  systemAs,
  peerGroupMembers,
  capabilities,
  policyNames,
  deterministicMed,
  bfdProfileNames,
  localAddresses,
  formatAfi,
}: BgpPeerGroupModalProps) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  const isEditMode = existingPeerGroup !== null;
  const [draft, setDraft] = useState<BgpPeerGroupDraft>(() => bgpPeerGroupDraft(existingPeerGroup));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<BgpPeerGroupDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = bgpPeerGroupProblem(existingPeerGroup, draft, {
      ranges: capabilities?.ranges,
      remoteAsWords: remoteAsWords(
        capabilities?.features.remote_as?.values,
        Boolean(capabilities?.features.remote_as_auto?.supported),
      ),
      systemAs,
      deterministicMed,
      configuredNames,
      members: existingPeerGroup ? (peerGroupMembers[existingPeerGroup.name] ?? []) : [],
    });
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: tc("password") })
        : isDescriptionProblem(issue.problem)
          ? tc(issue.problem, issue.params)
          : bgpProblemText(t, tc, { ...issue, problem: issue.problem }));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(draft);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("content.saveFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("peerGroupModal.editTitle") : t("peerGroupModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("peerGroupModal.editDescription", { name: existingPeerGroup.name })
              : t("peerGroupModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <BgpPeerFields
            kind="peer_group"
            idPrefix="bgp-pg"
            draft={draft}
            update={update}
            stored={existingPeerGroup}
            capabilities={capabilities}
            policyNames={policyNames}
            bfdProfileNames={bfdProfileNames}
            localAddresses={localAddresses}
            formatAfi={formatAfi}
            disabled={loading}
            basicTop={(
              <div className="space-y-2">
                <Label htmlFor="bgp-pg-name">{tc("name")}</Label>
                <Input
                  id="bgp-pg-name"
                  value={draft.name}
                  onChange={(e) => update({ name: e.target.value })}
                  disabled={isEditMode || loading}
                  className={isEditMode ? "bg-muted" : ""}
                />
              </div>
            )}
          />

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {isEditMode ? tc("saving") : tc("creating")}
                </>
              ) : isEditMode ? (
                tc("saveChanges")
              ) : (
                t("peerGroupModal.addTitle")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
