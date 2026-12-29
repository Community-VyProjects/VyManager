"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import type { SquidGuardSourceGroup } from "@/lib/api/webproxy";
import { sourceGroupProblem, type SourceGroupField } from "@/lib/api/webproxy-save-ops";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  sourceGroup: SquidGuardSourceGroup | null;
  existingNames: string[];
  onSubmit: (group: SquidGuardSourceGroup) => Promise<void>;
}

type ListField = "address" | "domain" | "ldap_ip_search" | "ldap_user_search";

const NO_PENDING: Record<ListField, string> = { address: "", domain: "", ldap_ip_search: "", ldap_user_search: "" };

const DOMAIN_EXAMPLE = "example.com";

const empty = (): SquidGuardSourceGroup => ({
  name: "",
  address: [],
  domain: [],
  ldap_ip_search: [],
  ldap_user_search: [],
});

export function WebProxySourceGroupModal({ open, onOpenChange, sourceGroup, existingNames, onSubmit }: Props) {
  const t = useTranslations("webproxy");
  const tc = useTranslations("common");
  const isEdit = !!sourceGroup;
  const [form, setForm] = useState<SquidGuardSourceGroup>(() => (sourceGroup ? { ...sourceGroup } : empty()));
  const [pending, setPending] = useState<Record<ListField, string>>(NO_PENDING);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SquidGuardSourceGroup>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  };

  const editList = listEditor(() => setError(null));

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    // Text typed into an add box but not added is saved too.
    const submitted: SquidGuardSourceGroup = {
      ...form,
      name: form.name.trim(),
      address: withPendingValue(form.address, pending.address),
      domain: withPendingValue(form.domain, pending.domain),
      ldap_ip_search: withPendingValue(form.ldap_ip_search, pending.ldap_ip_search),
      ldap_user_search: withPendingValue(form.ldap_user_search, pending.ldap_user_search),
    };
    const problem = sourceGroupProblem(submitted, existingNames, isEdit);
    if (problem) {
      const fieldLabels: Record<SourceGroupField, string> = {
        name: tc("name"),
        description: tc("description"),
        address: t("content.addresses"),
      };
      setError(
        isDescriptionProblem(problem.key)
          ? tc(problem.key, problem.values)
          : t(`errors.${problem.key}`, { ...problem.values, field: fieldLabels[problem.field] }),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(submitted);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const list = (field: ListField, label: string, placeholder: string) => (
    <MultiValueInput
      label={label}
      values={form[field]}
      onChange={(values) => update({ [field]: values } as Pick<SquidGuardSourceGroup, ListField>)}
      draft={pending[field]}
      onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, [field]: text })))}
      placeholder={placeholder}
      disabled={loading}
    />
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("group.editTitle", { name: sourceGroup?.name ?? "" }) : t("group.addTitle")}</DialogTitle>
          <DialogDescription>{t("group.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-5 pb-2 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="sgrp-name">{tc("name")}</Label>
            <Input
              id="sgrp-name"
              value={form.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="lan-users"
              disabled={isEdit}
              className={isEdit ? "bg-muted font-mono" : "font-mono"}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sgrp-desc">{tc("description")}</Label>
            <Input
              id="sgrp-desc"
              value={form.description ?? ""}
              onChange={(e) => update({ description: e.target.value })}
              placeholder={tc("optionalDescription")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sgrp-user">{t("group.user")}</Label>
            <Input
              id="sgrp-user"
              value={form.user ?? ""}
              onChange={(e) => update({ user: e.target.value })}
              placeholder={t("group.usernamePlaceholder")}
              className="font-mono"
            />
          </div>
          {list("address", t("content.addresses"), t("group.addressesPlaceholder"))}
          {list("domain", t("content.domains"), DOMAIN_EXAMPLE)}
          {list("ldap_ip_search", t("group.ldapIpSearch"), t("group.ldapSearchPlaceholder"))}
          {list("ldap_user_search", t("group.ldapUserSearch"), t("group.ldapSearchPlaceholder"))}
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : isEdit ? tc("saveChanges") : t("content.addGroup")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
