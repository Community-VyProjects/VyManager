import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { messageCatalog } from "@/lib/test-messages";
import { sourceCode } from "@/lib/test-source";

// The page Cancel / Apply confirm is one shared dialog. These checks catch a screen
// growing its own copy again.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SHARED = "src/components/ui/page-confirm-dialog.tsx";
const CALLERS = [
  "src/app/firewall/bridge/page.tsx",
  "src/app/firewall/flowtables/page.tsx",
  "src/app/firewall/groups/page.tsx",
  "src/app/network/interfaces/page.tsx",
  "src/app/network/vrf/page.tsx",
  "src/app/pki/page.tsx",
  "src/app/policies/access-list/page.tsx",
  "src/app/policies/local-route/page.tsx",
  "src/app/policies/prefix-list/page.tsx",
  "src/app/policies/route-map/page.tsx",
  "src/app/policies/route/page.tsx",
  "src/app/routing/static-failover/static-routes/page.tsx",
  "src/app/service/ipoe-server/page.tsx",
  "src/app/service/pppoe-server/page.tsx",
  "src/app/sites/page.tsx",
  "src/app/vpn/ipsec/page.tsx",
  "src/app/vpn/l2tp/page.tsx",
  "src/app/vpn/openvpn/page.tsx",
  "src/app/vpn/wireguard/page.tsx",
  "src/components/authentication/AuthenticationSettings.tsx",
  "src/components/authentication/RoleMappingManager.tsx",
  "src/components/babel/BabelContent.tsx",
  "src/components/bfd/BfdContent.tsx",
  "src/components/bgp/BgpContent.tsx",
  "src/components/container/ContainerContent.tsx",
  "src/components/container/ContainersTab.tsx",
  "src/components/container/ImagesTab.tsx",
  "src/components/container/NetworksTab.tsx",
  "src/components/container/RegistriesTab.tsx",
  "src/components/failover/FailoverContent.tsx",
  "src/components/high-availability/HighAvailabilityContent.tsx",
  "src/components/igmp-proxy/IgmpProxyContent.tsx",
  "src/components/interfaces/InterfaceVlans.tsx",
  "src/components/isis/IsisContent.tsx",
  "src/components/layout/Sidebar.tsx",
  "src/components/monitoring/SshHostKeyReset.tsx",
  "src/components/load-balancing/HAProxyContent.tsx",
  "src/components/load-balancing/HAProxyRulesPanel.tsx",
  "src/components/load-balancing/WANContent.tsx",
  "src/components/mpls/MplsContent.tsx",
  "src/components/nhrp/NhrpContent.tsx",
  "src/components/openfabric/OpenfabricContent.tsx",
  "src/components/organizations/OrgManagement.tsx",
  "src/components/ospf/OspfContent.tsx",
  "src/components/ospfv3/Ospfv3Content.tsx",
  "src/components/pim/PimContent.tsx",
  "src/components/pim6/Pim6Content.tsx",
  "src/components/policies/PolicyListContent.tsx",
  "src/components/qos/QoSContent.tsx",
  "src/components/rip/RipContent.tsx",
  "src/components/ripng/RipngContent.tsx",
  "src/components/rpki/RpkiContent.tsx",
  "src/components/service/broadcast-relay/BroadcastRelayContent.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncContent.tsx",
  "src/components/service/console-server/ConsoleServerContent.tsx",
  "src/components/service/dhcp-relay/DHCPRelayContent.tsx",
  "src/components/service/dhcp-server/DHCPServerContent.tsx",
  "src/components/service/dhcpv6-relay/DHCPv6RelayContent.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerContent.tsx",
  "src/components/service/dns-dynamic/DNSDynamicContent.tsx",
  "src/components/service/dns-forwarding/DNSForwardingContent.tsx",
  "src/components/service/event-handler/EventHandlerContent.tsx",
  "src/components/service/lldp/LLDPContent.tsx",
  "src/components/service/mdns/MdnsContent.tsx",
  "src/components/service/monitoring/ServiceMonitoringContent.tsx",
  "src/components/service/ndp-proxy/NdpProxyContent.tsx",
  "src/components/service/router-advert/RouterAdvertContent.tsx",
  "src/components/service/salt-minion/SaltMinionContent.tsx",
  "src/components/service/sla/SLAContent.tsx",
  "src/components/service/snmp/SNMPContent.tsx",
  "src/components/service/ssh/SSHContent.tsx",
  "src/components/service/suricata/SuricataContent.tsx",
  "src/components/service/suricata/SuricataEditor.tsx",
  "src/components/service/tftp-server/TFTPServerContent.tsx",
  "src/components/service/webproxy/WebProxyContent.tsx",
  "src/components/system/settings/ArchiveRestoreModal.tsx",
  "src/components/system/settings/ConfigManagementCard.tsx",
  "src/components/system/settings/ConntrackPanel.tsx",
  "src/components/system/settings/EntryListCard.tsx",
  "src/components/system/settings/FlowAccountingPanel.tsx",
  "src/components/system/settings/HostMappingPanel.tsx",
  "src/components/system/settings/LoginAuthPanel.tsx",
  "src/components/system/settings/SyslogPanel.tsx",
  "src/components/system/settings/TaskSchedulerPanel.tsx",
  "src/components/system/settings/UserManagementPanel.tsx",
  "src/components/tokens/ApiTokensPanel.tsx",
  "src/components/traffic-engineering/TrafficEngineeringContent.tsx",
  "src/components/user-management/ManageUserAccessView.tsx",
  "src/components/user-management/UsersTab.tsx",
  "src/components/vrf/VrfContent.tsx",
  "src/components/vrf/VrfDeleteService.tsx",
  "src/components/vrf/VrfSettingsTab.tsx",
  "src/components/vrf/VrfStaticRoutesTab.tsx",
];
const REMOVED_COPIES = [
  "src/components/isis/IsisConfirmDialog.tsx",
  "src/components/service/dhcpv6-server/DHCPv6ServerConfirmDialog.tsx",
  "src/components/service/dns-forwarding/DNSForwardingConfirmDialog.tsx",
  "src/components/babel/DeleteBabelInterfaceModal.tsx",
  "src/components/bfd/DeleteBfdItemModal.tsx",
  "src/components/bgp/DeleteBgpNeighborModal.tsx",
  "src/components/bgp/DeleteBgpPeerGroupModal.tsx",
  "src/components/container/DeleteContainerModal.tsx",
  "src/components/container/DeleteNetworkModal.tsx",
  "src/components/container/DeleteRegistryModal.tsx",
  "src/components/failover/DeleteFailoverRouteModal.tsx",
  "src/components/firewall/DeleteBridgeRuleModal.tsx",
  "src/components/firewall/DeleteCustomBridgeChainModal.tsx",
  "src/components/firewall/DeleteFlowtableModal.tsx",
  "src/components/firewall/DeleteGroupModal.tsx",
  "src/components/input/DeleteInputModal.tsx",
  "src/components/interfaces/DeleteBondingModal.tsx",
  "src/components/interfaces/DeleteBridgeModal.tsx",
  "src/components/interfaces/DeleteDummyModal.tsx",
  "src/components/interfaces/DeleteGeneveModal.tsx",
  "src/components/interfaces/DeleteInterfaceModal.tsx",
  "src/components/interfaces/DeleteL2TPv3Modal.tsx",
  "src/components/interfaces/DeleteLoopbackModal.tsx",
  "src/components/interfaces/DeleteMacsecModal.tsx",
  "src/components/interfaces/DeletePppoeModal.tsx",
  "src/components/interfaces/DeletePseudoEthernetModal.tsx",
  "src/components/interfaces/DeleteSstpcModal.tsx",
  "src/components/interfaces/DeleteTunnelModal.tsx",
  "src/components/interfaces/DeleteVirtualEthernetModal.tsx",
  "src/components/interfaces/DeleteVtiModal.tsx",
  "src/components/interfaces/DeleteVxlanModal.tsx",
  "src/components/interfaces/DeleteWirelessModal.tsx",
  "src/components/interfaces/DeleteWwanModal.tsx",
  "src/components/network/DeleteEthernetModal.tsx",
  "src/components/network/DeleteVLANModal.tsx",
  "src/components/igmp-proxy/DeleteIgmpProxyInterfaceModal.tsx",
  "src/components/nhrp/NhrpDeleteDialog.tsx",
  "src/components/openvpn/DeleteOpenvpnModal.tsx",
  "src/components/openfabric/OpenfabricDeleteDialog.tsx",
  "src/components/ospf/DeleteOspfModal.tsx",
  "src/components/ospfv3/DeleteOspfv3Modal.tsx",
  "src/components/pim/DeletePimItemModal.tsx",
  "src/components/pim6/DeletePim6ItemModal.tsx",
  "src/components/pki/DeletePKIItemModal.tsx",
  "src/components/policies/DeleteAccessListModal.tsx",
  "src/components/policies/DeleteAccessListRuleModal.tsx",
  "src/components/policies/DeleteAsPathListModal.tsx",
  "src/components/policies/DeleteAsPathListRuleModal.tsx",
  "src/components/policies/DeleteCommunityListModal.tsx",
  "src/components/policies/DeleteCommunityListRuleModal.tsx",
  "src/components/policies/DeleteExtCommunityListModal.tsx",
  "src/components/policies/DeleteExtCommunityListRuleModal.tsx",
  "src/components/policies/DeleteLargeCommunityListModal.tsx",
  "src/components/policies/DeleteLargeCommunityListRuleModal.tsx",
  "src/components/policies/DeleteLocalRouteModal.tsx",
  "src/components/policies/DeletePrefixListModal.tsx",
  "src/components/policies/DeletePrefixListRuleModal.tsx",
  "src/components/policies/DeleteRouteMapModal.tsx",
  "src/components/policies/DeleteRouteMapRuleModal.tsx",
  "src/components/policies/DeleteRoutePolicyModal.tsx",
  "src/components/policies/DeleteRouteRuleModal.tsx",
  "src/components/qos/QoSConfirmDeleteModal.tsx",
  "src/components/rip/DeleteRipModal.tsx",
  "src/components/ripng/DeleteRipngModal.tsx",
  "src/components/routing/DeleteArpEntryModal.tsx",
  "src/components/routing/DeleteMrouteModal.tsx",
  "src/components/routing/DeleteNeighborProxyModal.tsx",
  "src/components/routing/DeleteRoutingTableModal.tsx",
  "src/components/routing/DeleteStaticRouteModal.tsx",
  "src/components/rpki/DeleteRpkiItemModal.tsx",
  "src/components/service/broadcast-relay/DeleteBroadcastRelayInstanceModal.tsx",
  "src/components/service/dhcp-server/DeleteDHCPModal.tsx",
  "src/components/service/dhcp-server/DeleteStaticMappingModal.tsx",
  "src/components/service/event-handler/DeleteEventModal.tsx",
  "src/components/service/ipoe-server/DeleteConfirmModal.tsx",
  "src/components/service/lldp/DeleteLLDPInterfaceModal.tsx",
  "src/components/service/ndp-proxy/DeleteNdpProxyInterfaceModal.tsx",
  "src/components/service/pppoe-server/DeleteConfirmModal.tsx",
  "src/components/service/router-advert/DeleteRouterAdvertInterfaceModal.tsx",
  "src/components/service/tftp-server/DeleteListenAddressModal.tsx",
  "src/components/sites/DeleteInstanceModal.tsx",
  "src/components/sites/DeleteSiteModal.tsx",
  "src/components/system/settings/SettingsConfirmDialog.tsx",
  "src/components/traffic-engineering/DeleteTeItemModal.tsx",
  "src/components/user-management/DeleteUserModal.tsx",
  "src/components/vpn/ipsec/DeleteConfirmModal.tsx",
  "src/components/vpn/l2tp/DeleteConfirmModal.tsx",
  "src/components/vpn/DeleteInterfaceModal.tsx",
  "src/components/vpn/DeletePeerModal.tsx",
  "src/components/vrf/DeleteVrfModal.tsx",
];

