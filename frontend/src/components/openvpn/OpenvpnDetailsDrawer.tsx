"use client";

import type { ComponentType, ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Activity, Lock, Network, Server, Shield } from "lucide-react";
import type { OpenvpnInterface } from "@/lib/api/openvpn";
import { useOpenvpnModeLabel } from "./OpenvpnFieldControls";

const MISSING = "—";

interface OpenvpnDetailsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interfaceData: OpenvpnInterface | null;
}

/** One label and its value; an unset value is not drawn. */
function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "" || value === false) return null;
  return (
    <div className="grid grid-cols-[180px_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs break-all">{value}</dd>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <Separator className="my-3" />
      <div className="flex items-center gap-2 mb-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <dl>{children}</dl>
    </section>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <div className="text-xs font-semibold text-muted-foreground mt-2">{children}</div>;
}

/** Read-only view of one interface as the device holds it. */
export function OpenvpnDetailsDrawer({ open, onOpenChange, interfaceData }: OpenvpnDetailsDrawerProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const modeLabel = useOpenvpnModeLabel();
  if (!interfaceData) return null;
  const i = interfaceData;
  const separator = t("shared.listSeparator");
  const list = (values: string[] | undefined) => (values && values.length > 0 ? values.join(separator) : null);
  const on = (value: boolean | undefined) => (value ? tc("enabled") : null);
  const server = i.server;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-primary" />
            {i.name}
          </SheetTitle>
          <SheetDescription>{i.description || t("drawer.defaultDescription")}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-1">
          <Section icon={Activity} title={t("drawer.overview")}>
            <Row label={t("mode")} value={<Badge variant="outline">{modeLabel(i.mode)}</Badge>} />
            <Row
              label={tc("status")}
              value={
                i.disabled ? (
                  <Badge variant="secondary" className="bg-gray-500/10 text-gray-500">
                    {tc("disabled")}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-green-600 border-green-600/30">
                    {t("active")}
                  </Badge>
                )
              }
            />
            <Row label={t("fields.deviceType")} value={i.device_type} />
            <Row label={t("fields.protocol")} value={i.protocol} />
            <Row label={tc("vrf")} value={i.vrf} />
            <Row label={t("fields.ipVersion")} value={i.ip_version} />
            <Row label={t("fields.persistentTunnel")} value={on(i.persistent_tunnel)} />
            <Row label={t("fields.useLzo")} value={on(i.use_lzo_compression)} />
            <Row label={t("fields.offloadDco")} value={on(i.offload_dco)} />
            <Row label={t("fields.redirect")} value={i.redirect} />
            <Row label={t("fields.replaceDefaultRoute")} value={on(i.replace_default_route !== null)} />
            <Row label={t("fields.replaceDefaultRouteLocal")} value={i.replace_default_route?.local} />
            <Row label={t("fields.openvpnOptions")} value={list(i.openvpn_options)} />
            <Row label={tc("username")} value={i.authentication?.username} />
            <Row
              label={tc("password")}
              value={i.authentication ? (i.authentication?.password ? t("drawer.passwordSet") : tc("notSet")) : null}
            />
          </Section>

          <Section icon={Network} title={t("tabs.network")}>
            <Row label={t("fields.localHost")} value={i.local_host} />
            <Row label={t("fields.localPort")} value={i.local_port} />
            <Row
              label={t("fields.localAddresses")}
              value={list(i.local_addresses.map((a) => (a.subnet_mask ? `${a.address} / ${a.subnet_mask}` : a.address)))}
            />
            <Row label={t("fields.remoteHosts")} value={list(i.remote_host)} />
            <Row label={t("fields.remotePort")} value={i.remote_port} />
            <Row label={t("fields.remoteAddresses")} value={list(i.remote_address)} />
            <Row label={t("fields.keepAliveInterval")} value={i.keep_alive?.interval} />
            <Row label={t("fields.keepAliveFailureCount")} value={i.keep_alive?.failure_count} />
          </Section>

          <Section icon={Shield} title={t("drawer.encryptionTls")}>
            <Row label={t("fields.cipher")} value={i.encryption?.cipher} />
            <Row label={t("fields.ncpCiphers")} value={list(i.encryption?.ncp_ciphers)} />
            <Row label={t("fields.dataCiphers")} value={list(i.encryption?.data_ciphers)} />
            <Row label={t("fields.dataCiphersFallback")} value={i.encryption?.data_ciphers_fallback} />
            <Row label={t("fields.hash")} value={i.hash} />
            <Row label={t("fields.sharedSecretKey")} value={i.shared_secret_key} />
            <Row label={t("fields.caCertificates")} value={list(i.tls?.ca_certificates)} />
            <Row label={t("fields.certificate")} value={i.tls?.certificate} />
            <Row label={t("fields.dhParameters")} value={i.tls?.dh_params} />
            <Row label={t("fields.tlsKeyModes.auth")} value={i.tls?.auth_key} />
            <Row label={t("fields.tlsKeyModes.crypt")} value={i.tls?.crypt_key} />
            <Row label={t("fields.tlsRole")} value={i.tls?.role} />
            <Row label={t("fields.tlsVersionMin")} value={i.tls?.tls_version_min} />
            <Row label={t("fields.peerFingerprints")} value={list(i.tls?.peer_fingerprints)} />
          </Section>

          {server && (
            <Section icon={Server} title={t("modes.server")}>
              <Row label={t("server.subnets")} value={list(server.subnet)} />
              <Row label={t("server.topology")} value={server.topology} />
              <Row label={t("server.domainName")} value={server.domain_name} />
              <Row label={t("server.maxConnections")} value={server.max_connections} />
              <Row label={t("server.nameServers")} value={list(server.name_server)} />
              <Row label={t("server.rejectUnconfigured")} value={on(server.reject_unconfigured_clients)} />
              <Row
                label={t("server.pushRoutes")}
                value={list(
                  server.push_route.map((r) => (r.metric ? t("drawer.routeWithMetric", { route: r.route, metric: r.metric }) : r.route)),
                )}
              />
              {server.bridge && (
                <>
                  <SubHeading>{t("server.bridge")}</SubHeading>
                  <Row label={t("server.rangeStart")} value={server.bridge.start} />
                  <Row label={t("server.rangeStop")} value={server.bridge.stop} />
                  <Row label={t("server.gateway")} value={server.bridge.gateway} />
                  <Row label={t("fields.subnetMask")} value={server.bridge.subnet_mask} />
                  <Row label={t("server.disableBridge")} value={on(server.bridge.disable)} />
                </>
              )}
              {server.client_ip_pool && (
                <>
                  <SubHeading>{t("server.clientIpPool")}</SubHeading>
                  <Row label={t("server.rangeStart")} value={server.client_ip_pool.start} />
                  <Row label={t("server.rangeStop")} value={server.client_ip_pool.stop} />
                  <Row label={t("fields.subnetMask")} value={server.client_ip_pool.subnet_mask} />
                  <Row label={t("server.disableIpPool")} value={on(server.client_ip_pool.disable)} />
                </>
              )}
              {server.client_ipv6_pool && (
                <>
                  <SubHeading>{t("server.clientIpv6Pool")}</SubHeading>
                  <Row label={t("server.poolBase")} value={server.client_ipv6_pool.base} />
                  <Row label={t("server.disableIpv6Pool")} value={on(server.client_ipv6_pool.disable)} />
                </>
              )}
              {server.mfa_totp && (
                <>
                  <SubHeading>{t("server.mfa")}</SubHeading>
                  <Row label={t("server.mfaTotp")} value={on(true)} />
                  <Row label={t("server.mfaChallenge")} value={server.mfa_totp.challenge} />
                  <Row label={t("server.mfaDigits")} value={server.mfa_totp.digits} />
                  <Row label={t("server.mfaDrift")} value={server.mfa_totp.drift} />
                  <Row label={t("server.mfaSlop")} value={server.mfa_totp.slop} />
                  <Row label={t("server.mfaStep")} value={server.mfa_totp.step} />
                </>
              )}
              {server.clients.length > 0 && (
                <>
                  <SubHeading>{t("server.clients")}</SubHeading>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tc("name")}</TableHead>
                        <TableHead>{tc("status")}</TableHead>
                        <TableHead>{t("server.clientIp")}</TableHead>
                        <TableHead>{t("server.subnets")}</TableHead>
                        <TableHead>{t("server.pushRoutes")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {server.clients.map((c) => (
                        <TableRow key={c.name}>
                          <TableCell className="font-medium">{c.name}</TableCell>
                          <TableCell>{c.disable ? tc("disabled") : t("active")}</TableCell>
                          <TableCell className="font-mono text-xs">{list(c.ip) ?? MISSING}</TableCell>
                          <TableCell className="font-mono text-xs">{list(c.subnet) ?? MISSING}</TableCell>
                          <TableCell className="font-mono text-xs">{list(c.push_route) ?? MISSING}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </Section>
          )}

          {(i.ip || i.ipv6) && (
            <Section icon={Network} title={t("tabs.ip")}>
              {i.ip && (
                <>
                  <SubHeading>{t("ip.ipv4")}</SubHeading>
                  <Row label={t("ip.adjustMss")} value={i.ip.adjust_mss} />
                  <Row label={t("ip.arpCacheTimeout")} value={i.ip.arp_cache_timeout} />
                  <Row label={t("ip.sourceValidation")} value={i.ip.source_validation} />
                  <Row label={t("ip.disableArpFilter")} value={on(i.ip.disable_arp_filter)} />
                  <Row label={t("ip.disableForwarding")} value={on(i.ip.disable_forwarding)} />
                  <Row label={t("ip.enableArpAccept")} value={on(i.ip.enable_arp_accept)} />
                  <Row label={t("ip.enableArpAnnounce")} value={on(i.ip.enable_arp_announce)} />
                  <Row label={t("ip.enableArpIgnore")} value={on(i.ip.enable_arp_ignore)} />
                  <Row label={t("ip.enableDirectedBroadcast")} value={on(i.ip.enable_directed_broadcast)} />
                  <Row label={t("ip.enableProxyArp")} value={on(i.ip.enable_proxy_arp)} />
                  <Row label={t("ip.proxyArpPvlan")} value={on(i.ip.proxy_arp_pvlan)} />
                </>
              )}
              {i.ipv6 && (
                <>
                  <SubHeading>{t("ip.ipv6")}</SubHeading>
                  <Row label={t("ip.adjustMss")} value={i.ipv6.adjust_mss} />
                  <Row label={t("ip.acceptDad")} value={i.ipv6.accept_dad} />
                  <Row label={t("ip.sourceValidation")} value={i.ipv6.source_validation} />
                  <Row label={t("ip.baseReachableTime")} value={i.ipv6.base_reachable_time} />
                  <Row label={t("ip.dadTransmits")} value={i.ipv6.dup_addr_detect_transmits} />
                  <Row label={t("ip.interfaceIdentifier")} value={i.ipv6.address_interface_identifier} />
                  <Row label={t("ip.addressAutoconf")} value={on(i.ipv6.address_autoconf)} />
                  <Row label={t("ip.noDefaultLinkLocal")} value={on(i.ipv6.address_no_default_link_local)} />
                  <Row label={t("ip.disableIpv6Forwarding")} value={on(i.ipv6.disable_forwarding)} />
                  <Row label={t("ip.addressEui64")} value={list(i.ipv6.address_eui64)} />
                </>
              )}
            </Section>
          )}

          {(i.mirror_ingress || i.mirror_egress) && (
            <Section icon={Activity} title={t("tabs.mirror")}>
              <Row label={t("mirror.ingress")} value={i.mirror_ingress} />
              <Row label={t("mirror.egress")} value={i.mirror_egress} />
            </Section>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
