"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Server, Settings2 } from "lucide-react";
import { DHCPDdnsModal } from "@/components/service/dhcp-server/DHCPDdnsModal";
import type { ScreenBusy } from "@/components/ui/section-editor";
import { VrfInstance, vrfService, type VrfCapabilities } from "@/lib/api/vrf";
import { VrfDeleteService } from "./VrfDeleteService";
import { VrfRawConfig } from "./VrfRawConfig";
import { SchemaEditor } from "./schema/SchemaEditor";
import { DHCP_SCHEMA } from "./schema/schemas";
import { EntityListEditor } from "./schema/EntityListEditor";
import { DHCP_SHARED_NETWORK_GROUP, DHCP_CLIENT_CLASS_GROUP } from "./schema/dhcpEntities";

interface VrfDhcpTabProps {
  vrf: VrfInstance;
  capabilities: NonNullable<VrfCapabilities["dhcp"]>;
  canWrite: boolean;
  /** The VRF screen commits or re-reads the device. */
  locked: boolean;
  /** The host's commit tracker: the VRF screen is locked while a dynamic DNS save runs. */
  run: ScreenBusy["run"];
  onRefresh: () => void;
}

export function VrfDhcpTab({ vrf, capabilities, canWrite, locked, run, onRefresh }: VrfDhcpTabProps) {
  const t = useTranslations("vrfProtocols");
  const td = useTranslations("dhcpServer");
  const tc = useTranslations("common");
  const [editOpen, setEditOpen] = useState(false);
  const [ddnsOpen, setDdnsOpen] = useState(false);
  const ddnsService = useMemo(() => vrfService.dhcpDdns(vrf.name, run), [vrf.name, run]);
  const { ranges, values } = capabilities;
  const dhcp = vrf.dhcp;

  const editor = (
    <SchemaEditor
      open={editOpen}
      onOpenChange={setEditOpen}
      title={t("dhcp.settingsTitle", { vrf: vrf.name })}
      vrfName={vrf.name}
      sections={DHCP_SCHEMA}
      ranges={ranges}
      valueLists={values}
      scope="dhcp"
      rawConfig={dhcp?.raw_config}
      createOp={dhcp?.configured ? undefined : "vrf_dhcp"}
      canWrite={canWrite}
      onSaved={onRefresh}
    />
  );

  if (!dhcp || !dhcp.configured) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <Server className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold mb-2">{t("dhcp.server")}</h3>
        <p className="text-sm text-muted-foreground mb-4">{tc("notConfigured")}</p>
        {canWrite && (
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Settings2 className="h-3.5 w-3.5 mr-1.5" />
            {t("dhcp.configure")}
          </Button>
        )}
        {editor}
      </div>
    );
  }

  const totalSubnets = dhcp.shared_networks.reduce(
    (sum, n) => sum + n.subnets.length,
    0
  );
  const totalMappings = dhcp.shared_networks.reduce(
    (sum, n) => sum + n.subnets.reduce((s, sub) => s + sub.static_mappings, 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-4 gap-4">
        <Card className="border-0 shadow-none bg-muted/50">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">{tc("status")}</p>
            <Badge variant={dhcp.disabled ? "outline" : "secondary"}>
              {dhcp.disabled ? tc("disabled") : t("tabs.active")}
            </Badge>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-none bg-muted/50">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">{t("schema.dhcpSharedNetwork.group.plural")}</p>
            <p className="text-lg font-semibold">{dhcp.shared_networks.length}</p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-none bg-muted/50">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">{t("schema.dhcpSubnet.group.plural")}</p>
            <p className="text-lg font-semibold">{totalSubnets}</p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-none bg-muted/50">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">{t("schema.dhcpStaticMapping.group.plural")}</p>
            <p className="text-lg font-semibold">{totalMappings}</p>
          </CardContent>
        </Card>
      </div>

      {[DHCP_SHARED_NETWORK_GROUP, DHCP_CLIENT_CLASS_GROUP].map((group) => (
        <EntityListEditor
          key={group.label}
          vrfName={vrf.name}
          group={group}
          ranges={ranges}
          rawParent={dhcp.raw_config}
          valueLists={values}
          clientClasses={Object.keys(dhcp.raw_config?.["client-class"] ?? {})}
          canWrite={canWrite}
          locked={locked}
          onRefresh={onRefresh}
        />
      ))}

      {/* Action Buttons */}
      <div className="flex justify-end gap-2">
        {canWrite && (
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Settings2 className="h-3.5 w-3.5 mr-1.5" />
            {t("tabs.editSettings")}
          </Button>
        )}
        {canWrite && capabilities.fields.dynamic_dns_update_kea?.supported && (
          <Button variant="outline" size="sm" onClick={() => setDdnsOpen(true)}>
            {td("page.dynamicDns")}
          </Button>
        )}
        {canWrite && <VrfDeleteService vrfName={vrf.name} service="dhcp" onDeleted={onRefresh} />}
        <VrfRawConfig title={t("dhcp.rawTitle", { vrf: vrf.name })} config={dhcp.raw_config} />
      </div>
      {editor}
      {/* Mounted per open: the form starts from the stored config. */}
      {ddnsOpen && (
        <DHCPDdnsModal
          open
          onOpenChange={setDdnsOpen}
          onSuccess={onRefresh}
          title={t("dhcp.ddnsTitle", { vrf: vrf.name })}
          ddns={dhcp.ddns}
          capabilities={capabilities}
          service={ddnsService}
        />
      )}
    </div>
  );
}