describe("page confirm dialog", () => {
  it("keeps the dialog open on a failed change and ignores a close while it runs", () => {
    const src = read(SHARED);
    assert.match(src, /event\.preventDefault\(\);/);
    assert.match(src, /if \(!next && running\) return;/);
    assert.match(src, /setError\(caughtMessage\(err, action\.failedMessage\)\);\n\s*return;/);
    assert.match(src, /onOpenChange\(false\);\n\s*action\.onSuccess\?\.\(\);/);
    assert.match(src, /<FormErrorLine message=\{error\} \/>/);
    assert.match(src, /if \(open\) setError\(null\);/);
    assert.doesNotMatch(src, /useEffect/);
  });

  it("shows a choice of the question as a checkbox the caller keeps, locked while the change runs", () => {
    const src = read(SHARED);
    assert.match(src, /option\?: \{ label: string; checked: boolean; onCheckedChange: \(checked: boolean\) => void \};/);
    assert.match(src, /\{action\?\.option && \(/);
    assert.match(src, /<Checkbox\n\s*id=\{optionId\}\n\s*checked=\{action\.option\.checked\}\n\s*onCheckedChange=\{\(checked\) => action\.option\?\.onCheckedChange\(checked === true\)\}\n\s*disabled=\{running\}\n\s*\/>/);
    assert.match(src, /<Label htmlFor=\{optionId\} className="cursor-pointer">/);
  });

  it("is the only page confirm in the screens that had their own", () => {
    for (const file of REMOVED_COPIES) {
      assert.equal(existsSync(join(FRONTEND, file)), false, file);
    }
    for (const file of CALLERS) {
      const src = read(file);
      assert.match(src, /import \{ PageConfirmDialog(, type PageConfirmAction)? \} from "@\/components\/ui\/page-confirm-dialog";/, file);
      assert.doesNotMatch(src, /<AlertDialog\b/, file);
      assert.doesNotMatch(src, /ConfirmDialog"|Delete\w*Modal|Delete\w*Dialog\b/, file);
    }
    for (const file of [
      "container/ContainerContent.tsx",
      "container/ContainersTab.tsx",
      "container/ImagesTab.tsx",
      "container/NetworksTab.tsx",
      "container/RegistriesTab.tsx",
      "high-availability/HighAvailabilityContent.tsx",
      "mpls/MplsContent.tsx",
      "nhrp/NhrpContent.tsx",
      "openfabric/OpenfabricContent.tsx",
      "service/conntrack-sync/ConntrackSyncContent.tsx",
      "service/console-server/ConsoleServerContent.tsx",
      "service/dhcp-relay/DHCPRelayContent.tsx",
      "service/dhcpv6-relay/DHCPv6RelayContent.tsx",
      "service/dns-dynamic/DNSDynamicContent.tsx",
      "service/event-handler/EventHandlerContent.tsx",
      "service/lldp/LLDPContent.tsx",
      "service/mdns/MdnsContent.tsx",
      "service/monitoring/ServiceMonitoringContent.tsx",
      "service/ndp-proxy/NdpProxyContent.tsx",
      "service/salt-minion/SaltMinionContent.tsx",
      "service/sla/SLAContent.tsx",
      "service/ssh/SSHContent.tsx",
      "service/tftp-server/TFTPServerContent.tsx",
      "service/webproxy/WebProxyContent.tsx",
    ]) {
      const src = read(`src/components/${file}`);
      assert.match(src, /<PageConfirmDialog open=\{confirmOpen\} onOpenChange=\{setConfirmOpen\} action=\{confirm\} \/>/, file);
      assert.equal(src.match(/setConfirm\(/g)?.length, file === "container/ContainersTab.tsx" ? 2 : 1, file);
    }
    assert.doesNotMatch(read("src/components/high-availability/HighAvailabilityContent.tsx"), /function ConfirmDialog\b/);
    assert.match(read("src/components/isis/IsisFrrCard.tsx"), /import type \{ PageConfirmAction \} from "@\/components\/ui\/page-confirm-dialog";/);
  });

  it("deletes every interface kind, VLAN and VPP interface through the one interfaces page confirm", () => {
    const page = read("src/app/network/interfaces/page.tsx");
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.match(page, /<PageConfirmDialog\n\s*open=\{deleteOpen\}\n\s*onOpenChange=\{setDeleteOpen\}\n\s*action=\{currentDelete \?\? deleteState\?\.opened \?\? null\}\n\s*\/>/);
    assert.equal(page.match(/setDeleteState\(/g)?.length, 1);
    // Only a writer opens it, and only for a subject on screen.
    assert.match(page, /const openDelete = \(subject: DeleteSubject\) => \{\n\s*if \(!canWriteSelectedType\(\)\) return;\n\s*const opened = deleteConfirm\(subject\);\n\s*if \(!opened\) return;/);
    // Built each render from the lists on screen; a refresh that drops the subject closes the confirm.
    assert.match(page, /const currentDelete = deleteState && deleteConfirm\(deleteState\.subject\);\n\s*if \(deleteOpen && !currentDelete\) setDeleteOpen\(false\);/);
    assert.match(page, /const row = rows\.find\(\(r\) => r\.name === name\);\n\s*return row \? \{ \.\.\.build\(row\), onSuccess: \(\) => void done\(\) \} : null;/);
    for (const kind of [
      "ethernet", "vxlan", "tunnel", "dummy", "geneve", "input", "l2tpv3", "loopback", "macsec", "bonding",
      "pppoe", "pseudo-ethernet", "sstpc", "virtual-ethernet", "vti", "wireless", "wwan", "bridge", "vlan", "vpp",
    ]) {
      assert.match(page, new RegExp(`case "${kind}":`), kind);
      assert.match(page, new RegExp(`openDelete\\(\\{ kind: "${kind}"`), kind);
    }
    assert.match(page, /const row = findVlanTarget\(parents, subject\.target\);\n\s*return row \? \{ \.\.\.deleteActions\.vlan\(subject\.target, row, service\), onSuccess: \(\) => void reload\(\) \} : null;/);
    assert.match(page, /bridge: \{ parents: bridgeInterfaces, service: bridgeService \},/);
    assert.match(page, /if \(!vppRows\[target\.subType\]\.some\(\(row\) => row\.name === target\.name\)\) return null;/);
    assert.doesNotMatch(page, /: ApiError = \{/);

    const actions = read("src/components/interfaces/useInterfaceDeleteActions.tsx");
    // Every client throws a rejected commit itself.
    assert.doesNotMatch(actions, /throwIfFailed/);
    // A pair the device cannot delete is said when the confirm opens, and Apply does not post.
    assert.match(actions, /warning=\{refused\}/);
    assert.match(actions, /if \(refused\) throw new Error\(refused\);\n\s*return virtualEthernetService\.deleteInterface\(iface, others\);/);

    // The VLANs tab of the interface dialogs uses the same confirm.
    const vlans = read("src/components/interfaces/InterfaceVlans.tsx");
    assert.match(vlans, /deleteAction: currentDelete \?\? deleteState\?\.opened \?\? null,/);
    assert.match(vlans, /<PageConfirmDialog open=\{vlans\.deleteOpen\} onOpenChange=\{vlans\.setDeleteOpen\} action=\{vlans\.deleteAction\} \/>/);
    assert.match(vlans, /const row = live && findVlanTarget\(\[live\], target\);/);
    assert.match(vlans, /if \(deleteOpen && !currentDelete\) setDeleteOpen\(false\);/);
    for (const file of ["PseudoEthernetModal", "VirtualEthernetModal", "WirelessModal"]) {
      const modal = read(`src/components/interfaces/${file}.tsx`);
      assert.match(modal, /<InterfaceVlanDialogs vlans=\{vlans\} \/>/, file);
      // The list and the dialogs live in one place, not in a copy per interface type.
      assert.doesNotMatch(modal, /ComprehensiveVLANModal|findVlanTarget|const LEVEL_KEY\b/, file);
    }
    assert.doesNotMatch(read("src/components/network/ComprehensiveVLANModal.tsx"), /const LEVEL_KEY\b/);
    assert.doesNotMatch(read("src/components/network/index.ts"), /DeleteEthernetModal/);
  });

  it("opens the monitoring tabs' removals through the page confirm", () => {
    for (const tab of ["TelegrafTab", "ZabbixTab", "PrometheusTab", "NetworkEventTab"]) {
      const src = read(`src/components/service/monitoring/${tab}.tsx`);
      assert.match(src, /import type \{ PageConfirmAction \} from "@\/components\/ui\/page-confirm-dialog";/, tab);
      assert.match(src, /onConfirm: \(action: PageConfirmAction\) => void;/, tab);
      assert.doesNotMatch(src, /<AlertDialog\b|setDeleteError|setDeleting/, tab);
      assert.equal(src.match(/onConfirm\(\{/g)?.length, 1, tab);
    }
    const page = read("src/components/service/monitoring/ServiceMonitoringContent.tsx");
    assert.equal(page.match(/onConfirm=\{openConfirm\}/g)?.length, 4);
  });

  it("deletes a firewall group through the page confirm, for a writer and a group still on screen", () => {
    const page = read("src/app/firewall/groups/page.tsx");
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.match(page, /const openConfirm = \(group: FirewallGroup\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(group\);\n\s*setConfirmOpen\(true\);/);
    // One opener sets the subject and nothing clears it, so the text holds while the dialog closes.
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    // Two types can hold the same name: the subject is found by both.
    assert.match(page, /\(group\) => group\.type === confirmSubject\?\.type && group\.name === confirmSubject\.name,/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(page, /run: answeredRun\(\(\) => firewallGroupsService\.deleteGroup\(group\), t\("delete\.failed"\)\),\n\s*onSuccess: \(\) => void reload\(\),/);
    for (const locale of ["en", "zh-CN"]) {
      const words = messageCatalog(locale, "firewallGroups").delete;
      assert.deepEqual(Object.keys(words), ["title", "question", "failed"], locale);
      // The question only: it names the type and the group, with no consequence line.
      assert.match(words.question, /^[^.。?？]*\{type\}[^.。?？]*\{name\}[^.。?？]*[?？]$/, locale);
    }
  });

  it("deletes PKI items, the x509 defaults and the whole tree through one page confirm", () => {
    const page = read("src/app/pki/page.tsx");
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.match(page, /const openConfirm = \(subject: PKIConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);\n\s*setConfirmOpen\(true\);/);
    // One opener sets the subject and nothing clears it, so the text holds while the dialog closes.
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(page, /run: answeredRun\(\(\) => pkiService\.deleteAllPKI\(\), /);
    assert.match(page, /run: answeredRun\(\(\) => pkiService\.clearX509Defaults\(\), /);
    assert.match(page, /run: answeredRun\(\(\) => pkiService\.deleteItem\(kind, name\), failed\),/);
    for (const locale of ["en", "zh-CN"]) {
      const { page: words, delete: item } = messageCatalog(locale, "pki");
      for (const question of [words.deleteAllQuestion, words.clearX509Question, item.question]) {
        assert.match(question, /^[^.。?？]*[?？]$/, locale);
      }
    }
    // An empty `pki` node still counts: the delete goes by the parse's `configured`.
    assert.match(page, /\{hasWrite && config\.configured && \(/);
    assert.match(page, /\{x509DefaultsPresent\(defaults\) && \(/);
  });

  it("closes the relay confirms when a refresh drops their subject", () => {
    for (const file of ["service/dhcp-relay/DHCPRelayContent.tsx", "service/dhcpv6-relay/DHCPv6RelayContent.tsx"]) {
      const src = read(`src/components/${file}`);
      assert.match(src, /configured && \(confirmKind === "delete" \|\| \(confirmKind === "enable"\) === config\.disabled\);/, file);
      assert.match(src, /if \(confirmOpen && !confirmSubjectPresent\) setConfirmOpen\(false\);/, file);
    }
    const broadcast = read("src/components/service/broadcast-relay/BroadcastRelayContent.tsx");
    assert.match(broadcast, /case "deleteInstance": return config\.instances\.some\(\(inst\) => inst\.id === action\.id\);/);
    assert.match(broadcast, /if \(confirmOpen && confirmSubject && !subjectPresent\(confirmSubject\)\) setConfirmOpen\(false\);/);
    // The instance delete reads the config on screen, so the action is built each render.
    assert.match(broadcast, /action=\{confirmSubject && pageConfirm\(confirmSubject\)\}/);
    assert.match(broadcast, /run: \(\) => broadcastRelayService\.deleteInstance\(config, action\.id\),/);
  });

  it("closes the console server, event handler, NDP proxy, SLA and TFTP server confirms when a refresh drops their subject", () => {
    for (const file of [
      "service/console-server/ConsoleServerContent.tsx",
      "service/event-handler/EventHandlerContent.tsx",
      "service/ndp-proxy/NdpProxyContent.tsx",
      "service/sla/SLAContent.tsx",
      "service/tftp-server/TFTPServerContent.tsx",
    ]) {
      assert.match(read(`src/components/${file}`), /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
    }
    assert.match(
      read("src/components/service/console-server/ConsoleServerContent.tsx"),
      /\? config\.devices\.some\(\(device\) => device\.name === confirmSubject\.name\)\n\s*: config\.configured;/,
    );
    assert.match(read("src/components/service/event-handler/EventHandlerContent.tsx"), /\? events\.some\(\(ev\) => ev\.name === confirmSubject\.name\)\n\s*: config\.configured;/);
    assert.match(read("src/components/service/ndp-proxy/NdpProxyContent.tsx"), /\? existingNames\.includes\(confirmSubject\.name\)\n\s*: config\.configured;/);
    assert.match(read("src/components/service/sla/SLAContent.tsx"), /const subjectPresent = config\.configured;/);
    const tftp = read("src/components/service/tftp-server/TFTPServerContent.tsx");
    assert.match(tftp, /\? config\.listen_addresses\.some\(\(a\) => a\.address === confirmSubject\.address\)\n\s*: config\.configured;/);
    // Verify keeps the last listen address, so its Delete stays off; the service removal takes it.
    assert.match(tftp, /const canDeleteListen = tftpCanDeleteListen\(config\);/);
    assert.match(
      tftp,
      /onClick=\{\(\) => openConfirm\(\{ kind: "deleteListen", address: a\.address \}\)\}\n\s*disabled=\{writeBusy \|\| !canDeleteListen\}/,
    );
    // Conntrack sync swaps to the spinner on every reload, so its confirm never outlives the subject.
    assert.match(
      read("src/components/service/conntrack-sync/ConntrackSyncContent.tsx"),
      /const loadData = useCallback\(async \(refresh = false\) => \{\n\s*const overtaken = loads\.begin\(\);\n\s*try \{\n\s*setLoading\(true\);/,
    );
  });

  it("closes the LLDP and SSH confirms when a refresh drops their subject", () => {
    const lldp = read("src/components/service/lldp/LLDPContent.tsx");
    assert.match(lldp, /\? existingNames\.includes\(confirmSubject\.name\)\n\s*: \(confirmSubject\?\.kind === "remove"\) === config\.configured;/);
    assert.match(lldp, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    const ssh = read("src/components/service/ssh/SSHContent.tsx");
    assert.match(ssh, /const subjectPresent = \(confirmAction === "enable"\) !== config\.configured;/);
    assert.match(ssh, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
  });

  it("closes the dynamic DNS, mDNS, Salt minion and SNMP confirms when a refresh drops their subject", () => {
    const dns = read("src/components/service/dns-dynamic/DNSDynamicContent.tsx");
    assert.match(dns, /\? entries\.some\(\(entry\) => entry\.name === confirmSubject\.name\)\n\s*: configured;/);
    assert.match(dns, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(dns, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWritePermission\) return;/);
    const salt = read("src/components/service/salt-minion/SaltMinionContent.tsx");
    assert.match(salt, /const subjectPresent = config\.configured;\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(salt, /const openConfirm = \(\) => \{\n\s*if \(!hasWrite\) return;/);
    // A bare `service mdns` still exists, so its Remove and confirm follow `configured`, not the repeater.
    const mdns = read("src/components/service/mdns/MdnsContent.tsx");
    assert.match(mdns, /const subjectPresent = config\.configured;\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(mdns, /const openConfirm = \(\) => \{\n\s*if \(!hasWrite\) return;/);
    assert.match(mdns, /\{hasWrite && config\.configured && \(/);
    assert.match(mdns, /run: \(\) => mdnsService\.deleteService\(\),/);
    // The SNMP extension delete reads the extensions on screen, so the action is built each render.
    const snmp = read("src/components/service/snmp/SNMPContent.tsx");
    assert.match(snmp, /<PageConfirmDialog open=\{confirmOpen\} onOpenChange=\{setConfirmOpen\} action=\{confirm\} \/>/);
    assert.match(snmp, /const confirm = confirmSubject && pageConfirm\(confirmSubject\);/);
    assert.match(snmp, /run: \(\) => runDelete\(subject, config\),/);
    assert.equal(snmp.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(snmp, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;/);
    assert.match(snmp, /const subjectPresent = confirmSubject !== null && snmpSubjectPresent\(config, confirmSubject\);/);
    assert.match(snmp, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(snmp, /case "extension":\n\s*return config\.script_extensions\.some\(\(e\) => e\.name === subject\.name\);/);
  });

  it("confirms every web proxy delete, clear and URL filtering switch on the page", () => {
    const page = read("src/components/service/webproxy/WebProxyContent.tsx");
    assert.doesNotMatch(page, /function DeleteDialog\b|withAction|setClearing|setDeleting/);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWritePermission\) return;/);
    assert.equal(page.match(/openConfirm\(\{ kind:/g)?.length, 10);
    assert.match(page, /run: \(\) => webProxyService\.setUrlFilteringDisabled\(subject\.disable\),/);
    // A reload keeps the page mounted behind a refreshing flag, so a refresh that drops the subject closes the confirm.
    assert.match(page, /const reload = \(\) => \{\n\s*setRefreshing\(true\);\n\s*return loadData\(true\);/);
    assert.doesNotMatch(page.slice(page.indexOf("const loadData")), /^\s*setLoading\(true\);\n\s*(setError|const \[configData)/m);
    assert.match(page, /const writeBusy = refreshing;/);
    assert.match(page, /onClick=\{\(\) => openConfirm\(\{ kind: "deletePeer", name: p\.name \}\)\} disabled=\{writeBusy\}>/);
    assert.match(page, /setConfirmSubject\(subject\);\n\s*setConfirm\(pageConfirm\(subject\)\);/);
    assert.match(page, /if \(confirmOpen && \(confirmSubject === null \|\| !subjectPresent\(confirmSubject\)\)\) setConfirmOpen\(false\);/);
    assert.match(page, /case "deletePeer":\n\s*return config\.cache_peers\.some\(\(p\) => p\.name === subject\.name\);/);
    assert.match(page, /case "urlFiltering":\n\s*return config\.url_filtering\.disable !== subject\.disable;/);
    // Clearing a section is labelled Clear; only deleting the service is Delete.
    assert.match(page, /const label = subject\.target === "webproxy" \? tc\("delete"\) : tc\("clear"\);/);
  });

  it("builds the IPoE server deletes each render and closes the confirm when a reload drops its subject", () => {
    const page = read("src/app/service/ipoe-server/page.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    // The last MAC deletes its auth interface; the count comes from the config on screen.
    assert.match(page, /run: checkedDelete\(config, subject, \(\) => ipoeServerService\.deleteAuthMac\(subject\.iface, subject\.mac, macs\.length <= 1\)\),/);
    assert.match(page, /\} from "@\/components\/service\/ipoe-server";/);
    // Every delete goes through the confirm: seven delete calls, seven confirm openers.
    assert.equal(page.match(/ipoeServerService\.delete/g)?.length, 7);
    assert.equal(page.match(/openConfirm\(\{ kind:/g)?.length, 7);
    assert.doesNotMatch(read("src/components/service/ipoe-server/index.ts"), /DeleteConfirmModal/);
  });

  it("builds the PPPoE server deletes and session reset each render and closes the confirm when its subject goes", () => {
    const page = sourceCode("app/service/pppoe-server/page.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    // A reset reloads the sessions it changed. A stream update that drops the session does not close
    // the confirm, so a failed reset's error stays; the config subjects still close when they go.
    assert.match(page, /case "sessionReset": return true;/);
    assert.match(page, /case "interface": return config\.interfaces\.some\(/);
    assert.match(page, /run: \(\) => pppoeServerService\.resetSession\(subject\.username\),\s*onSuccess: \(\) => void fetchSessions\(\),/);
    assert.match(page, /\} from "@\/components\/service\/pppoe-server";/);
    // Every delete and the session reset go through the confirm: seven calls, seven confirm openers.
    assert.equal(page.match(/pppoeServerService\.(delete\w*|resetSession)\(/g)?.length, 7);
    assert.equal(page.match(/openConfirm\(\{ kind:/g)?.length, 7);
    assert.doesNotMatch(page, /setDeleteTarget|deleteTarget/);
    assert.doesNotMatch(read("src/components/service/pppoe-server/index.ts"), /DeleteConfirmModal/);
  });

  it("builds the L2TP deletes each render and closes the confirm when a reload drops its subject", () => {
    const page = read("src/app/vpn/l2tp/page.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(page, /case "ipsec": return config\.ipsec_settings\.configured;/);
    assert.match(page, /onSuccess: \(\) => void reload\(\)/);
    assert.match(page, /\} from "@\/components\/vpn\/l2tp";/);
    // Every delete (the whole service, IPsec settings, users, servers, pools) goes through the confirm.
    assert.equal(page.match(/l2tpService\.delete\w*\(/g)?.length, 6);
    assert.equal(page.match(/openConfirm\(\{ kind:/g)?.length, 6);
    assert.doesNotMatch(page, /setDeleteTarget|deleteTarget/);
    assert.doesNotMatch(read("src/components/vpn/l2tp/index.ts"), /DeleteConfirmModal/);
  });

  it("builds the IPsec deletes and resets each render and closes the confirm when a reload drops its subject", () => {
    const page = read("src/app/vpn/ipsec/page.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(page, /onSuccess: \(\) => void reload\(\)/);
    // A reset changes the live tunnels, not the config: its confirm goes with the last peer or connection.
    assert.match(page, /case "peerReset": return config\.site_to_site_peers\.some\(/);
    assert.match(page, /case "allPeersReset": return config\.site_to_site_peers\.length > 0;/);
    assert.match(page, /case "raReset": return config\.remote_access\.connections\.length > 0;/);
    assert.match(page, /\} from "@\/components\/vpn\/ipsec";/);
    // Every delete (peers, connections, groups, keys, pools, servers, profiles) and the three resets go through the confirm.
    assert.equal(page.match(/ipsecService\.(delete\w*|reset\w*)\(/g)?.length, 12);
    assert.equal(page.match(/openConfirm\(\{ kind:/g)?.length, 12);
    assert.doesNotMatch(page, /setDeleteTarget|deleteTarget|bouncing/);
    assert.doesNotMatch(read("src/components/vpn/ipsec/index.ts"), /DeleteConfirmModal/);
  });

  it("builds the OpenVPN and WireGuard deletes each render and closes the confirm when a reload drops its subject", () => {
    for (const file of ["src/app/vpn/openvpn/page.tsx", "src/app/vpn/wireguard/page.tsx"]) {
      const page = read(file);
      assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/, file);
      assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1, file);
      assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);/, file);
      // The page stays mounted across a reload, so a refresh that drops the subject closes the confirm.
      assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
      assert.doesNotMatch(page, /deletingInterface|deletingPeer|deleteKey/, file);
    }
    const openvpn = read("src/app/vpn/openvpn/page.tsx");
    assert.match(openvpn, /const subjectPresent = confirmSubject !== null && existingNames\.includes\(confirmSubject\.name\);/);
    assert.match(openvpn, /run: \(\) => openvpnService\.deleteInterface\(subject\.name\),\n\s*onSuccess: reload,/);
    assert.equal(openvpn.match(/openConfirm\(\{ kind:/g)?.length, 1);
    const wireguard = sourceCode("app/vpn/wireguard/page.tsx");
    assert.match(
      wireguard,
      /\(confirmSubject\?\.kind !== "peer" \|\| confirmIface\.peers\.some\(\(p\) => p\.name === confirmSubject\.name\)\);/,
    );
    // 1.4 keeps the last peer: Apply shows why in the error line and does not post (as IPsec's checkedDelete).
    assert.match(wireguard, /if \(blocked\) throw new Error\(problemText\(blocked\)\);\n\s*return wireguardService\.deletePeer\(subject\.interface, subject\.name\);/);
    assert.equal(wireguard.match(/problemText\(blocked\)/g)?.length, 1);
    // Deleting the selected interface clears the selection after the dialog closed.
    assert.match(wireguard, /onSuccess: \(\) => \{\s*setSelectedInterface\(\(selected\) => \(selected === subject\.name \? null : selected\)\);/);
    assert.equal(wireguard.match(/wireguardService\.delete\w*\(/g)?.length, 2);
    assert.equal(wireguard.match(/openConfirm\(\{ kind:/g)?.length, 2);
  });

  it("closes the NHRP and OpenFabric confirm when a refresh drops its subject", () => {
    for (const file of ["nhrp/NhrpContent.tsx", "openfabric/OpenfabricContent.tsx"]) {
      assert.match(read(`src/components/${file}`), /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
    }
  });

  it("closes the container and high availability confirms when a refresh drops their subject", () => {
    assert.match(read("src/components/container/ContainerContent.tsx"), /if \(confirmOpen && !config\.configured\) setConfirmOpen\(false\);/);
    const containersTab = read("src/components/container/ContainersTab.tsx");
    assert.match(
      containersTab,
      /\(c\) => c\.name === confirmSubject\.name && \(confirmSubject\.image === undefined \|\| \(c\.image \?\? ""\) === confirmSubject\.image\),/,
    );
    assert.match(containersTab, /setConfirmSubject\(\{ name, image: image \?\? "" \}\);/);
    assert.match(containersTab, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(
      read("src/components/container/ImagesTab.tsx"),
      /if \(confirmOpen && confirmImage !== null && \(!pulledImages\.includes\(confirmImage\) \|\| deleteRefusal\(confirmImage\)\)\) \{\n\s*setConfirmOpen\(false\);/,
    );
    assert.match(
      read("src/components/container/NetworksTab.tsx"),
      /if \(confirmOpen && !networks\.some\(\(network\) => network\.name === confirmName\)\) setConfirmOpen\(false\);/,
    );
    assert.match(
      read("src/components/container/RegistriesTab.tsx"),
      /if \(confirmOpen && !registries\.some\(\(registry\) => registry\.name === confirmName\)\) setConfirmOpen\(false\);/,
    );
    const ha = read("src/components/high-availability/HighAvailabilityContent.tsx");
    assert.match(ha, /if \(confirmOpen && !confirmSubjectPresent\(config, confirmSubject\)\) setConfirmOpen\(false\);/);
    assert.match(ha, /if \(subject\.kind === "ha"\) return config\.disabled === subject\.disabled;/);
  });

  it("refuses a protected container, network, image or container tree in the confirm", () => {
    assert.match(
      read("src/components/container/ContainerContent.tsx"),
      /if \(appliance\) throw new Error\(t\("tab\.stackProtected"\)\);\n\s*await containerService\.deleteContainerRoot\(\);/,
    );
    assert.match(
      read("src/components/container/ContainersTab.tsx"),
      /if \(isProtectedStackContainer\(appliance, action\.name\)\) throw new Error\(t\("tab\.stackProtected"\)\);\n\s*void runSsh\(/,
    );
    assert.match(
      read("src/components/container/ImagesTab.tsx"),
      /const refusal = deleteRefusal\(img\);\n\s*if \(refusal\) throw new Error\(refusal\);\n\s*void runSsh\(/,
    );
    assert.match(
      read("src/components/container/ContainersTab.tsx"),
      /if \(isProtectedStackContainer\(appliance, name\)\) throw new Error\(t\("tab\.stackProtected"\)\);\n\s*await containerService\.deleteContainer\(name\);/,
    );
    assert.match(
      read("src/components/container/NetworksTab.tsx"),
      /if \(isProtectedStackNetwork\(appliance, name\)\) throw new Error\(tm\("tab\.stackProtected"\)\);\n\s*await containerService\.deleteNetwork\(name\);/,
    );
  });

  it("refuses the last OpenFabric domain or interface in the confirm", () => {
    const page = read("src/components/openfabric/OpenfabricContent.tsx");
    assert.match(page, /if \(openfabricDeleteDomainProblem\(config\)\) throw new Error\(t\("deleteDialog\.lastDomain", \{ name \}\)\);\n\s*await openfabricService\.deleteDomain\(name\);/);
    assert.match(page, /if \(openfabricDeleteInterfaceProblem\(domain\)\) \{\n\s*throw new Error\(t\("deleteDialog\.lastInterface", \{ name: iface, domain: domain\.name \}\)\);\n\s*\}\n\s*await openfabricService\.deleteInterface\(domain\.name, iface\);/);
  });

  it("keeps the BGP page confirm open on a refused commit", () => {
    const page = read("src/components/bgp/BgpContent.tsx");
    const helper = page.slice(page.indexOf("const confirmChange = "), page.indexOf("setPageConfirmOpen(true);", page.indexOf("const confirmChange = ")));
    // The service throws on a refused commit; the dialog shows the device's text and stays open.
    assert.match(helper, /try \{\n\s*await commit\(\);\n\s*\} catch \(err\) \{\n\s*throw new Error\(caughtMessage\(err, action\.failedMessage\)\);\n\s*\}\n\s*await reload\(\);/);
    assert.doesNotMatch(page, /throwIfFailed/);
    assert.match(page, /<PageConfirmDialog open=\{pageConfirmOpen\} onOpenChange=\{setPageConfirmOpen\} action=\{pageConfirm\} \/>/);
    assert.equal(page.match(/setPageConfirm\(/g)?.length, 1);
  });

  it("builds the RIP, RIPng and Babel deletes each render and closes the confirm when a refresh drops its subject", () => {
    for (const [file, present] of [
      ["rip/RipContent.tsx", "ripDeleteSubjectPresent"],
      ["ripng/RipngContent.tsx", "ripngDeleteSubjectPresent"],
      ["babel/BabelContent.tsx", "babelDeleteSubjectPresent"],
    ]) {
      const page = read(`src/components/${file}`);
      assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/, file);
      assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1, file);
      assert.match(page, /const openDelete = \(kind: \w+, name: string\) => \{\n\s*if \(!hasWritePermission\) return;/, file);
      assert.match(page, new RegExp(`const subjectPresent = !!config && !!confirmSubject && ${present}\\(config, confirmSubject\\);`), file);
      assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
      assert.match(page, /failedMessage: tc\("deleteFailed"\),\n\s*destructive: true,/, file);
      // The commit runs inside the confirm, so a refused commit keeps it open; the reload follows the close.
      assert.match(page, /run: async \(\) => \{\n\s*await DELETE_ACTIONS\[subject\.kind\]\(subject\.name\);/, file);
      assert.match(page, /onSuccess: \(\) => void reload\(\),/, file);
    }
  });

  it("builds the BFD, RPKI and Traffic Engineering deletes each render and closes the confirm when a refresh drops its subject", () => {
    for (const [file, present] of [
      ["bfd/BfdContent.tsx", "bfdDeleteSubjectPresent"],
      ["rpki/RpkiContent.tsx", "rpkiDeleteSubjectPresent"],
      ["traffic-engineering/TrafficEngineeringContent.tsx", "teDeleteSubjectPresent"],
    ]) {
      const page = read(`src/components/${file}`);
      assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/, file);
      assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1, file);
      assert.match(page, /const openDelete = \(kind: \w+, name: string\) => \{\n\s*if \(!hasWritePermission\) return;/, file);
      assert.match(page, new RegExp(`const subjectPresent = !!config && !!confirmSubject && ${present}\\(config, confirmSubject\\);`), file);
      assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
      assert.match(page, /onSuccess: \(\) => void reload\(\)/, file);
    }
  });

  it("refuses a BFD profile a peer still names in the confirm", () => {
    const page = read("src/components/bfd/BfdContent.tsx");
    assert.match(page, /const users = bfdProfileUsers\(subject\.name, config\?\.peers \?\? \[\]\);\n\s*if \(users\.length > 0\) \{\n\s*const peers = new Intl\.ListFormat\(locale, \{ type: "conjunction" \}\)\.format\(users\);\n\s*throw new Error\(t\("deleteProfile\.inUse", \{ name: subject\.name, peers \}\)\);\n\s*\}\n\s*await bfdService\.deleteProfile\(subject\.name\);/);
  });

  it("builds the OSPF and OSPFv3 deletes each render and closes the confirm when a refresh drops its subject", () => {
    for (const [file, present, subject, whole] of [
      ["ospf/OspfContent.tsx", "ospfDeleteSubjectPresent", "OspfDeleteSubject", "deleteOspf"],
      ["ospfv3/Ospfv3Content.tsx", "ospfv3DeleteSubjectPresent", "Ospfv3DeleteSubject", "deleteOspfv3"],
    ]) {
      const page = read(`src/components/${file}`);
      assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/, file);
      assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1, file);
      assert.match(page, new RegExp(`const openDelete = \\(subject: ${subject}\\) => \\{\\n\\s*if \\(!hasWritePermission\\) return;`), file);
      assert.match(page, new RegExp(`const subjectPresent = !!config && !!confirmSubject && ${present}\\(config, confirmSubject\\);`), file);
      assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, file);
      assert.match(page, /const shared = \{ failedMessage: tc\("deleteFailed"\), destructive: true, onSuccess: \(\) => void reload\(\) \};/, file);
      // A VRF host names itself in the whole-protocol delete.
      assert.match(page, /description: scope \? scope\.text\.deleteDescription : t\("delete\.allDescription"\),/, file);
      assert.match(page, new RegExp(`run: \\(\\) => service\\.${whole}\\(\\),`), file);
      assert.doesNotMatch(page, /setDeleting|handleDelete/, file);
    }
  });

  it("builds the static route, failover and VRF static route deletes each render and keeps one confirm per host", () => {
    const multiline =
      /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/;
    const page = read("src/app/routing/static-failover/static-routes/page.tsx");
    const failover = read("src/components/failover/FailoverContent.tsx");
    const vrfTab = read("src/components/vrf/VrfStaticRoutesTab.tsx");
    for (const [file, src] of [["page", page], ["failover", failover], ["vrfTab", vrfTab]] as const) {
      assert.match(src, multiline, file);
      assert.equal(src.match(/<PageConfirmDialog\b/g)?.length, 1, file);
      assert.equal(src.match(/setConfirmSubject\(/g)?.length, 1, file);
    }
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;/);
    assert.match(failover, /const openDelete = \(destination: string\) => \{\n\s*if \(!canEdit\) return;/);
    assert.match(vrfTab, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!canWrite\) return;/);
    // The static routes page swaps to the spinner on every reload, so its confirm never outlives the subject.
    assert.match(page, /const reload = \(\) => \{\n\s*setLoading\(true\);\n\s*setError\(null\);\n\s*void fetchConfig\(true\);/);
    assert.match(page, /const onSuccess = reload;/);
    // Failover and the VRF page stay mounted across a reload: a dropped subject closes the confirm.
    for (const src of [failover, vrfTab]) assert.match(src, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    // The ARP delete reads the entry count on screen, so the action is built each render.
    assert.match(page, /staticRoutesService\.deleteArpEntry\(subject\.interface, subject\.address, entriesOnArpInterface\(subject\.interface\)\)/);
    // The routing table deletes are handed up from the accordion to the page's one confirm.
    const accordion = read("src/components/routing/RoutingTablesAccordion.tsx");
    assert.doesNotMatch(accordion, /PageConfirmDialog|AlertDialog|Delete\w*Modal|setRouteDelete|setTableDelete/);
    assert.equal(accordion.match(/onConfirm\(\{ kind: "table", table \}\)/g)?.length, 1);
    assert.equal(accordion.match(/onConfirm\(\{ kind: "tableRoute"/g)?.length, 1);
    assert.match(page, /onConfirm=\{openConfirm\}/);
    // One shared helper builds the static route delete for the page, the routing tables and the VRF tab.
    assert.equal(page.match(/staticRouteDeleteAction\(/g)?.length, 2);
    assert.equal(vrfTab.match(/staticRouteDeleteAction\(/g)?.length, 1);
    for (const src of [page, vrfTab, accordion]) assert.doesNotMatch(src, /\.deleteRoute\(|deleteStaticRoute\(/);
    assert.match(vrfTab, /run: answeredRun\(\(\) => vrfService\.deleteStatic\(subject\.vrf\), t\("staticRoutes\.clearFailed"\)\),/);
    assert.match(failover, /run: answeredRun\(\(\) => service\.deleteRoute\(destination\), t\("deleteModal\.failed"\)\),/);
  });

  it("builds the QoS deletes each render and closes the confirm when a refresh drops its subject", () => {
    const page = read("src/components/qos/QoSContent.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openDelete = \(subject: QoSDeleteSubject\) => \{\n\s*if \(!hasWrite\) return;/);
    assert.match(page, /const subjectPresent = !!confirmSubject && qosDeleteSubjectPresent\(config, confirmSubject\);\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(page, /const shared = \{ destructive: true, onSuccess: \(\) => void reload\(\) \};/);
    // The policy delete reads the bindings on screen, and each kind keeps its own failure text.
    assert.match(page, /run: \(\) => qosService\.deletePolicy\(subject, config\.interfaces\),/);
    for (const key of ["deletePolicy", "deleteBinding", "deleteGroup", "deleteQos"]) {
      assert.equal(page.split(`failedMessage: t("errors.${key}"),`).length, 2, key);
    }
    // A bound policy is one question naming its interfaces, taken when the confirm opens so the reload does not reword it.
    assert.match(page, /setConfirmBound\(\n\s*subject\.kind === "policy" \? qosPolicyBindings\(subject\.name, config\.interfaces\)\.map\(\(i\) => i\.name\) : \[\],\n\s*\);/);
    assert.equal(page.match(/setConfirmBound\(/g)?.length, 1);
    assert.match(page, /confirmBound\.length > 0\n\s*\? t\.rich\("delete\.policyBoundConfirm", \{\n\s*name: subject\.name,\n\s*interfaces: new Intl\.ListFormat\(locale, \{ type: "conjunction" \}\)\.format\(confirmBound\),\n\s*item,\n\s*\}\)\n\s*: t\.rich\("delete\.policyConfirm", \{ name: subject\.name, item \}\),/);
    for (const locale of ["en", "zh-CN"]) {
      const messages = messageCatalog(locale, "qos").delete;
      assert.deepEqual(Object.keys(messages), [
        "policyTitle",
        "bindingTitle",
        "groupTitle",
        "policyConfirm",
        "policyBoundConfirm",
        "bindingConfirm",
        "groupConfirm",
        "qosConfirm",
      ], locale);
      for (const key of ["policyConfirm", "policyBoundConfirm", "bindingConfirm", "groupConfirm", "qosConfirm"]) {
        assert.match(messages[key], /[?？]$/, `${locale} ${key}`);
      }
      assert.match(messages.policyBoundConfirm, /\{interfaces\}/, locale);
    }
    assert.doesNotMatch(page, /setDeleteSaving|setDeleteError|handleDelete|deleteTarget/);
  });

  it("confirms a policy list or rule delete in one dialog and closes it when a refresh drops the subject", () => {
    const page = read("src/components/policies/PolicyListContent.tsx");
    // Only the subject is state; the action is built from it each render and stays while the dialog closes.
    assert.match(page, /\{hasWrite && \(\n\s*<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>\n\s*\)\}/);
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.doesNotMatch(page, /useState<PageConfirmAction|setConfirm\(/);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);\n\s*setConfirmOpen\(true\);\n\s*\};/);
    assert.match(page, /const pageConfirm = \(\{ list, rule \}: ConfirmSubject\): PageConfirmAction =>\n\s*rule === null/);
    assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.equal(page.match(/openConfirm\(\{ list: /g)?.length, 2);
    // A refused commit throws from the client, so the dialog stays open with the device text.
    assert.match(page, /run: answeredRun\(\(\) => service\.deleteList\(list\), t\(`kinds\.\$\{family\}\.deleteListFailed`\)\),/);
    assert.match(page, /run: answeredRun\(\(\) => service\.deleteRule\(list, rule\), t\("deleteRuleFailed"\)\),/);
    assert.equal(page.match(/destructive: true,/g)?.length, 2);
    assert.equal(page.match(/confirmLabel: tc\("delete"\),/g)?.length, 2);
    // A deleted list drops the selection; both deletes re-read without the spinner.
    assert.match(page, /setSelectedListName\(\(selected\) => \(selected === list \? null : selected\)\);\n\s*void reload\(\);/);
    assert.match(page, /onSuccess: \(\) => void reload\(\),/);
    for (const locale of ["en", "zh-CN"]) {
      const messages = messageCatalog(locale, "policyList");
      assert.deepEqual(Object.keys(messages.kinds), ["asPath", "community", "extcommunity", "largeCommunity"], locale);
      for (const kind of Object.keys(messages.kinds)) {
        assert.match(messages.kinds[kind].deleteListConfirm, /\{name\}.*[?？]$/, `${locale} ${kind}`);
      }
      assert.match(messages.deleteRuleConfirm, /[?？]$/, locale);
      for (const value of ["{number}", "{name}"]) assert.ok(messages.deleteRuleConfirm.includes(value), `${locale} ${value}`);
    }
  });

  it("confirms a prefix-list, access-list, route-map or policy route delete, and a rule delete, in one dialog per page", () => {
    const HOSTS = [
      { file: "prefix-list", catalog: "prefixList", service: "prefixListService", deleteList: "deletePrefixList", args: "type, list", list: "deleteList" },
      { file: "access-list", catalog: "accessList", service: "accessListService", deleteList: "deleteAccessList", args: "type, list", list: "deleteList" },
      { file: "route-map", catalog: "routeMap", service: "routeMapService", deleteList: "deleteRouteMap", args: "routeMap", list: "deleteMap" },
      { file: "route", catalog: "routePolicy", service: "routeService", deleteList: "deletePolicy", args: "type, list", list: "deleteList" },
    ];
    for (const host of HOSTS) {
      const page = read(`src/app/policies/${host.file}/page.tsx`);
      // Only the subject is state; the action is built from it each render and stays while the dialog closes.
      assert.match(page, /\{hasWrite && \(\n\s*<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>\n\s*\)\}/, host.file);
      assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1, host.file);
      assert.doesNotMatch(page, /useState<PageConfirmAction|setConfirm\(/, host.file);
      assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1, host.file);
      assert.match(page, /const openConfirm = \(subject: ConfirmSubject\) => \{\n\s*if \(!hasWrite\) return;\n\s*setConfirmSubject\(subject\);\n\s*setConfirmOpen\(true\);\n\s*\};/, host.file);
      assert.match(page, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, host.file);
      assert.equal(page.match(/openConfirm\(\{/g)?.length, 2, host.file);
      // A refused commit throws from the client, so the dialog stays open with the device text.
      assert.ok(page.includes(`run: answeredRun(() => ${host.service}.${host.deleteList}(${host.args}), t("confirm.${host.list}Failed")),`), host.file);
      assert.ok(page.includes(`run: answeredRun(() => ${host.service}.deleteRule(${host.args}, rule), t("confirm.deleteRuleFailed")),`), host.file);
      assert.equal(page.match(/destructive: true,/g)?.length, 2, host.file);
      assert.equal(page.match(/confirmLabel: tc\("delete"\),/g)?.length, 2, host.file);
      // A deleted list drops the selection; both deletes re-read without the spinner.
      assert.match(page, /onSuccess: \(\) => \{\n\s*setSelected\w*\(\(\w+\) => \(.* \? null : \w+\)\);\n\s*void reload\(\);/, host.file);
      assert.match(page, /onSuccess: \(\) => void reload\(\),/, host.file);
      const client = read(`src/lib/api/${host.file}.ts`);
      assert.match(client, /return throwIfFailed\(await apiClient\.post<VyOSResponse>\("\/vyos\/[a-z-]+\/batch", request\)\);/, host.file);
      for (const locale of ["en", "zh-CN"]) {
        const { confirm } = messageCatalog(locale, host.catalog);
        assert.deepEqual(
          Object.keys(confirm),
          [`${host.list}Title`, host.list, `${host.list}Failed`, "deleteRuleTitle", "deleteRule", "deleteRuleFailed"],
          `${locale} ${host.catalog}`,
        );
        // The question only, naming its subject.
        assert.match(confirm[host.list], /\{name\}.*[?？]$/, `${locale} ${host.catalog}`);
        assert.match(confirm.deleteRule, /[?？]$/, `${locale} ${host.catalog}`);
        for (const value of ["{number}", "{name}"]) assert.ok(confirm.deleteRule.includes(value), `${locale} ${host.catalog} ${value}`);
      }
    }
  });

  it("names the VRF the confirm was opened for and closes it when another VRF is shown", () => {
    const page = read("src/components/vrf/VrfContent.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmName === null \? null : deleteConfirm\(confirmName\)\}\n\s*\/>/);
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.match(page, /const openDelete = \(\) => \{\n\s*if \(!canWrite\) return;\n\s*setConfirmName\(vrf\.name\);/);
    assert.equal(page.match(/setConfirmName\(/g)?.length, 1);
    assert.match(page, /if \(confirmOpen && confirmName !== vrf\.name\) setConfirmOpen\(false\);/);
    assert.match(page, /run: answeredRun\(\(\) => vrfService\.deleteVrf\(name\), t\("delete\.deleteFailed"\)\),/);
    assert.match(page, /onSuccess: onVrfDeleted,/);
    for (const locale of ["en", "zh-CN"]) {
      const keys = Object.keys(messageCatalog(locale, "vrf").delete);
      assert.deepEqual(keys, ["deleteFailed", "description"], locale);
    }
  });

  it("asks the sites page's deletes and disconnect in one confirm, with the texts taken when it opens", () => {
    const page = read("src/app/sites/page.tsx");
    assert.match(page, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{confirmSubject && pageConfirm\(confirmSubject\)\}\n\s*\/>/);
    assert.equal(page.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.equal(page.match(/setConfirmSubject\(/g)?.length, 1);
    // Each opener keeps the gate its control is shown under.
    assert.match(page, /const openDeleteSite = async \(site: Site\) => \{\n\s*if \(!canManage \|\| busy\) return;/);
    assert.match(page, /const openDeleteInstance = \(instance: Instance\) => \{\n\s*if \(!canManage\) return;/);
    assert.match(page, /const openDisconnect = \(instance: Instance\) => \{\n\s*if \(activeSession\?\.instance_id !== instance\.id\) return;/);
    // The subject holds the row id and the name and count it was opened with, so a reload cannot reword it.
    assert.match(page, /openConfirm\(\n\s*\{\n\s*kind: "site",\n\s*id: site\.id,\n\s*name: site\.name,\n\s*instanceCount: listed\?\.length \?\? null,\n\s*keyRemovals: siteKeyRemovals\(listed \?\? \[\]\),\n\s*\},\n\s*keyRemovalTicked\(listed \?\? \[\]\),\n\s*\);/);
    assert.match(page, /openConfirm\(\n\s*\{\n\s*kind: "instance",\n\s*id: instance\.id,\n\s*name: instance\.name,\n\s*keyRemovalOffered: keyRemovalOffered\(instance\),\n\s*\},\n\s*keyRemovalTicked\(\[instance\]\),\n\s*\);/);
    assert.match(page, /openConfirm\(\{ kind: "disconnect", id: instance\.id, name: instance\.name \}\);/);
    // The page stays mounted across its reloads: a subject they dropped closes the confirm.
    assert.match(page, /sitesConfirmSubjectPresent\(confirmSubject, \{\n\s*siteIds: sites\.map\(\(site\) => site\.id\),\n\s*instanceIds: instances\.map\(\(instance\) => instance\.id\),\n\s*activeInstanceId: activeSession\?\.instance_id \?\? null,\n\s*\}\);\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    // Both deletes can take keys off their routers first: their steps and texts are in router-access.ts.
    assert.match(page, /const stop = await deleteSite\(subject\.id, removeKey \? subject\.keyRemovals : \[\], saveFor\);\n\s*if \(!stop\) return;/);
    assert.match(page, /deleteFailed: t\("confirm\.deleteSiteFailed"\),\n[^\n]*\n\s*\}\),\n\s*\);\n\s*\},\n\s*onSuccess: reloadSites,/);
    assert.doesNotMatch(page, /sessionService\.deleteSite\(/);
    assert.match(page, /const stop = await deleteInstance\(subject\.id, subject\.keyRemovalOffered && removeKey, saveFor\);\n\s*if \(!stop\) return;/);
    assert.match(page, /deleteFailed: t\("confirm\.deleteInstanceFailed"\),\n[^\n]*\n\s*\}\),\n\s*\);\n\s*\},\n\s*onSuccess: handleInstanceSuccess,/);
    assert.doesNotMatch(page, /sessionService\.deleteInstance\(/);
    assert.match(page, /run: answeredRun\(disconnectFromInstance, t\("confirm\.disconnectFailed"\)\),/);
    assert.equal(page.match(/destructive: true,/g)?.length, 2);
    // The card and the table only ask the page; nothing in the directory ends the session itself.
    assert.equal(page.match(/onDisconnect=\{openDisconnect\}/g)?.length, 2);
    for (const file of ["InstanceCard.tsx", "InstanceTableView.tsx"]) {
      const src = read(`src/components/sites/${file}`);
      assert.match(src, /onClick=\{\(\) => onDisconnect\(instance\)\}/, file);
      assert.doesNotMatch(src, /disconnectFromInstance|sessionService/, file);
    }
    for (const locale of ["en", "zh-CN"]) {
      const messages = messageCatalog(locale, "sites");
      assert.deepEqual(Object.keys(messages.confirm), [
        "deleteInstanceFailed",
        "deleteSiteFailed",
        "deleteSiteWithInstances",
        "disconnect",
        "disconnectFailed",
      ], locale);
      for (const text of [messages.deleteConfirm, messages.confirm.deleteSiteWithInstances, messages.confirm.disconnect]) {
        assert.match(text, /^[^.。]*<strong>\{name\}<\/strong>[^.。]*[?？]$/, `${locale} ${text}`);
      }
      assert.match(messages.confirm.deleteSiteWithInstances, /\{count, plural, /, locale);
      for (const gone of ["cannotBeUndone", "deleteSiteModal", "deleteInstanceModal", "disconnecting"]) {
        assert.equal(gone in messages, false, `${locale} ${gone}`);
      }
    }
  });

  it("asks before the sidebar ends the router session, with the sites page's question", () => {
    const sidebar = read("src/components/layout/Sidebar.tsx");
    assert.match(sidebar, /<PageConfirmDialog\n\s*open=\{disconnectOpen\}\n\s*onOpenChange=\{setDisconnectOpen\}\n\s*action=\{disconnectSubject && disconnectConfirm\(disconnectSubject\)\}\n\s*\/>/);
    assert.equal(sidebar.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.equal(sidebar.match(/setDisconnectSubject\(/g)?.length, 1);
    assert.match(sidebar, /const openDisconnect = \(\) => \{\n\s*if \(!activeSession\) return;\n\s*setDisconnectSubject\(\{ id: activeSession\.instance_id, name: activeSession\.instance_name \}\);/);
    assert.match(sidebar, /if \(disconnectOpen && disconnectSubject\?\.id !== activeSession\?\.instance_id\) setDisconnectOpen\(false\);/);
    // The power icon only opens the confirm; the session ends in its `run`, and the page changes after it.
    assert.match(sidebar, /onClick=\{openDisconnect\}/);
    assert.equal(sidebar.match(/disconnectFromInstance\b/g)?.length, 3);
    assert.match(sidebar, /run: answeredRun\(disconnectFromInstance, ts\("confirm\.disconnectFailed"\)\),\n\s*onSuccess: \(\) => router\.push\("\/sites"\),/);
    assert.match(sidebar, /description: ts\.rich\("confirm\.disconnect", \{ name: subject\.name, strong \}\),/);
    for (const locale of ["en", "zh-CN"]) {
      const keys = Object.keys(messageCatalog(locale, "sidebar"));
      assert.equal(keys.includes("disconnectFrom"), true, locale);
      assert.equal(keys.some((key) => /confirm|failed/i.test(key)), false, locale);
    }
  });

  it("asks before the SSH key setup forgets the pinned host key, naming the instance", () => {
    const setup = read("src/components/monitoring/SshHostKeyReset.tsx");
    assert.equal(setup.match(/<PageConfirmDialog\b/g)?.length, 1);
    assert.doesNotMatch(setup, /window\.confirm/);
    assert.match(setup, /description: t\.rich\("sshKey\.resetHostKeyConfirm", \{ name: instanceName, strong \}\),/);
    // The earlier "cleared" line goes when a reset runs, not when its question opens or is cancelled.
    assert.match(setup, /const resetHostKey = \(\) => \{\n\s*setHostKeyReset\(false\);\n\s*return monitoringService\.resetSSHHostKey\(instanceId\);\n\s*\};/);
    assert.match(setup, /onClick=\{\(\) => setResetOpen\(true\)\}/);
    assert.equal(setup.match(/setHostKeyReset\(false\)/g)?.length, 1);
    assert.match(setup, /run: answeredRun\(resetHostKey, t\("sshKey\.resetHostKeyFailed"\)\),\n\s*onSuccess: \(\) => \{\n\s*setHostKeyReset\(true\);\n\s*onReset\?\.\(\);\n\s*\},/);
    // A reset that worked also clears the key setup's earlier error.
    assert.match(read("src/components/monitoring/SSHKeySetup.tsx"), /<SshHostKeyReset\n\s*instanceId=\{instanceId\}\n\s*instanceName=\{instanceName\}\n\s*disabled=\{busy\}\n\s*onReset=\{\(\) => setError\(null\)\}\n\s*\/>/);
    const modal = read("src/components/sites/InstanceModal.tsx");
    assert.match(modal, /instanceName=\{existing\.name\}/);
    for (const locale of ["en", "zh-CN"]) {
      const words = messageCatalog(locale, "monitoring").sshKey;
      assert.match(words.resetHostKeyConfirm, /^[^.。?？]*<strong>\{name\}<\/strong>[^.。?？]*[?？]$/, locale);
      for (const gone of ["resettingHostKey", "resetHostKeyHelp"]) assert.equal(gone in words, false, `${locale} ${gone}`);
    }
  });

  it("asks the administration panels' removals in one confirm each, with the subject taken when it opens", () => {
    const PANELS = [
      "src/components/authentication/AuthenticationSettings.tsx",
      "src/components/authentication/RoleMappingManager.tsx",
      "src/components/organizations/OrgManagement.tsx",
      "src/components/tokens/ApiTokensPanel.tsx",
      "src/components/user-management/ManageUserAccessView.tsx",
      "src/components/user-management/UsersTab.tsx",
    ];
    for (const file of PANELS) {
      const src = read(file);
      assert.equal(src.match(/<PageConfirmDialog\b/g)?.length, 1, file);
      assert.match(src, /<PageConfirmDialog\n\s*open=\{confirmOpen\}\n\s*onOpenChange=\{setConfirmOpen\}\n\s*action=\{(\w+) && \w+Confirm\(\1\)\}\n\s*\/>/, file);
      // One opener sets the subject, and nothing clears it, so the text holds while the dialog closes.
      assert.equal(src.match(/\bset(?:ConfirmSubject|Revoking|Removing)\(/g)?.length, 1, file);
      // The panel stays mounted across its reloads: a subject they dropped closes the confirm.
      assert.match(src, /\n  if \(confirmOpen && ![^\n]*\) setConfirmOpen\(false\);\n/, file);
      assert.doesNotMatch(src, /window\.confirm|cannotBeUndone/, file);
    }

    const tokens = read("src/components/tokens/ApiTokensPanel.tsx");
    assert.match(tokens, /const openRevoke = \(token: ApiTokenMetadata\) => \{\n\s*setRevoking\(\{ id: token\.id, name: token\.name \}\);\n\s*setConfirmOpen\(true\);/);
    assert.match(tokens, /if \(confirmOpen && !\(revoking && tokenRevocable\(tokens, revoking\.id\)\)\) setConfirmOpen\(false\);/);
    assert.match(tokens, /run: answeredRun\(\(\) => tokenService\.revoke\(subject\.id\), t\("tokens\.revokeFailed"\)\),\n\s*onSuccess: reloadTokens,/);

    const users = read("src/components/user-management/UsersTab.tsx");
    assert.match(users, /setRemoving\(\{ id: user\.id, name: user\.name \|\| user\.email \}\);\n\s*setConfirmOpen\(true\);/);
    // One question for every user: the list's instance count leaves out whole-site grants.
    assert.match(users, /description: t\.rich\("users\.deleteConfirm", \{ name: subject\.name, strong \}\),/);
    assert.doesNotMatch(users, /instanceCount: user\b/);
    assert.match(users, /if \(confirmOpen && !users\.some\(\(user\) => user\.id === removing\?\.id\)\) setConfirmOpen\(false\);/);
    assert.match(users, /run: answeredRun\(\(\) => userManagementService\.deleteUser\(subject\.id\), t\("users\.deleteFailed"\)\),\n\s*onSuccess: reloadUsers,/);

    const access = read("src/components/user-management/ManageUserAccessView.tsx");
    assert.match(access, /const subjectPresent = !!confirmSubject && accessConfirmSubjectPresent\(confirmSubject, \{ grantIds: manualIds, siteRole \}\);\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    // Taking the administrator role away is asked first; the Select keeps the stored role meanwhile.
    assert.match(access, /if \(siteRoleChangeAsks\(siteRole, next\)\) \{\n\s*openConfirm\(\{ kind: "demote", self: user\.id === callerId \}\);\n\s*return;\n\s*\}/);
    assert.match(access, /description: t\.rich\(demotionQuestionKey\(subject\.self\), \{ name, strong \}\),/);
    assert.match(access, /destructive: true,\n\s*run: answeredRun\(\n\s*\(\) => userManagementService\.updateUser\(user\.id, \{ site_role: SiteRole\.VIEWER \}\),\n\s*t\("access\.siteRoleFailed"\),\n\s*\),\n\s*onSuccess: \(\) => siteRoleChanged\(SiteRole\.VIEWER\),/);
    assert.match(access, /<Select value=\{siteRole\} onValueChange=\{changeSiteRole\} /);
    assert.equal(access.match(/userManagementService\.updateUser\(/g)?.length, 2);
    assert.equal(access.match(/destructive: true,/g)?.length, 3);
    assert.match(access, /openConfirm\(\{ kind: "grants", ids: selected \}\)/);
    assert.match(access, /openConfirm\(\{ kind: "grant", id: a\.id, target \}\)/);
    assert.match(access, /description: ta\.rich\("grant\.deleteSelectedConfirm", \{ name, count: subject\.ids\.length, strong \}\),/);

    const providers = read("src/components/authentication/AuthenticationSettings.tsx");
    assert.match(providers, /setConfirmSubject\(\{ kind, providerId: provider\.providerId, name: provider\.displayName \}\);\n\s*setConfirmOpen\(true\);/);
    assert.match(providers, /const subjectPresent = !!confirmSubject && providerConfirmSubjectPresent\(confirmSubject, configs\);/);
    // Enable and disable are asked too, and a failed removal shows in the dialog.
    assert.match(providers, /onClick=\{\(\) => openConfirm\(provider\.enabled \? "disable" : "enable", provider\)\}/);
    assert.match(providers, /onClick=\{\(\) => openConfirm\("remove", provider\)\}/);
    assert.equal(providers.match(/oauthConfigService\.(?:toggleProvider|deleteProvider)\(/g)?.length, 3);
    assert.match(providers, /run: answeredRun\(\(\) => oauthConfigService\.deleteProvider\(subject\.providerId\), t\("confirm\.removeFailed"\)\),\n\s*onSuccess: reloadConfigs,/);
    assert.match(providers, /run: answeredRun\(\(\) => oauthConfigService\.toggleProvider\(subject\.providerId, true\), t\("confirm\.enableFailed"\)\),/);
    assert.match(providers, /destructive: true,\n\s*run: answeredRun\(\(\) => oauthConfigService\.toggleProvider\(subject\.providerId, false\), t\("confirm\.disableFailed"\)\),/);
    assert.equal(providers.match(/destructive: true,/g)?.length, 2);

    const mapping = read("src/components/authentication/RoleMappingManager.tsx");
    assert.match(mapping, /const subjectPresent = !!confirmSubject && roleMappingConfirmSubjectPresent\(confirmSubject, mappings\);/);
    // A rule is deleted only from the confirm's run; "None" on a group with a site role asks first.
    assert.equal(mapping.match(/oauthConfigService\.deleteMapping\(/g)?.length, 2);
    assert.match(mapping, /if \(change\.kind === "remove"\) \{\n\s*openConfirm\(\{ kind: "siteRole", group: selectedGroup, mappingId: change\.mappingId \}\);\n\s*return;\n\s*\}/);
    assert.match(mapping, /openConfirm\(\{ kind: "group", group \}\);/);
    assert.match(mapping, /openConfirm\(\{ kind: "grants", group: selectedGroup, ids: selected \}\)/);
    assert.match(mapping, /openConfirm\(\{ kind: "grant", group: selectedGroup, id: m\.id, target \}\)/);
    assert.equal(mapping.match(/destructive: true,/g)?.length, 4);

    const orgs = read("src/components/organizations/OrgManagement.tsx");
    assert.match(orgs, /orgConfirmSubjectPresent\(confirmSubject, \{\n\s*orgIds: orgs\.map\(\(org\) => org\.id\),\n\s*expandedOrgId,\n\s*memberIds: members\.map\(\(member\) => member\.userId\),\n\s*\}\);\n\s*if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
    assert.match(orgs, /openConfirm\(\{ kind: "organization", id: org\.id, name: org\.name \}\)/);
    assert.match(orgs, /run: answeredRun\(\(\) => orgManagementService\.remove\(subject\.id\), t\("orgs\.deleteFailed"\)\),\n\s*onSuccess: reloadAll,/);
    assert.equal(orgs.match(/orgManagementService\.removeMember\(/g)?.length, 1);
    assert.equal(orgs.match(/destructive: true,/g)?.length, 2);
  });
});
