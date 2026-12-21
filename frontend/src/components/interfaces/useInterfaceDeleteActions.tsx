"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { throwIfFailed } from "@/lib/api-error";
import { bondingService, type BondingInterface } from "@/lib/api/bonding";
import { bridgeService, type BridgeInterface } from "@/lib/api/bridge";
import { dummyService, type DummyInterface } from "@/lib/api/dummy";
import { ethernetService } from "@/lib/api/ethernet";
import { vlanDeleteOps, type VlanLevel } from "@/lib/api/ethernet-save-ops";
import { geneveService, type GeneveInterface } from "@/lib/api/geneve";
import { inputService, type InputInterface } from "@/lib/api/input";
import { l2tpv3Service, type L2TPv3Interface } from "@/lib/api/l2tpv3";
import { loopbackService, type LoopbackInterface } from "@/lib/api/loopback";
import { macsecService, type MacsecInterface } from "@/lib/api/macsec";
import { pppoeService, type PppoeInterface } from "@/lib/api/pppoe";
import { pseudoEthernetService, type PseudoEthernetInterface } from "@/lib/api/pseudo-ethernet";
import { sstpcService, type SstpcInterface } from "@/lib/api/sstpc";
import { tunnelService, type TunnelInterface } from "@/lib/api/tunnel";
import type { EthernetInterface, VlanBatchService, VlanParent } from "@/lib/api/types/ethernet";
import { virtualEthernetService, type VirtualEthernetInterface } from "@/lib/api/virtual-ethernet";
import { configuredPeer, virtualEthernetDeleteProblem } from "@/lib/api/virtual-ethernet-save-ops";
import { vtiService, type VtiInterface } from "@/lib/api/vti";
import { vxlanService, type VxlanInterface } from "@/lib/api/vxlan";
import { wirelessService, type WirelessInterface } from "@/lib/api/wireless";
import { wwanService, type WwanInterface } from "@/lib/api/wwan";

/** The `vlan` catalog's key of each VLAN level. */
export const VLAN_LEVEL_KEY = { vif: "vif", "vif-s": "vifS", "vif-c": "vifC" } as const satisfies Record<VlanLevel, string>;

/** A VLAN row the delete confirm removes from its parent. */
export interface VlanDeleteTarget {
  level: VlanLevel;
  parentInterface: string;
  vlanId: string;
  /** The vif-s of a vif-c. */
  sVlanId?: string;
  description: string | null;
  addresses: string[];
}

/** True while one of `parents` still has the VLAN, so a confirm opened for it stays open. */
export function vlanTargetPresent(parents: VlanParent[], target: VlanDeleteTarget): boolean {
  const parent = parents.find((p) => p.name === target.parentInterface);
  if (!parent) return false;
  if (target.level === "vif") return parent.vif.some((vif) => vif.vlan_id === target.vlanId);
  if (target.level === "vif-s") return parent.vif_s.some((vifS) => vifS.vlan_id === target.vlanId);
  const vifS = parent.vif_s.find((s) => s.vlan_id === target.sVlanId);
  return !!vifS && vifS.vif_c.some((vifC) => vifC.vlan_id === target.vlanId);
}

/** The confirm text, then the details of what goes with the interface in one muted line. */
function DeleteDescription({ confirm, details, warning }: { confirm: string; details: ReactNode[]; warning?: string | null }) {
  const shown = details.filter((detail) => !!detail);
  return (
    <span className="block space-y-2">
      <span className="block">{confirm}</span>
      {shown.length > 0 && (
        <span className="mt-2 block rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
          {shown.map((detail, i) => (
            <span key={i}>
              {i > 0 && <> &middot; </>}
              {detail}
            </span>
          ))}
        </span>
      )}
      {warning && (
        <span className="mt-2 block rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-sm font-medium text-amber-600">
          {warning}
        </span>
      )}
    </span>
  );
}

