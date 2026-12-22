"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Users, Server, Shield, type LucideIcon } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UsersTab } from "./UsersTab";
import { InstancesTab } from "./InstancesTab";
import { TwoFactorSettings } from "@/components/auth/TwoFactorSettings";
import { TwoFactorPolicyCard } from "@/components/auth/TwoFactorPolicyCard";
import { isSystemAdministrator } from "@/components/sites/sites-form";
import { useSession } from "@/lib/auth-client";
import { useSessionStore } from "@/store/session-store";
import { hideSiteInventory } from "@/lib/appliance";
import { shownUserManagementTab, userManagementTabs, type UserManagementTab } from "./user-form";

const ICONS: Record<UserManagementTab, LucideIcon> = {
  users: Users,
  "two-factor": Shield,
  instances: Server,
};

export function UserManagement() {
  const t = useTranslations("userManagement");
  const ta = useTranslations("authentication");
  const { data: session } = useSession();
  const { appliance } = useSessionStore();
  // The users and instances tabs call routes the backend opens to a System Administrator only.
  // Two-factor is each user's own, so everyone has that tab.
  const administrator = isSystemAdministrator(session?.user);
  const offered = userManagementTabs({ administrator, showInstances: !hideSiteInventory(appliance) });
  const [pickedTab, setPickedTab] = useState<UserManagementTab | null>(null);
  // A tab that is not offered resolves to the first one that is.
  const shownTab = shownUserManagementTab(pickedTab, offered);

  const labels: Record<UserManagementTab, string> = {
    users: t("tabs.users"),
    "two-factor": t("tabs.twoFactor"),
    instances: ta("target.instances"),
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-foreground">{t("title")}</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {t("subtitle")}
        </p>
      </div>

      <Tabs value={shownTab} onValueChange={(value) => setPickedTab(value as UserManagementTab)}>
        <TabsList>
          {offered.map((tab) => {
            const Icon = ICONS[tab];
            return (
              <TabsTrigger key={tab} value={tab} className="flex items-center gap-2">
                <Icon className="h-4 w-4" />
                {labels[tab]}
              </TabsTrigger>
            );
          })}
        </TabsList>

        {offered.includes("users") && (
          <TabsContent value="users">
            <UsersTab />
          </TabsContent>
        )}

        <TabsContent value="two-factor" className="space-y-4">
          <TwoFactorSettings />
          <TwoFactorPolicyCard />
        </TabsContent>

        {offered.includes("instances") && (
          <TabsContent value="instances">
            <InstancesTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
