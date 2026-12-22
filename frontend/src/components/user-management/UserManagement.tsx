"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Users, Server, Shield, type LucideIcon } from "lucide-react";
import { UsersTab } from "./UsersTab";
import { InstancesTab } from "./InstancesTab";
import { TwoFactorSettings } from "@/components/auth/TwoFactorSettings";
import { TwoFactorPolicyCard } from "@/components/auth/TwoFactorPolicyCard";
import { useSessionStore } from "@/store/session-store";
import { hideSiteInventory } from "@/lib/appliance";
import { cn } from "@/lib/utils";

type UserManagementTab = "users" | "two-factor" | "instances";

export function UserManagement() {
  const t = useTranslations("userManagement");
  const ta = useTranslations("authentication");
  const { appliance } = useSessionStore();
  const showInstances = !hideSiteInventory(appliance);
  const [pickedTab, setPickedTab] = useState<UserManagementTab>("users");

  const tabs: { tab: UserManagementTab; icon: LucideIcon; label: string }[] = [
    { tab: "users", icon: Users, label: t("tabs.users") },
    { tab: "two-factor", icon: Shield, label: t("tabs.twoFactor") },
    ...(showInstances ? [{ tab: "instances" as const, icon: Server, label: ta("target.instances") }] : []),
  ];
  // A tab that is not offered (the instances of an appliance) resolves to the first one.
  const selectedTab = tabs.some((entry) => entry.tab === pickedTab) ? pickedTab : "users";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-foreground">{t("title")}</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {t("subtitle")}
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="border-b border-border">
        <div className="flex space-x-8">
          {tabs.map(({ tab, icon: Icon, label }) => (
            <button
              key={tab}
              type="button"
              onClick={() => setPickedTab(tab)}
              aria-pressed={selectedTab === tab}
              className={cn(
                "flex items-center gap-2 px-1 py-3 text-sm font-medium border-b-2 transition-colors",
                selectedTab === tab
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <div className="py-4">
        {selectedTab === "users" && <UsersTab />}

        {selectedTab === "two-factor" && (
          <div className="space-y-4">
            <TwoFactorSettings />
            <TwoFactorPolicyCard />
          </div>
        )}

        {selectedTab === "instances" && <InstancesTab />}
      </div>
    </div>
  );
}