const vlanCount = (iface: { vif: unknown[]; vif_s: { vif_c: unknown[] }[] }) =>
  iface.vif.length + iface.vif_s.reduce((count, vifS) => count + 1 + vifS.vif_c.length, 0);

/**
 * The page delete confirm of each interface kind and of a VLAN, for the shared `PageConfirmDialog`.
 * Each `run` throws on a rejected commit, so the dialog stays open with the device error; the
 * caller adds the `onSuccess` reload.
 */
export function useInterfaceDeleteActions() {
  const tc = useTranslations("common");
  const tEthernet = useTranslations("ethernet");
  const tVlan = useTranslations("vlan");
  const tBonding = useTranslations("bonding");
  const tBridge = useTranslations("bridgeInterface");
  const tDummy = useTranslations("dummy");
  const tGeneve = useTranslations("geneve");
  const tInput = useTranslations("input");
  const tL2tpv3 = useTranslations("l2tpv3");
  const tLoopback = useTranslations("loopback");
  const tMacsec = useTranslations("macsec");
  const tPppoe = useTranslations("pppoe");
  const tPseudo = useTranslations("pseudoEthernet");
  const tSstpc = useTranslations("sstpc");
  const tTunnel = useTranslations("tunnel");
  const tVeth = useTranslations("virtualEthernet");
  const tVti = useTranslations("vti");
  const tVxlan = useTranslations("vxlan");
  const tWireless = useTranslations("wireless");
  const tWwan = useTranslations("wwan");

  const addressCount = (addresses: string[]) =>
    addresses.length > 0 ? tEthernet("delete.addressCount", { count: addresses.length }) : null;
  const vlans = (count: number) => (count > 0 ? tEthernet("delete.vlanCount", { count }) : null);

  const action = (
    title: string,
    description: ReactNode,
    failedMessage: string,
    run: () => Promise<unknown>,
  ): PageConfirmAction => ({
    title,
    description,
    confirmLabel: tc("deleteInterface"),
    failedMessage,
    destructive: true,
    run,
  });

  return {
    ethernet: (iface: EthernetInterface) =>
      action(
        tEthernet("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tEthernet("delete.confirm")}
          details={[addressCount(iface.addresses), vlans(vlanCount(iface)), iface.description]}
        />,
        tEthernet("delete.failed"),
        () => ethernetService.deleteInterface(iface.name),
      ),

    vlan: (target: VlanDeleteTarget, service: VlanBatchService): PageConfirmAction => {
      const name =
        target.level === "vif-c"
          ? `${target.parentInterface}.${target.sVlanId}.${target.vlanId}`
          : `${target.parentInterface}.${target.vlanId}`;
      const ids = target.level === "vif-c" ? [target.sVlanId ?? "", target.vlanId] : [target.vlanId];
      return {
        title: tVlan("delete.title", { name }),
        description: (
          <DeleteDescription
            confirm={tVlan("delete.confirm")}
            details={[
              tVlan(`delete.types.${VLAN_LEVEL_KEY[target.level]}`),
              addressCount(target.addresses),
              target.description,
            ]}
          />
        ),
        confirmLabel: tc("delete"),
        failedMessage: tVlan("delete.failed"),
        destructive: true,
        // Every parent type's service throws on a rejected commit.
        run: () => service.batchConfigure(target.parentInterface, vlanDeleteOps(target.level, ids)),
      };
    },

    bonding: (iface: BondingInterface) =>
      action(
        tEthernet("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tBonding("delete.confirm")}
          details={[
            iface.mode ? tBonding("delete.mode", { mode: iface.mode }) : null,
            iface.members.length > 0 ? tBonding("delete.memberCount", { count: iface.members.length }) : null,
            addressCount(iface.addresses),
            vlans(vlanCount(iface)),
          ]}
        />,
        tEthernet("delete.failed"),
        () => bondingService.deleteInterface(iface.name),
      ),

    bridge: (iface: BridgeInterface) =>
      action(
        tEthernet("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tBridge("delete.confirm")}
          details={[
            iface.members.length > 0 ? tBridge("delete.memberCount", { count: iface.members.length }) : null,
            addressCount(iface.addresses),
            vlans(iface.vif.length),
          ]}
        />,
        tEthernet("delete.failed"),
        () => bridgeService.deleteInterface(iface.name),
      ),

    dummy: (iface: DummyInterface) =>
      action(
        tDummy("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tDummy("delete.confirm")}
          details={[
            iface.addresses.length > 0 ? tDummy("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.description,
          ]}
        />,
        tDummy("delete.failed"),
        () => dummyService.deleteInterface(iface.name),
      ),

    geneve: (iface: GeneveInterface) =>
      action(
        tGeneve("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tGeneve("delete.confirm")}
          details={[
            iface.addresses.length > 0 ? tGeneve("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.remote ? tGeneve("delete.remote", { remote: iface.remote }) : null,
            iface.vni ? tGeneve("delete.vni", { vni: iface.vni }) : null,
            iface.description,
          ]}
        />,
        tGeneve("delete.failed"),
        () => geneveService.deleteInterface(iface.name),
      ),

    input: (iface: InputInterface) =>
      action(
        tInput("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tInput("delete.confirm")}
          details={[iface.redirect ? tInput("delete.redirect", { redirect: iface.redirect }) : null, iface.description]}
        />,
        tInput("delete.failed"),
        async () => throwIfFailed(await inputService.deleteInterface(iface.name)),
      ),

    l2tpv3: (iface: L2TPv3Interface) =>
      action(
        tL2tpv3("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tL2tpv3("delete.confirm")}
          details={[
            iface.addresses.length > 0 ? tL2tpv3("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.remote ? tL2tpv3("delete.remote", { remote: iface.remote }) : null,
            iface.tunnel_id ? tL2tpv3("delete.tunnelId", { id: iface.tunnel_id }) : null,
            iface.description,
          ]}
        />,
        tL2tpv3("delete.failed"),
        () => l2tpv3Service.deleteInterface(iface.name),
      ),

    loopback: (iface: LoopbackInterface) =>
      action(
        tLoopback("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tLoopback("delete.confirm")}
          details={[
            iface.addresses.length > 0 ? tLoopback("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.description,
          ]}
        />,
        tLoopback("delete.failed"),
        async () => throwIfFailed(await loopbackService.deleteInterface(iface.name)),
      ),

    macsec: (iface: MacsecInterface) => {
      const strong = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>;
      const securityMode = iface.security?.static ? tMacsec("delete.modeStatic") : iface.security?.mka ? "MKA" : null;
      return action(
        tMacsec("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tMacsec("delete.confirm")}
          details={[
            iface.source_interface ? tMacsec.rich("delete.source", { value: iface.source_interface, strong }) : null,
            iface.security?.cipher ? tMacsec.rich("delete.cipher", { value: iface.security.cipher, strong }) : null,
            securityMode ? tMacsec.rich("delete.mode", { value: securityMode, strong }) : null,
            iface.addresses.length > 0 ? tMacsec("delete.addressCount", { count: iface.addresses.length }) : null,
          ]}
        />,
        tMacsec("delete.failed"),
        () => macsecService.deleteInterface(iface.name),
      );
    },

    pppoe: (iface: PppoeInterface) => {
      const username = iface.authentication?.username;
      return action(
        tPppoe("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tPppoe("delete.confirm")}
          details={[
            iface.source_interface ? tPppoe("delete.source", { source: iface.source_interface }) : null,
            iface.access_concentrator ? tPppoe("delete.ac", { name: iface.access_concentrator }) : null,
            iface.service_name ? tPppoe("delete.service", { name: iface.service_name }) : null,
            username ? tPppoe("delete.user", { name: username }) : null,
          ]}
        />,
        tPppoe("delete.failed"),
        () => pppoeService.deleteInterface(iface.name),
      );
    },

    pseudoEthernet: (iface: PseudoEthernetInterface) =>
      action(
        tPseudo("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tPseudo("delete.confirm")}
          details={[
            iface.source_interface ? tPseudo("delete.source", { source: iface.source_interface }) : null,
            iface.mode ? tPseudo("delete.mode", { mode: iface.mode }) : null,
            addressCount(iface.addresses),
            vlans(vlanCount(iface)),
          ]}
        />,
        tPseudo("delete.failed"),
        () => pseudoEthernetService.deleteInterface(iface.name),
      ),

    sstpc: (iface: SstpcInterface) => {
      const strong = (value: string) => <span className="font-medium text-foreground">{value}</span>;
      const username = iface.authentication?.username;
      return action(
        tSstpc("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tSstpc("delete.confirm")}
          details={[
            iface.server ? (
              <>
                {tSstpc("delete.server")} {strong(iface.port ? `${iface.server}:${iface.port}` : iface.server)}
              </>
            ) : null,
            username ? (
              <>
                {tSstpc("delete.user")} {strong(username)}
              </>
            ) : null,
            iface.description,
          ]}
        />,
        tSstpc("delete.failed"),
        async () => throwIfFailed(await sstpcService.deleteInterface(iface.name)),
      );
    },

    tunnel: (iface: TunnelInterface) =>
      action(
        tTunnel("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tTunnel("delete.confirm")}
          details={[
            iface.encapsulation,
            iface.addresses.length > 0 ? tTunnel("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.description,
          ]}
        />,
        tTunnel("delete.failed"),
        () => tunnelService.deleteInterface(iface.name),
      ),

    /** `others` are the other configured virtual-ethernet ends: a configured peer goes with the interface. */
    virtualEthernet: (iface: VirtualEthernetInterface, others: VirtualEthernetInterface[]) => {
      const peer = configuredPeer(iface, others);
      return action(
        peer
          ? tVeth("delete.titlePair", { name: iface.name, peer: peer.name })
          : tVeth("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={peer ? tVeth("delete.confirmPair") : tVeth("delete.confirm")}
          details={[addressCount(iface.addresses), vlans(vlanCount(iface))]}
        />,
        tVeth("delete.failed"),
        async () => {
          // The device fails the delete of a pair with an end in a network namespace; said here, without posting.
          const refused = virtualEthernetDeleteProblem(iface, others);
          if (refused) throw new Error(tVeth(`delete.${refused.key}`, refused.values));
          return virtualEthernetService.deleteInterface(iface, others);
        },
      );
    },

    vti: (iface: VtiInterface) =>
      action(
        tVti("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tVti("delete.confirm")}
          details={[
            iface.addresses.length > 0 ? tVti("delete.addressCount", { count: iface.addresses.length }) : null,
            iface.description,
          ]}
        />,
        tVti("delete.failed"),
        () => vtiService.deleteInterface(iface.name),
      ),

    vxlan: (iface: VxlanInterface) =>
      action(
        tVxlan("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tVxlan("delete.confirm")}
          details={[]}
          warning={
            iface.vlan_to_vni.length > 0 ? tVxlan("delete.mappingsWarning", { count: iface.vlan_to_vni.length }) : null
          }
        />,
        tVxlan("delete.failed"),
        () => vxlanService.deleteInterface(iface.name),
      ),

    wireless: (iface: WirelessInterface) =>
      action(
        tEthernet("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tEthernet("delete.confirm")}
          details={[iface.ssid ? tWireless("delete.ssid", { ssid: iface.ssid }) : null, addressCount(iface.addresses)]}
        />,
        tEthernet("delete.failed"),
        () => wirelessService.deleteInterface(iface.name),
      ),

    wwan: (iface: WwanInterface) =>
      action(
        tEthernet("delete.title", { name: iface.name }),
        <DeleteDescription
          confirm={tEthernet("delete.confirm")}
          details={[iface.apn ? tWwan("delete.apn", { apn: iface.apn }) : null, addressCount(iface.addresses)]}
        />,
        tEthernet("delete.failed"),
        () => wwanService.deleteInterface(iface.name),
      ),
  };
}
