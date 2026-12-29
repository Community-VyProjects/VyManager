"use client";

import { Building, ChevronsUpDown, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useOrgStore } from "@/store/org-store";
import { cn } from "@/lib/utils";

/**
 * Organization switcher. The menu renders only when the caller belongs to more
 * than one organization (orgUiVisible); single-team deployments never see it.
 * Picking an org sets the acting org for the admin surface. A failed read of
 * the memberships is said here, beside the list of the last good read if any.
 */
export function OrgSwitcher({ onChange }: { onChange?: () => void }) {
  const t = useTranslations("admin");
  const { organizations, orgUiVisible, activeOrgId, setActiveOrg, loadFailed, loadError } =
    useOrgStore();

  const menuShown = orgUiVisible && organizations.length >= 2;
  if (!menuShown && !loadFailed) return null;

  const active =
    organizations.find((o) => o.id === activeOrgId) ?? organizations[0];

  return (
    <div className="space-y-2 pb-2">
      {menuShown && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
            >
              <Building className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="block min-w-0 flex-1">
                <span className="block truncate font-medium text-foreground">
                  {active?.name}
                </span>
                <span className="block text-xs text-muted-foreground">{t("switcher.organization")}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="start">
            <DropdownMenuLabel>{t("orgs.title")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {organizations.map((org) => (
              <DropdownMenuItem
                key={org.id}
                onClick={() => {
                  setActiveOrg(org.id);
                  onChange?.();
                }}
                className="flex items-center gap-2"
              >
                <Check
                  className={cn(
                    "h-4 w-4",
                    org.id === active?.id ? "opacity-100" : "opacity-0"
                  )}
                />
                <span className="flex-1 truncate">{org.name}</span>
                <span className="text-xs text-muted-foreground">
                  {t(`orgRoles.${org.org_role}` as const)}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <FormErrorLine message={loadFailed ? loadError ?? t("orgs.loadFailed") : null} />
    </div>
  );
}
