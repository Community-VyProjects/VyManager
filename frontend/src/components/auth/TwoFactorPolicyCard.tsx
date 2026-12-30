"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Loader2, Shield } from "lucide-react";
import { sessionService, type TwoFactorPolicy } from "@/lib/api/session";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { useOrgStore } from "@/store/org-store";
import { Loads } from "@/lib/overlapping-reads";

export function TwoFactorPolicyCard() {
  const t = useTranslations("twoFactor");
  // The last read, and the organization it is about.
  const [read, setRead] = useState<{ orgId: string | null; policy: TwoFactorPolicy | null; error: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loads] = useState(() => new Loads());

  const loadOrganizations = useOrgStore((s) => s.loadOrganizations);
  const activeOrgId = useOrgStore((s) => s.activeOrgId);

  const load = useCallback(async () => {
    const overtaken = loads.begin();
    setError("");
    await loadOrganizations();
    // The request names the active organization, which this read may just have picked.
    const orgId = useOrgStore.getState().activeOrgId;
    try {
      const policy = await sessionService.getTwoFactorPolicy();
      if (!overtaken()) setRead({ orgId, policy, error: "" });
    } catch (err) {
      if (!overtaken()) setRead({ orgId, policy: null, error: answeredMessage(err, t("policy.loadFailed")) });
    }
  }, [loadOrganizations, t, loads]);

  useEffect(() => {
    void load();
  }, [load, activeOrgId]);

  // Another organization's policy is not this one's.
  if (read === null || read.orgId !== activeOrgId) {
    return (
      <p className="text-sm text-muted-foreground flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("policy.loading")}
      </p>
    );
  }

  const { policy } = read;
  if (!policy && read.error) {
    return <FormErrorLine message={read.error} />;
  }

  if (!policy?.can_edit) return null;

  const required = policy.org_require_two_factor;

  const toggle = async () => {
    // The answer is about the organization it was sent for; one switched to meanwhile has its own read.
    const stillActive = () => useOrgStore.getState().activeOrgId === activeOrgId;
    setBusy(true);
    setError("");
    try {
      const saved = await sessionService.setTwoFactorPolicy(!required);
      if (!stillActive()) return;
      loads.begin(); // a read still on its way may have been answered before the change
      setRead({ orgId: activeOrgId, policy: saved, error: "" });
    } catch (err) {
      if (stillActive()) setError(caughtMessage(err, t("policy.updateFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5" />
          {t("policy.title")}
        </CardTitle>
        <CardDescription>
          {t("policy.description")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("policy.passwordLogins", { status: required ? t("policy.statusRequired") : t("policy.statusOptional") })}
        </p>
        <FormErrorLine message={error} />
        <Button type="button" variant={required ? "destructive" : "default"} disabled={busy} onClick={() => void toggle()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : required ? t("policy.stopRequiring") : t("policy.require")}
        </Button>
      </CardContent>
    </Card>
  );
}
