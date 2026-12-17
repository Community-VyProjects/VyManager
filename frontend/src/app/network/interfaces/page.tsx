"use client";

export const dynamic = 'force-dynamic';

import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, RefreshCw, AlertCircle, Search, Cable, Pencil, Trash2, Network, ChevronRight, ChevronDown, Shield, Boxes, Waypoints, Link2, GitMerge, Box, Layers, ArrowDownToLine, Repeat, Lock, ArrowLeftRight, Wifi, Signal } from "lucide-react";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Fragment, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { ethernetService } from "@/lib/api/ethernet";
import type { EthernetInterface, EthernetCapabilities, TransceiverStatus, VIFCConfig, VIFConfig, VIFSConfig } from "@/lib/api/types/ethernet";
import { ethernetSubCapabilities, type VlanLevel } from "@/lib/api/ethernet-save-ops";
import { wireguardService, type WireGuardInterface } from "@/lib/api/wireguard";
import { vxlanService, type VxlanInterface, type VxlanCapabilities } from "@/lib/api/vxlan";
import { tunnelService, type TunnelInterface, type TunnelCapabilities } from "@/lib/api/tunnel";
import { TunnelModal } from "@/components/interfaces/TunnelModal";
import { DeleteTunnelModal } from "@/components/interfaces/DeleteTunnelModal";
import { bondingService, bondAsVlanParent, type BondingInterface, type BondingCapabilities } from "@/lib/api/bonding";
import { bondingSubCapabilities } from "@/lib/api/bonding-save-ops";
import { BondingModal } from "@/components/interfaces/BondingModal";
import { DeleteBondingModal } from "@/components/interfaces/DeleteBondingModal";
import { dummyService, type DummyInterface, type DummyCapabilities } from "@/lib/api/dummy";
import { DummyModal } from "@/components/interfaces/DummyModal";
import { DeleteDummyModal } from "@/components/interfaces/DeleteDummyModal";
import { geneveService, type GeneveInterface, type GeneveCapabilities } from "@/lib/api/geneve";
import { GeneveModal } from "@/components/interfaces/GeneveModal";
import { DeleteGeneveModal } from "@/components/interfaces/DeleteGeneveModal";
import { inputService, type InputInterface, type InputCapabilities } from "@/lib/api/input";
import { InputModal } from "@/components/input/InputModal";
import { DeleteInputModal } from "@/components/input/DeleteInputModal";
import { l2tpv3Service, type L2TPv3Interface, type L2TPv3Capabilities } from "@/lib/api/l2tpv3";
import { L2TPv3Modal } from "@/components/interfaces/L2TPv3Modal";
import { DeleteL2TPv3Modal } from "@/components/interfaces/DeleteL2TPv3Modal";
import { loopbackService, type LoopbackInterface, type LoopbackCapabilities } from "@/lib/api/loopback";
import { LoopbackModal } from "@/components/interfaces/LoopbackModal";
import { DeleteLoopbackModal } from "@/components/interfaces/DeleteLoopbackModal";
import { macsecService, type MacsecInterface, type MacsecCapabilities } from "@/lib/api/macsec";
import { MacsecModal } from "@/components/interfaces/MacsecModal";
import { DeleteMacsecModal } from "@/components/interfaces/DeleteMacsecModal";
import { bridgeService, type BridgeInterface, type BridgeCapabilities } from "@/lib/api/bridge";
import { bridgeAsVlanParent, bridgePorts, bridgeSubCapabilities } from "@/lib/api/bridge-save-ops";
import { BridgeModal } from "@/components/interfaces/BridgeModal";
import { DeleteBridgeModal } from "@/components/interfaces/DeleteBridgeModal";
import { pppoeService, type PppoeInterface, type PppoeCapabilities } from "@/lib/api/pppoe";
import { PppoeModal } from "@/components/interfaces/PppoeModal";
import { DeletePppoeModal } from "@/components/interfaces/DeletePppoeModal";
import { pseudoEthernetService, type PseudoEthernetInterface, type PseudoEthernetCapabilities } from "@/lib/api/pseudo-ethernet";
import { PseudoEthernetModal } from "@/components/interfaces/PseudoEthernetModal";
import { DeletePseudoEthernetModal } from "@/components/interfaces/DeletePseudoEthernetModal";
import { sstpcService, type SstpcInterface, type SstpcCapabilities } from "@/lib/api/sstpc";
import { SstpcModal } from "@/components/interfaces/SstpcModal";
import { DeleteSstpcModal } from "@/components/interfaces/DeleteSstpcModal";
import { virtualEthernetService, type VirtualEthernetInterface, type VirtualEthernetCapabilities } from "@/lib/api/virtual-ethernet";
import { VirtualEthernetModal } from "@/components/interfaces/VirtualEthernetModal";
import { DeleteVirtualEthernetModal } from "@/components/interfaces/DeleteVirtualEthernetModal";
import { vppService, type VppCapabilities, type VppBondingConfig, type VppBridgeConfig, type VppGreConfig, type VppIpipConfig, type VppLoopbackConfig, type VppVxlanConfig, type VppXconnectConfig, type VppSubType, type VppAnyConfig } from "@/lib/api/vpp";
import { ALL_VPP_SUB_TYPES, vppRemovalHold, type VppRows } from "@/lib/api/vpp-save-ops";
import type { ApiError } from "@/lib/types/api";
import { VppModal } from "@/components/vpp/VppModal";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { vtiService, type VtiInterface, type VtiCapabilities } from "@/lib/api/vti";
import { VtiModal } from "@/components/interfaces/VtiModal";
import { DeleteVtiModal } from "@/components/interfaces/DeleteVtiModal";
import { wirelessService, type WirelessInterface, type WirelessCapabilities } from "@/lib/api/wireless";
import { WirelessModal } from "@/components/interfaces/WirelessModal";
import { DeleteWirelessModal } from "@/components/interfaces/DeleteWirelessModal";
import { wwanService, type WwanInterface, type WwanCapabilities } from "@/lib/api/wwan";
import { WwanModal } from "@/components/interfaces/WwanModal";
import { DeleteWwanModal } from "@/components/interfaces/DeleteWwanModal";
import { VxlanModal } from "@/components/interfaces/VxlanModal";
import { DeleteVxlanModal } from "@/components/interfaces/DeleteVxlanModal";
import { ComprehensiveEthernetModal } from "@/components/network/ComprehensiveEthernetModal";
import { ComprehensiveVLANModal, type VlanRow } from "@/components/network/ComprehensiveVLANModal";
import { TransceiverDiagnosticsDialog } from "@/components/network/TransceiverDiagnosticsDialog";
import { opticColumnLabel, opticDiagnosticsAvailable, opticSeverity } from "@/lib/optic-status";
import { DeleteEthernetModal } from "@/components/network/DeleteEthernetModal";
import { DeleteVLANModal, type VlanDeleteTarget } from "@/components/network/DeleteVLANModal";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { usePermissions } from "@/hooks/usePermissions";
import { answeredMessage } from "@/lib/api-error";
import { Loads, RefusedReads } from "@/lib/refused-reads";
import { FeatureGroup } from "@/lib/api/user-management";

type InterfaceType = "ethernet" | "vlan" | "wireguard" | "vxlan" | "tunnel" | "bonding" | "bridge" | "dummy" | "geneve" | "input" | "l2tpv3" | "loopback" | "macsec" | "pppoe" | "pseudo-ethernet" | "sstpc" | "virtual-ethernet" | "vpp" | "vti" | "wireless" | "wwan";
type VlanSubTab = "vif" | "vif-s" | "vif-c";

interface VLANWithParent extends VIFConfig {
  parentInterface: string;
  fullName: string;
}

interface VIFSWithParent extends VIFSConfig {
  parentInterface: string;
  fullName: string;
}

interface VIFCWithParent extends VIFCConfig {
  parentInterface: string;
  sVlanId: string;
  fullName: string;
}

function InterfacesPageInner() {
  const searchParams = useSearchParams();
  const t = useTranslations("interfaces");
  const tc = useTranslations("common");
  const tVpp = useTranslations("vpp");
  const tBridge = useTranslations("bridgeInterface");
  const vppSubTypeLabel = (st: VppSubType) => tVpp(`subTypes.${st}.label`);
  const [interfaces, setInterfaces] = useState<EthernetInterface[]>([]);
  const [capabilities, setCapabilities] = useState<EthernetCapabilities | null>(null);
  const [wireGuardInterfaces, setWireGuardInterfaces] = useState<WireGuardInterface[]>([]);
  const [vxlanInterfaces, setVxlanInterfaces] = useState<VxlanInterface[]>([]);
  const [vxlanCapabilities, setVxlanCapabilities] = useState<VxlanCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the load begun last may set the lists, the error, loading and refreshing.
  const [loads] = useState(() => new Loads());
  // The kinds whose read the backend refused this user (403): left out of the list of types.
  const [refusedTypes, setRefusedTypes] = useState<ReadonlySet<InterfaceType>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<InterfaceType>("ethernet");
  const [vlanSubTab, setVlanSubTab] = useState<VlanSubTab>("vif");
  const [vlanParent, setVlanParent] = useState<"ethernet" | "bonding">("ethernet");

  useEffect(() => {
    const requestedType = searchParams.get("type") as InterfaceType | null;
    const requestedVlanSubTab = searchParams.get("vlanSubTab") as VlanSubTab | null;

    const validTypes: InterfaceType[] = [
      "ethernet",
      "vlan",
      "wireguard",
      "vxlan",
      "tunnel",
      "bonding",
      "bridge",
      "dummy",
      "geneve",
      "input",
      "l2tpv3",
      "loopback",
      "macsec",
      "pppoe",
      "pseudo-ethernet",
      "sstpc",
      "virtual-ethernet",
      "vpp",
      "vti",
      "wireless",
      "wwan",
    ];

    if (requestedType && validTypes.includes(requestedType)) {
      setSelectedType(requestedType);
    }

    if (requestedType === "vlan" && requestedVlanSubTab && ["vif", "vif-s", "vif-c"].includes(requestedVlanSubTab)) {
      setVlanSubTab(requestedVlanSubTab);
    }
  }, [searchParams]);

  // Ethernet Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [ethernetModalOpen, setEthernetModalOpen] = useState(false);
  const [ethernetModalKey, setEthernetModalKey] = useState(0);
  const [editingInterface, setEditingInterface] = useState<EthernetInterface | null>(null);
  const [deleteEthernetOpen, setDeleteEthernetOpen] = useState(false);
  const [deleteEthernetKey, setDeleteEthernetKey] = useState(0);
  const [deletingInterface, setDeletingInterface] = useState<EthernetInterface | null>(null);
  const [transceiverStatuses, setTransceiverStatuses] = useState<Record<string, TransceiverStatus | null>>({});
  const [diagnosticsInterface, setDiagnosticsInterface] = useState<string | null>(null);
  const openEthernetModal = (iface: EthernetInterface | null) => {
    setEditingInterface(iface);
    setEthernetModalKey((key) => key + 1);
    setEthernetModalOpen(true);
  };
  const openDeleteEthernet = (iface: EthernetInterface) => {
    setDeletingInterface(iface);
    setDeleteEthernetKey((key) => key + 1);
    setDeleteEthernetOpen(true);
  };

  // VLAN (vif, vif-s, vif-c) Modal states. The parent type (ethernet or bond) is fixed when a
  // dialog opens, so switching the parent tab does not retarget an open dialog.
  type VlanParentType = "ethernet" | "bonding";
  const [vlanModal, setVlanModal] = useState<{ level: VlanLevel; parentType: VlanParentType; existing: VlanRow | null } | null>(null);
  const [vlanModalOpen, setVlanModalOpen] = useState(false);
  const [vlanModalKey, setVlanModalKey] = useState(0);
  const [deletingVLAN, setDeletingVLAN] = useState<{ parentType: VlanParentType; target: VlanDeleteTarget } | null>(null);
  const [deleteVlanOpen, setDeleteVlanOpen] = useState(false);
  const [deleteVlanKey, setDeleteVlanKey] = useState(0);

  // VXLAN Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [vxlanModalOpen, setVxlanModalOpen] = useState(false);
  const [vxlanModalKey, setVxlanModalKey] = useState(0);
  const [editingVxlan, setEditingVxlan] = useState<VxlanInterface | null>(null);
  const [deleteVxlanOpen, setDeleteVxlanOpen] = useState(false);
  const [deleteVxlanKey, setDeleteVxlanKey] = useState(0);
  const [deletingVxlan, setDeletingVxlan] = useState<VxlanInterface | null>(null);
  const openVxlanModal = (iface: VxlanInterface | null) => {
    setEditingVxlan(iface);
    setVxlanModalKey((key) => key + 1);
    setVxlanModalOpen(true);
  };
  const openDeleteVxlan = (iface: VxlanInterface) => {
    setDeletingVxlan(iface);
    setDeleteVxlanKey((key) => key + 1);
    setDeleteVxlanOpen(true);
  };

  // Tunnel state
  const [tunnelInterfaces, setTunnelInterfaces] = useState<TunnelInterface[]>([]);
  const [tunnelCapabilities, setTunnelCapabilities] = useState<TunnelCapabilities | null>(null);

  // Tunnel Modal states
  // The subject stays set after close, so a dialog keeps its text while it animates out; the
  // key changes per open, so each open seeds a fresh form.
  const [tunnelModalOpen, setTunnelModalOpen] = useState(false);
  const [tunnelModalKey, setTunnelModalKey] = useState(0);
  const [editingTunnel, setEditingTunnel] = useState<TunnelInterface | null>(null);
  const [deleteTunnelOpen, setDeleteTunnelOpen] = useState(false);
  const [deleteTunnelKey, setDeleteTunnelKey] = useState(0);
  const [deletingTunnel, setDeletingTunnel] = useState<TunnelInterface | null>(null);
  const openTunnelModal = (iface: TunnelInterface | null) => {
    setEditingTunnel(iface);
    setTunnelModalKey((key) => key + 1);
    setTunnelModalOpen(true);
  };
  const openDeleteTunnel = (iface: TunnelInterface) => {
    setDeletingTunnel(iface);
    setDeleteTunnelKey((key) => key + 1);
    setDeleteTunnelOpen(true);
  };

  // Dummy state
  const [dummyInterfaces, setDummyInterfaces] = useState<DummyInterface[]>([]);
  const [dummyCapabilities, setDummyCapabilities] = useState<DummyCapabilities | null>(null);
  const [dummyNetnsNames, setDummyNetnsNames] = useState<string[]>([]);

  // Dummy Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [dummyModalOpen, setDummyModalOpen] = useState(false);
  const [dummyModalKey, setDummyModalKey] = useState(0);
  const [editingDummy, setEditingDummy] = useState<DummyInterface | null>(null);
  const [deleteDummyOpen, setDeleteDummyOpen] = useState(false);
  const [deleteDummyKey, setDeleteDummyKey] = useState(0);
  const [deletingDummy, setDeletingDummy] = useState<DummyInterface | null>(null);
  const openDummyModal = (iface: DummyInterface | null) => {
    setEditingDummy(iface);
    setDummyModalKey((key) => key + 1);
    setDummyModalOpen(true);
  };
  const openDeleteDummy = (iface: DummyInterface) => {
    setDeletingDummy(iface);
    setDeleteDummyKey((key) => key + 1);
    setDeleteDummyOpen(true);
  };

  // GENEVE state
  const [geneveInterfaces, setGeneveInterfaces] = useState<GeneveInterface[]>([]);
  const [geneveCapabilities, setGeneveCapabilities] = useState<GeneveCapabilities | null>(null);

  // GENEVE Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [geneveModalOpen, setGeneveModalOpen] = useState(false);
  const [geneveModalKey, setGeneveModalKey] = useState(0);
  const [editingGeneve, setEditingGeneve] = useState<GeneveInterface | null>(null);
  const [deleteGeneveOpen, setDeleteGeneveOpen] = useState(false);
  const [deleteGeneveKey, setDeleteGeneveKey] = useState(0);
  const [deletingGeneve, setDeletingGeneve] = useState<GeneveInterface | null>(null);
  const openGeneveModal = (iface: GeneveInterface | null) => {
    setEditingGeneve(iface);
    setGeneveModalKey((key) => key + 1);
    setGeneveModalOpen(true);
  };
  const openDeleteGeneve = (iface: GeneveInterface) => {
    setDeletingGeneve(iface);
    setDeleteGeneveKey((key) => key + 1);
    setDeleteGeneveOpen(true);
  };

  // Input state
  const [inputInterfaces, setInputInterfaces] = useState<InputInterface[]>([]);
  const [inputCapabilities, setInputCapabilities] = useState<InputCapabilities | null>(null);

  // Input Modal states
  const [isCreateInputModalOpen, setIsCreateInputModalOpen] = useState(false);
  const [editingInput, setEditingInput] = useState<InputInterface | null>(null);
  const [deletingInput, setDeletingInput] = useState<InputInterface | null>(null);

  // L2TPv3 state
  const [l2tpv3Interfaces, setL2tpv3Interfaces] = useState<L2TPv3Interface[]>([]);
  const [l2tpv3Capabilities, setL2tpv3Capabilities] = useState<L2TPv3Capabilities | null>(null);

  // L2TPv3 Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [l2tpv3ModalOpen, setL2tpv3ModalOpen] = useState(false);
  const [l2tpv3ModalKey, setL2tpv3ModalKey] = useState(0);
  const [editingL2tpv3, setEditingL2tpv3] = useState<L2TPv3Interface | null>(null);
  const [deleteL2tpv3Open, setDeleteL2tpv3Open] = useState(false);
  const [deleteL2tpv3Key, setDeleteL2tpv3Key] = useState(0);
  const [deletingL2tpv3, setDeletingL2tpv3] = useState<L2TPv3Interface | null>(null);
  const openL2tpv3Modal = (iface: L2TPv3Interface | null) => {
    setEditingL2tpv3(iface);
    setL2tpv3ModalKey((key) => key + 1);
    setL2tpv3ModalOpen(true);
  };
  const openDeleteL2tpv3 = (iface: L2TPv3Interface) => {
    setDeletingL2tpv3(iface);
    setDeleteL2tpv3Key((key) => key + 1);
    setDeleteL2tpv3Open(true);
  };

  // Loopback state
  const [loopbackInterfaces, setLoopbackInterfaces] = useState<LoopbackInterface[]>([]);
  const [loopbackCapabilities, setLoopbackCapabilities] = useState<LoopbackCapabilities | null>(null);

  // Loopback Modal states
  const [isCreateLoopbackModalOpen, setIsCreateLoopbackModalOpen] = useState(false);
  const [editingLoopback, setEditingLoopback] = useState<LoopbackInterface | null>(null);
  const [deletingLoopback, setDeletingLoopback] = useState<LoopbackInterface | null>(null);

  // MACsec state
  const [macsecInterfaces, setMacsecInterfaces] = useState<MacsecInterface[]>([]);
  const [macsecCapabilities, setMacsecCapabilities] = useState<MacsecCapabilities | null>(null);

  // MACsec Modal states
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its draft from props.
  const [macsecModalOpen, setMacsecModalOpen] = useState(false);
  const [macsecModalKey, setMacsecModalKey] = useState(0);
  const [editingMacsec, setEditingMacsec] = useState<MacsecInterface | null>(null);
  const [deleteMacsecOpen, setDeleteMacsecOpen] = useState(false);
  const [deleteMacsecKey, setDeleteMacsecKey] = useState(0);
  const [deletingMacsec, setDeletingMacsec] = useState<MacsecInterface | null>(null);
  const openMacsecModal = (iface: MacsecInterface | null) => {
    setEditingMacsec(iface);
    setMacsecModalKey((key) => key + 1);
    setMacsecModalOpen(true);
  };

  // Bonding state
  const [bondingInterfaces, setBondingInterfaces] = useState<BondingInterface[]>([]);
  const [bondingCapabilities, setBondingCapabilities] = useState<BondingCapabilities | null>(null);

  // Bonding Modal states
  // The edited or deleted interface stays set after close, so the dialog keeps
  // its text while it animates out; the key remounts the dialog on every open.
  const [bondingModalOpen, setBondingModalOpen] = useState(false);
  const [bondingModalKey, setBondingModalKey] = useState(0);
  const [editingBonding, setEditingBonding] = useState<BondingInterface | null>(null);
  const [deleteBondingOpen, setDeleteBondingOpen] = useState(false);
  const [deleteBondingKey, setDeleteBondingKey] = useState(0);
  const [deletingBonding, setDeletingBonding] = useState<BondingInterface | null>(null);
  const openBondingModal = (iface: BondingInterface | null) => {
    setEditingBonding(iface);
    setBondingModalKey((key) => key + 1);
    setBondingModalOpen(true);
  };
  const openDeleteBonding = (iface: BondingInterface) => {
    setDeletingBonding(iface);
    setDeleteBondingKey((key) => key + 1);
    setDeleteBondingOpen(true);
  };

  // PPPoE state
  const [pppoeInterfaces, setPppoeInterfaces] = useState<PppoeInterface[]>([]);
  const [pppoeCapabilities, setPppoeCapabilities] = useState<PppoeCapabilities | null>(null);

  // PPPoE Modal states
  // The edited or deleted interface stays set after close, so the dialog keeps
  // its text while it animates out; the key remounts the dialog on every open.
  const [pppoeModalOpen, setPppoeModalOpen] = useState(false);
  const [pppoeModalKey, setPppoeModalKey] = useState(0);
  const [editingPppoe, setEditingPppoe] = useState<PppoeInterface | null>(null);
  const [deletePppoeOpen, setDeletePppoeOpen] = useState(false);
  const [deletePppoeKey, setDeletePppoeKey] = useState(0);
  const [deletingPppoe, setDeletingPppoe] = useState<PppoeInterface | null>(null);
  const openPppoeModal = (iface: PppoeInterface | null) => {
    setEditingPppoe(iface);
    setPppoeModalKey((key) => key + 1);
    setPppoeModalOpen(true);
  };
  const openDeletePppoe = (iface: PppoeInterface) => {
    setDeletingPppoe(iface);
    setDeletePppoeKey((key) => key + 1);
    setDeletePppoeOpen(true);
  };

  // Pseudo-Ethernet state
  const [pseudoEthernetInterfaces, setPseudoEthernetInterfaces] = useState<PseudoEthernetInterface[]>([]);
  const [pseudoEthernetCapabilities, setPseudoEthernetCapabilities] = useState<PseudoEthernetCapabilities | null>(null);

  // Pseudo-Ethernet Modal states
  // The edited or deleted interface stays set after close, so the dialog keeps
  // its text while it animates out; the key remounts the dialog on every open.
  const [pseudoEthernetModalOpen, setPseudoEthernetModalOpen] = useState(false);
  const [pseudoEthernetModalKey, setPseudoEthernetModalKey] = useState(0);
  const [editingPseudoEthernet, setEditingPseudoEthernet] = useState<PseudoEthernetInterface | null>(null);
  const [deletePseudoEthernetOpen, setDeletePseudoEthernetOpen] = useState(false);
  const [deletePseudoEthernetKey, setDeletePseudoEthernetKey] = useState(0);
  const [deletingPseudoEthernet, setDeletingPseudoEthernet] = useState<PseudoEthernetInterface | null>(null);
  const openPseudoEthernetModal = (iface: PseudoEthernetInterface | null) => {
    setEditingPseudoEthernet(iface);
    setPseudoEthernetModalKey((key) => key + 1);
    setPseudoEthernetModalOpen(true);
  };
  const openDeletePseudoEthernet = (iface: PseudoEthernetInterface) => {
    setDeletingPseudoEthernet(iface);
    setDeletePseudoEthernetKey((key) => key + 1);
    setDeletePseudoEthernetOpen(true);
  };

  // SSTPC state
  const [sstpcInterfaces, setSstpcInterfaces] = useState<SstpcInterface[]>([]);
  const [sstpcCapabilities, setSstpcCapabilities] = useState<SstpcCapabilities | null>(null);

  // SSTPC Modal states
  const [isCreateSstpcModalOpen, setIsCreateSstpcModalOpen] = useState(false);
  const [editingSstpc, setEditingSstpc] = useState<SstpcInterface | null>(null);
  const [deletingSstpc, setDeletingSstpc] = useState<SstpcInterface | null>(null);

  // Virtual-Ethernet state
  const [virtualEthernetInterfaces, setVirtualEthernetInterfaces] = useState<VirtualEthernetInterface[]>([]);
  const [virtualEthernetNetnsNames, setVirtualEthernetNetnsNames] = useState<string[]>([]);
  const [virtualEthernetCapabilities, setVirtualEthernetCapabilities] = useState<VirtualEthernetCapabilities | null>(null);

  // Virtual-Ethernet Modal states
  // The edited or deleted interface stays set after close, so the dialog keeps
  // its text while it animates out; the key remounts the dialog on every open.
  const [virtualEthernetModalOpen, setVirtualEthernetModalOpen] = useState(false);
  const [virtualEthernetModalKey, setVirtualEthernetModalKey] = useState(0);
  const [editingVirtualEthernet, setEditingVirtualEthernet] = useState<VirtualEthernetInterface | null>(null);
  const [deleteVirtualEthernetOpen, setDeleteVirtualEthernetOpen] = useState(false);
  const [deleteVirtualEthernetKey, setDeleteVirtualEthernetKey] = useState(0);
  const [deletingVirtualEthernet, setDeletingVirtualEthernet] = useState<VirtualEthernetInterface | null>(null);
  const openVirtualEthernetModal = (iface: VirtualEthernetInterface | null) => {
    setEditingVirtualEthernet(iface);
    setVirtualEthernetModalKey((key) => key + 1);
    setVirtualEthernetModalOpen(true);
  };
  const openDeleteVirtualEthernet = (iface: VirtualEthernetInterface) => {
    setDeletingVirtualEthernet(iface);
    setDeleteVirtualEthernetKey((key) => key + 1);
    setDeleteVirtualEthernetOpen(true);
  };

  // VTI state
  const [vtiInterfaces, setVtiInterfaces] = useState<VtiInterface[]>([]);
  const [vtiCapabilities, setVtiCapabilities] = useState<VtiCapabilities | null>(null);

  // VTI Modal states
  // The key changes on every open, so each dialog seeds its form from props once; the edited
  // interface stays set after close so the dialog does not flip to create mode while it animates out.
  const [vtiModalOpen, setVtiModalOpen] = useState(false);
  const [vtiModalKey, setVtiModalKey] = useState(0);
  const [editingVti, setEditingVti] = useState<VtiInterface | null>(null);
  const [deleteVtiOpen, setDeleteVtiOpen] = useState(false);
  const [deleteVtiKey, setDeleteVtiKey] = useState(0);
  const [deletingVti, setDeletingVti] = useState<VtiInterface | null>(null);
  const openVtiModal = (iface: VtiInterface | null) => {
    setEditingVti(iface);
    setVtiModalKey((key) => key + 1);
    setVtiModalOpen(true);
  };
  const openDeleteVti = (iface: VtiInterface) => {
    setDeletingVti(iface);
    setDeleteVtiKey((key) => key + 1);
    setDeleteVtiOpen(true);
  };

  // Wireless state
  const [wirelessInterfaces, setWirelessInterfaces] = useState<WirelessInterface[]>([]);
  const [wirelessCapabilities, setWirelessCapabilities] = useState<WirelessCapabilities | null>(null);

  // Wireless Modal states
  // The key changes on every open, so each dialog seeds its form from props once; the edited
  // interface stays set after close so the dialog does not flip to create mode while it animates out.
  const [wirelessModalOpen, setWirelessModalOpen] = useState(false);
  const [wirelessModalKey, setWirelessModalKey] = useState(0);
  const [editingWireless, setEditingWireless] = useState<WirelessInterface | null>(null);
  const [deleteWirelessOpen, setDeleteWirelessOpen] = useState(false);
  const [deleteWirelessKey, setDeleteWirelessKey] = useState(0);
  const [deletingWireless, setDeletingWireless] = useState<WirelessInterface | null>(null);
  const openWirelessModal = (iface: WirelessInterface | null) => {
    setEditingWireless(iface);
    setWirelessModalKey((key) => key + 1);
    setWirelessModalOpen(true);
  };
  const openDeleteWireless = (iface: WirelessInterface) => {
    setDeletingWireless(iface);
    setDeleteWirelessKey((key) => key + 1);
    setDeleteWirelessOpen(true);
  };

  // WWAN state
  const [wwanInterfaces, setWwanInterfaces] = useState<WwanInterface[]>([]);
  const [wwanCapabilities, setWwanCapabilities] = useState<WwanCapabilities | null>(null);

  // WWAN Modal states
  // The edited or deleted interface stays set after close, so the dialog keeps
  // its text while it animates out; the key remounts the dialog on every open.
  const [wwanModalOpen, setWwanModalOpen] = useState(false);
  const [wwanModalKey, setWwanModalKey] = useState(0);
  const [editingWwan, setEditingWwan] = useState<WwanInterface | null>(null);
  const [deleteWwanOpen, setDeleteWwanOpen] = useState(false);
  const [deleteWwanKey, setDeleteWwanKey] = useState(0);
  const [deletingWwan, setDeletingWwan] = useState<WwanInterface | null>(null);
  const openWwanModal = (iface: WwanInterface | null) => {
    setEditingWwan(iface);
    setWwanModalKey((key) => key + 1);
    setWwanModalOpen(true);
  };
  const openDeleteWwan = (iface: WwanInterface) => {
    setDeletingWwan(iface);
    setDeleteWwanKey((key) => key + 1);
    setDeleteWwanOpen(true);
  };

  // VPP state
  const [vppBonding, setVppBonding] = useState<VppBondingConfig[]>([]);
  const [vppBridge, setVppBridge] = useState<VppBridgeConfig[]>([]);
  const [vppGre, setVppGre] = useState<VppGreConfig[]>([]);
  const [vppIpip, setVppIpip] = useState<VppIpipConfig[]>([]);
  const [vppLoopback, setVppLoopback] = useState<VppLoopbackConfig[]>([]);
  const [vppVxlanIfaces, setVppVxlanIfaces] = useState<VppVxlanConfig[]>([]);
  const [vppXconnect, setVppXconnect] = useState<VppXconnectConfig[]>([]);
  const [vppCapabilities, setVppCapabilities] = useState<VppCapabilities | null>(null);
  const [vppSubTab, setVppSubTab] = useState<VppSubType>("bonding");
  const [vppSettingsInterfaces, setVppSettingsInterfaces] = useState<string[]>([]);
  const [vppFeatureInterfaces, setVppFeatureInterfaces] = useState<string[]>([]);
  const [vppPppoeServerInterfaces, setVppPppoeServerInterfaces] = useState<string[]>([]);
  const [vppTunnelSourceAddresses, setVppTunnelSourceAddresses] = useState<string[]>([]);
  // The subject stays set after close so the dialog does not flip mode while it animates out;
  // the key changes per open so the modal seeds its form from props.
  const [vppModalOpen, setVppModalOpen] = useState(false);
  const [vppModalKey, setVppModalKey] = useState(0);
  const [editingVpp, setEditingVpp] = useState<{ data: VppAnyConfig; subType: VppSubType } | null>(null);
  const [deleteVppOpen, setDeleteVppOpen] = useState(false);
  // Kept set after close so the dialog text does not change while it animates out.
  const [deleteVppAction, setDeleteVppAction] = useState<PageConfirmAction | null>(null);
  const openVppModal = (target: { data: VppAnyConfig; subType: VppSubType } | null) => {
    setEditingVpp(target);
    setVppModalKey((key) => key + 1);
    setVppModalOpen(true);
  };
  const openDeleteVpp = (target: { name: string; subType: VppSubType }) => {
    setDeleteVppAction({
      title: tVpp("delete.title", { type: vppSubTypeLabel(target.subType), name: target.name }),
      description: tVpp("delete.confirm"),
      confirmLabel: tc("deleteInterface"),
      failedMessage: tVpp("delete.failed"),
      destructive: true,
      run: async () => {
        // What the lab would refuse to remove is said here, without posting.
        const hold = vppRemovalHold(target.subType, target.name, {
          rows: vppRows,
          featureInterfaces: vppFeatureInterfaces,
          pppoeServerInterfaces: vppPppoeServerInterfaces,
        });
        if (hold) {
          const name = target.name;
          const message =
            hold.kind === "member"
              ? tVpp("delete.inUse", { name, owner: hold.owner })
              : hold.kind === "feature"
                ? tVpp("delete.inFeature", { name, held: hold.held })
                : tVpp("delete.inPppoe", { name, held: hold.held });
          const refused: ApiError = { message };
          throw refused;
        }
        return vppService.deleteInterface(target.subType, target.name);
      },
      onSuccess: () => loadData(),
    });
    setDeleteVppOpen(true);
  };

  // Bridge state
  const [bridgeInterfaces, setBridgeInterfaces] = useState<BridgeInterface[]>([]);
  const [bridgeCapabilities, setBridgeCapabilities] = useState<BridgeCapabilities | null>(null);

  // Bridge Modal states (subject kept after close, key per open, as above)
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [bridgeModalKey, setBridgeModalKey] = useState(0);
  const [editingBridge, setEditingBridge] = useState<BridgeInterface | null>(null);
  const [deleteBridgeOpen, setDeleteBridgeOpen] = useState(false);
  const [deleteBridgeKey, setDeleteBridgeKey] = useState(0);
  const [deletingBridge, setDeletingBridge] = useState<BridgeInterface | null>(null);
  const openBridgeModal = (iface: BridgeInterface | null) => {
    setEditingBridge(iface);
    setBridgeModalKey((key) => key + 1);
    setBridgeModalOpen(true);
  };
  const openDeleteBridge = (iface: BridgeInterface) => {
    setDeletingBridge(iface);
    setDeleteBridgeKey((key) => key + 1);
    setDeleteBridgeOpen(true);
  };

  // Bridge VIF states: the shared VLAN dialogs, opened from the bridge row for that bridge alone.
  const [expandedBridges, setExpandedBridges] = useState<Set<string>>(new Set());
  const [bridgeVif, setBridgeVif] = useState<{ bridge: BridgeInterface; existing: VlanRow | null } | null>(null);
  const [bridgeVifOpen, setBridgeVifOpen] = useState(false);
  const [bridgeVifKey, setBridgeVifKey] = useState(0);
  const [deletingBridgeVif, setDeletingBridgeVif] = useState<VlanDeleteTarget | null>(null);
  const [deleteBridgeVifOpen, setDeleteBridgeVifOpen] = useState(false);
  const [deleteBridgeVifKey, setDeleteBridgeVifKey] = useState(0);
  const openBridgeVif = (bridge: BridgeInterface, existing: VlanRow | null) => {
    setBridgeVif({ bridge, existing });
    setBridgeVifKey((key) => key + 1);
    setBridgeVifOpen(true);
  };
  const openDeleteBridgeVif = (target: VlanDeleteTarget) => {
    setDeletingBridgeVif(target);
    setDeleteBridgeVifKey((key) => key + 1);
    setDeleteBridgeVifOpen(true);
  };

  const toggleBridgeExpand = (name: string) => {
    setExpandedBridges((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };

  const { canWrite, canRead } = usePermissions();

  const canWriteVlanParentType =
    vlanParent === "bonding"
      ? canWrite(FeatureGroup.BONDING) || canWrite(FeatureGroup.INTERFACES)
      : canWrite(FeatureGroup.ETHERNET) || canWrite(FeatureGroup.INTERFACES);

  const canWriteSelectedType = () => {
    switch (selectedType) {
      case "vxlan":
        return canWrite(FeatureGroup.VXLAN);
      case "tunnel":
        return canWrite(FeatureGroup.TUNNEL) || canWrite(FeatureGroup.INTERFACES);
      case "pppoe":
        return canWrite(FeatureGroup.PPPOE) || canWrite(FeatureGroup.INTERFACES);
      case "pseudo-ethernet":
        return canWrite(FeatureGroup.PSEUDO_ETHERNET) || canWrite(FeatureGroup.INTERFACES);
      case "sstpc":
        return canWrite(FeatureGroup.SSTPC) || canWrite(FeatureGroup.INTERFACES);
      case "virtual-ethernet":
        return canWrite(FeatureGroup.VIRTUAL_ETHERNET) || canWrite(FeatureGroup.INTERFACES);
      case "bonding":
        return canWrite(FeatureGroup.BONDING) || canWrite(FeatureGroup.INTERFACES);
      case "bridge":
        return canWrite(FeatureGroup.BRIDGE) || canWrite(FeatureGroup.INTERFACES);
      case "dummy":
        return canWrite(FeatureGroup.DUMMY) || canWrite(FeatureGroup.INTERFACES);
      case "ethernet":
        return canWrite(FeatureGroup.ETHERNET) || canWrite(FeatureGroup.INTERFACES);
      case "geneve":
        return canWrite(FeatureGroup.GENEVE) || canWrite(FeatureGroup.INTERFACES);
      case "input":
        return canWrite(FeatureGroup.INPUT_IFACE) || canWrite(FeatureGroup.INTERFACES);
      case "loopback":
        return canWrite(FeatureGroup.LOOPBACK) || canWrite(FeatureGroup.INTERFACES);
      case "macsec":
        return canWrite(FeatureGroup.MACSEC) || canWrite(FeatureGroup.INTERFACES);
      case "vpp":
        return canWrite(FeatureGroup.VPP) || canWrite(FeatureGroup.INTERFACES);
      case "vti":
        return canWrite(FeatureGroup.VTI) || canWrite(FeatureGroup.INTERFACES);
      case "wireless":
        return canWrite(FeatureGroup.WIRELESS) || canWrite(FeatureGroup.INTERFACES);
      case "wwan":
        return canWrite(FeatureGroup.WWAN) || canWrite(FeatureGroup.INTERFACES);
      case "vlan":
        return canWriteVlanParentType;
      default:
        return canWrite(FeatureGroup.INTERFACES);
    }
  };

  const loadData = async (refresh = false) => {
    const overtaken = loads.begin();
    try {
      const reads = new RefusedReads<InterfaceType>();
      const ethernetConfig = ethernetService.getConfig(refresh);
      const ethernetRead: Promise<boolean> = ethernetConfig.then(
        () => true,
        () => false,
      );
      // On a reload (a bonding or VLAN save just changed the device), after the ethernet read has
      // re-read the device, so the device is read once; the bonding read re-reads it itself only
      // when the ethernet read was refused.
      const bondingConfig = refresh ? ethernetRead.then((ok) => bondingService.getConfig(!ok)) : bondingService.getConfig();
      // True once either read before this one has re-read the device.
      const deviceRead: Promise<boolean> = ethernetRead.then(
        (ok) =>
          ok ||
          bondingConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a pseudo-ethernet or VLAN save just changed the device), after the reads
      // above; it re-reads the device itself only when both of them were refused.
      const pseudoEthernetConfig = refresh
        ? deviceRead.then((ok) => pseudoEthernetService.getConfig(!ok))
        : pseudoEthernetService.getConfig();
      // True once a read before the virtual-ethernet one has re-read the device.
      const deviceReadAgain: Promise<boolean> = deviceRead.then(
        (ok) =>
          ok ||
          pseudoEthernetConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a virtual-ethernet or VLAN save just changed the device), after the reads
      // above; it re-reads the device itself only when every one of them was refused.
      const virtualEthernetConfig = refresh
        ? deviceReadAgain.then((ok) => virtualEthernetService.getConfig(!ok))
        : virtualEthernetService.getConfig();
      // True once a read before the WWAN one has re-read the device.
      const deviceReadOnce: Promise<boolean> = deviceReadAgain.then(
        (ok) =>
          ok ||
          virtualEthernetConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a WWAN save just changed the device), after the reads above; it re-reads
      // the device itself only when every one of them was refused.
      const wwanConfig = refresh ? deviceReadOnce.then((ok) => wwanService.getConfig(!ok)) : wwanService.getConfig();
      // True once a read before the wireless one has re-read the device.
      const deviceReadBefore: Promise<boolean> = deviceReadOnce.then(
        (ok) =>
          ok ||
          wwanConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a wireless save just changed the device), after the reads above; it re-reads
      // the device itself only when every one of them was refused.
      const wirelessConfig = refresh
        ? deviceReadBefore.then((ok) => wirelessService.getConfig(!ok))
        : wirelessService.getConfig();
      // True once a read before the bridge one has re-read the device.
      const deviceReadLast: Promise<boolean> = deviceReadBefore.then(
        (ok) =>
          ok ||
          wirelessConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a bridge or bridge VIF save just changed the device), after the reads above;
      // it re-reads the device itself only when every one of them was refused.
      const bridgeConfig = refresh ? deviceReadLast.then((ok) => bridgeService.getConfig(!ok)) : bridgeService.getConfig();
      // True once a read before the tunnel one has re-read the device.
      const deviceReadAfterBridge: Promise<boolean> = deviceReadLast.then(
        (ok) =>
          ok ||
          bridgeConfig.then(
            () => true,
            () => false,
          ),
      );
      // On a reload (a tunnel save just changed the device), after the reads above; it re-reads
      // the device itself only when every one of them was refused.
      const tunnelConfig = refresh
        ? deviceReadAfterBridge.then((ok) => tunnelService.getConfig(!ok))
        : tunnelService.getConfig();
      const [configData, capabilitiesData, wgData, vxlanData, vxlanCapData, tunnelData, tunnelCapData, dummyData, dummyCapData, geneveData, geneveCapData, inputData, inputCapData, l2tpv3Data, l2tpv3CapData, loopbackData, loopbackCapData, macsecData, macsecCapData, bondingData, bondingCapData, bridgeData, bridgeCapData, pppoeData, pppoeCapData, pseudoEthernetData, pseudoEthernetCapData, sstpcData, sstpcCapData, virtualEthernetData, virtualEthernetCapData, vppData, vppCapData, vtiData, vtiCapData, wirelessData, wirelessCapData, wwanData, wwanCapData] = await Promise.all([
        reads.read("ethernet", ethernetConfig),
        reads.read("ethernet", ethernetService.getCapabilities()),
        reads.read("wireguard", wireguardService.getConfig()),
        reads.read("vxlan", vxlanService.getConfig()),
        reads.read("vxlan", vxlanService.getCapabilities()),
        reads.read("tunnel", tunnelConfig),
        reads.read("tunnel", tunnelService.getCapabilities()),
        reads.read("dummy", dummyService.getConfig()),
        reads.read("dummy", dummyService.getCapabilities()),
        reads.read("geneve", geneveService.getConfig()),
        reads.read("geneve", geneveService.getCapabilities()),
        reads.read("input", inputService.getConfig()),
        reads.read("input", inputService.getCapabilities()),
        reads.read("l2tpv3", l2tpv3Service.getConfig()),
        reads.read("l2tpv3", l2tpv3Service.getCapabilities()),
        reads.read("loopback", loopbackService.getConfig()),
        reads.read("loopback", loopbackService.getCapabilities()),
        reads.read("macsec", macsecService.getConfig()),
        reads.read("macsec", macsecService.getCapabilities()),
        reads.read("bonding", bondingConfig),
        reads.read("bonding", bondingService.getCapabilities()),
        reads.read("bridge", bridgeConfig),
        reads.read("bridge", bridgeService.getCapabilities()),
        reads.read("pppoe", pppoeService.getConfig()),
        reads.read("pppoe", pppoeService.getCapabilities()),
        reads.read("pseudo-ethernet", pseudoEthernetConfig),
        reads.read("pseudo-ethernet", pseudoEthernetService.getCapabilities()),
        reads.read("sstpc", sstpcService.getConfig()),
        reads.read("sstpc", sstpcService.getCapabilities()),
        reads.read("virtual-ethernet", virtualEthernetConfig),
        reads.read("virtual-ethernet", virtualEthernetService.getCapabilities()),
        reads.read("vpp", vppService.getConfig()),
        reads.read("vpp", vppService.getCapabilities()),
        reads.read("vti", vtiService.getConfig()),
        reads.read("vti", vtiService.getCapabilities()),
        reads.read("wireless", wirelessConfig),
        reads.read("wireless", wirelessService.getCapabilities()),
        reads.read("wwan", wwanConfig),
        reads.read("wwan", wwanService.getCapabilities()),
      ]);
      if (overtaken()) {
        // A load begun later decides what is shown.
        return;
      }
      setInterfaces(configData?.interfaces ?? []);
      setCapabilities(capabilitiesData);
      setWireGuardInterfaces(wgData?.interfaces ?? []);
      setVxlanInterfaces(vxlanData?.interfaces ?? []);
      setVxlanCapabilities(vxlanCapData);
      setTunnelInterfaces(tunnelData?.interfaces ?? []);
      setTunnelCapabilities(tunnelCapData);
      setDummyInterfaces(dummyData?.interfaces ?? []);
      setDummyNetnsNames(dummyData?.netns_names ?? []);
      setDummyCapabilities(dummyCapData);
      setGeneveInterfaces(geneveData?.interfaces ?? []);
      setGeneveCapabilities(geneveCapData);
      setInputInterfaces(inputData?.interfaces ?? []);
      setInputCapabilities(inputCapData);
      setL2tpv3Interfaces(l2tpv3Data?.interfaces ?? []);
      setL2tpv3Capabilities(l2tpv3CapData);
      setLoopbackInterfaces(loopbackData?.interfaces ?? []);
      setLoopbackCapabilities(loopbackCapData);
      setMacsecInterfaces(macsecData?.interfaces ?? []);
      setMacsecCapabilities(macsecCapData);
      setBondingInterfaces(bondingData?.interfaces ?? []);
      setBondingCapabilities(bondingCapData);
      setBridgeInterfaces(bridgeData?.interfaces ?? []);
      setBridgeCapabilities(bridgeCapData);
      setPppoeInterfaces(pppoeData?.interfaces ?? []);
      setPppoeCapabilities(pppoeCapData);
      setPseudoEthernetInterfaces(pseudoEthernetData?.interfaces ?? []);
      setPseudoEthernetCapabilities(pseudoEthernetCapData);
      setSstpcInterfaces(sstpcData?.interfaces ?? []);
      setSstpcCapabilities(sstpcCapData);
      setVirtualEthernetInterfaces(virtualEthernetData?.interfaces ?? []);
      setVirtualEthernetNetnsNames(virtualEthernetData?.netns_names ?? []);
      setVirtualEthernetCapabilities(virtualEthernetCapData);
      setVppCapabilities(vppCapData);
      // Unsupported or refused: nothing of an earlier load is left in the lists.
      const vpp = vppCapData?.supported ? vppData : null;
      setVppBonding(vpp?.bonding ?? []);
      setVppBridge(vpp?.bridge ?? []);
      setVppGre(vpp?.gre ?? []);
      setVppIpip(vpp?.ipip ?? []);
      setVppLoopback(vpp?.loopback ?? []);
      setVppVxlanIfaces(vpp?.vxlan ?? []);
      setVppXconnect(vpp?.xconnect ?? []);
      setVppSettingsInterfaces(vpp?.settings_interfaces ?? []);
      setVppFeatureInterfaces(vpp?.feature_interfaces ?? []);
      setVppPppoeServerInterfaces(vpp?.pppoe_server_interfaces ?? []);
      setVppTunnelSourceAddresses(vpp?.tunnel_source_addresses ?? []);
      setVtiInterfaces(vtiData?.interfaces ?? []);
      setVtiCapabilities(vtiCapData);
      setWirelessInterfaces(wirelessData?.interfaces ?? []);
      setWirelessCapabilities(wirelessCapData);
      setWwanInterfaces(wwanData?.interfaces ?? []);
      setWwanCapabilities(wwanCapData);
      setRefusedTypes(reads.refused);
      // Only now: until a load succeeds, the lists in state are those of an earlier one.
      setError(null);
    } catch (err) {
      if (!overtaken()) {
        setError(answeredMessage(err, t("page.loadFailed")));
      }
    } finally {
      if (!overtaken()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  // Refresh, and the reload after an ethernet, bonding, bridge, pseudo-ethernet, virtual-ethernet, WWAN, wireless, tunnel or VLAN save: re-read the device (a save just
  // changed it), spinning the Refresh icon instead of swapping the page for the spinner.
  const reload = () => {
    setRefreshing(true);
    void loadData(true);
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount; a language switch re-renders via router.refresh()
  }, []);

  useEffect(() => {
    if (error || !interfaces.length) return;
    let cancelled = false;
    const refreshTransceivers = async () => {
      const entries = await Promise.all(interfaces.map(async (iface) => {
        try {
          return [iface.name, await ethernetService.getTransceiver(iface.name)] as const;
        } catch {
          return [iface.name, null] as const;
        }
      }));
      if (!cancelled) setTransceiverStatuses(Object.fromEntries(entries));
    };
    void refreshTransceivers();
    const timer = window.setInterval(refreshTransceivers, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [interfaces, error]);

  // Extract VIF (802.1Q) sub-interfaces
  const allVifs: VLANWithParent[] = interfaces.flatMap((iface) =>
    (iface.vif || []).map((vif) => ({
      ...vif,
      parentInterface: iface.name,
      fullName: `${iface.name}.${vif.vlan_id}`,
    }))
  );

  // Extract VIF-S (QinQ Service) sub-interfaces
  const allVifS: VIFSWithParent[] = interfaces.flatMap((iface) =>
    (iface.vif_s || []).map((vifs) => ({
      ...vifs,
      parentInterface: iface.name,
      fullName: `${iface.name}.${vifs.vlan_id}`,
    }))
  );

  // Extract VIF-C (QinQ Customer) sub-interfaces from within VIF-S
  const allVifC: VIFCWithParent[] = interfaces.flatMap((iface) =>
    (iface.vif_s || []).flatMap((vifs) =>
      (vifs.vif_c || []).map((vifc) => ({
        ...vifc,
        parentInterface: iface.name,
        sVlanId: vifs.vlan_id,
        fullName: `${iface.name}.${vifs.vlan_id}.${vifc.vlan_id}`,
      }))
    )
  );

  const countNestedVlanInterfaces = <T extends {
    vif?: unknown[];
    vif_s?: Array<{ vif_c?: unknown[] }>;
  }>(items: T[]) => items.reduce(
    (total, iface) => total + 1 + (iface.vif?.length ?? 0) +
      (iface.vif_s?.length ?? 0) + (iface.vif_s?.reduce((subTotal, vifS) => subTotal + (vifS.vif_c?.length ?? 0), 0) ?? 0),
    0
  );

  const totalInterfaces = interfaces.length;
  const totalWireGuard = wireGuardInterfaces.length;
  const totalVxlan = vxlanInterfaces.length;
  const totalTunnel = tunnelInterfaces.length;
  const totalDummy = dummyInterfaces.length;
  const totalGeneve = geneveInterfaces.length;
  const totalInput = inputInterfaces.length;
  const totalL2tpv3 = l2tpv3Interfaces.length;
  const totalLoopback = loopbackInterfaces.length;
  const totalMacsec = macsecInterfaces.length;
  const totalBonding = bondingInterfaces.length;
  const totalBridge = countNestedVlanInterfaces(bridgeInterfaces);
  const totalPppoe = pppoeInterfaces.length;
  const totalPseudoEthernet = countNestedVlanInterfaces(pseudoEthernetInterfaces);
  const totalSstpc = sstpcInterfaces.length;
  const totalVirtualEthernet = countNestedVlanInterfaces(virtualEthernetInterfaces);
  const vppRows: VppRows = {
    bonding: vppBonding, bridge: vppBridge, gre: vppGre, ipip: vppIpip,
    loopback: vppLoopback, vxlan: vppVxlanIfaces, xconnect: vppXconnect,
  };
  const totalVpp = ALL_VPP_SUB_TYPES.reduce((sum, st) => sum + vppRows[st].length, 0);
  const totalVti = vtiInterfaces.length;
  const totalWireless = wirelessInterfaces.length;
  const totalWwan = wwanInterfaces.length;

  // Filter interfaces based on search
  const filteredInterfaces = interfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      iface.description?.toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      iface.vrf?.toLowerCase().includes(q) ||
      iface.hw_id?.toLowerCase().includes(q)
    );
  });

  // Generic VLAN filter helper
  const filterVlan = <T extends { fullName: string; parentInterface: string; description?: string | null; addresses?: string[]; vrf?: string | null }>(
    items: T[]
  ): T[] => {
    if (searchQuery === "") return items;
    const q = searchQuery.toLowerCase();
    return items.filter(
      (v) =>
        v.fullName.toLowerCase().includes(q) ||
        v.parentInterface.toLowerCase().includes(q) ||
        v.description?.toLowerCase().includes(q) ||
        v.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
        v.vrf?.toLowerCase().includes(q)
    );
  };

  // Bond-parent VLANs (the ethernet VLAN shape, so the shared modals edit them)
  const bondVifs: VLANWithParent[] = bondingInterfaces.flatMap((iface) =>
    iface.vif.map((vif) => ({
      ...vif,
      parentInterface: iface.name,
      fullName: `${iface.name}.${vif.vlan_id}`,
    }))
  );
  const bondVifS: VIFSWithParent[] = bondingInterfaces.flatMap((iface) =>
    iface.vif_s.map((vifs) => ({
      ...vifs,
      parentInterface: iface.name,
      fullName: `${iface.name}.${vifs.vlan_id}`,
    }))
  );
  const bondVifC: VIFCWithParent[] = bondVifS.flatMap((vifs) =>
    vifs.vif_c.map((vifc) => ({
      ...vifc,
      parentInterface: vifs.parentInterface,
      sVlanId: vifs.vlan_id,
      fullName: `${vifs.parentInterface}.${vifs.vlan_id}.${vifc.vlan_id}`,
    }))
  );
  const totalEthernetVlans = allVifs.length + allVifS.length + allVifC.length;
  const totalBondingVlans = bondVifs.length + bondVifS.length + bondVifC.length;
  const totalVlans = totalEthernetVlans + totalBondingVlans;

  // Active VLAN lists + the modal wiring depend on the selected parent type tab
  const isBondVlan = vlanParent === "bonding";
  const activeVifs = isBondVlan ? bondVifs : allVifs;
  const activeVifS = isBondVlan ? bondVifS : allVifS;
  const activeVifC = isBondVlan ? bondVifC : allVifC;
  // What the VLAN dialogs edit against, per parent type.
  const vlanContext = (parentType: VlanParentType) =>
    parentType === "bonding"
      ? {
          parents: bondingInterfaces.map(bondAsVlanParent),
          capabilities: bondingSubCapabilities(bondingCapabilities),
          service: bondingService,
        }
      : { parents: interfaces, capabilities: ethernetSubCapabilities(capabilities), service: ethernetService };
  const openVlanModal = (level: VlanLevel, existing: VlanRow | null) => {
    setVlanModal({ level, parentType: vlanParent, existing });
    setVlanModalKey((key) => key + 1);
    setVlanModalOpen(true);
  };
  const openDeleteVlan = (target: VlanDeleteTarget) => {
    setDeletingVLAN({ parentType: vlanParent, target });
    setDeleteVlanKey((key) => key + 1);
    setDeleteVlanOpen(true);
  };

  const filteredVifs = filterVlan(activeVifs);
  const filteredVifS = filterVlan(activeVifS);
  const filteredVifC = filterVlan(activeVifC);

  const handleCreateVlan = () => openVlanModal(vlanSubTab, null);

  const vlanTabMessage = {
    vif: "vif",
    "vif-s": "vifS",
    "vif-c": "vifC",
  } as const;

  const vlanSubTabLabel: Record<VlanSubTab, string> = {
    vif: "VLAN",
    "vif-s": "VIF-S",
    "vif-c": "VIF-C",
  };

  // Shared VLAN table renderer
  const renderVlanTable = <T extends VlanRow & { fullName: string; sVlanId?: string }>(items: T[], type: VlanLevel) => {
    if (items.length === 0) {
      return (
        <Card className="border-border">
          <CardContent className="py-12">
            <div className="flex flex-col items-center gap-2">
              <Network className="h-12 w-12 text-muted-foreground/30" />
              <p className="text-muted-foreground">
                {searchQuery
                  ? t(`empty.vlan.noMatch.${vlanTabMessage[type]}`)
                  : t(`empty.vlan.none.${vlanTabMessage[type]}`)}
              </p>
            </div>
          </CardContent>
        </Card>
      );
    }

    return (
      <>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("name")}</TableHead>
                <TableHead>VLAN ID</TableHead>
                <TableHead>{t("table.parent")}</TableHead>
                {type === "vif-c" && <TableHead>S-VLAN</TableHead>}
                <TableHead>{tc("description")}</TableHead>
                <TableHead>{t("table.addresses")}</TableHead>
                <TableHead>VRF</TableHead>
                <TableHead>{tc("status")}</TableHead>
                <TableHead className="w-[80px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.fullName}>
                  <TableCell>
                    <code className="font-semibold font-mono text-foreground">{item.fullName}</code>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="text-xs">
                      {item.vlan_id}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <code className="text-xs font-mono text-muted-foreground">{item.parentInterface}</code>
                  </TableCell>
                  {type === "vif-c" && (
                    <TableCell>
                      <Badge variant="outline" className="text-xs">
                        {item.sVlanId}
                      </Badge>
                    </TableCell>
                  )}
                  <TableCell className="text-muted-foreground max-w-[200px] truncate">
                    {item.description || "—"}
                  </TableCell>
                  <TableCell>
                    {item.addresses && item.addresses.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {item.addresses.slice(0, 2).map((addr, idx) => (
                          <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">
                            {addr}
                          </code>
                        ))}
                        {item.addresses.length > 2 && (
                          <Badge variant="secondary" className="text-xs px-1.5 py-0">
                            +{item.addresses.length - 2}
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {item.vrf ? (
                      <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs">
                        {item.vrf}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {item.disable ? (
                      <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openVlanModal(type, item)}
                        className="h-7 w-7 p-0"
                        disabled={!canWriteVlanParentType || refreshing}
                        aria-label={tc("edit")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          openDeleteVlan({
                            level: type,
                            parentInterface: item.parentInterface,
                            vlanId: item.vlan_id,
                            sVlanId: item.sVlanId,
                            description: item.description,
                            addresses: item.addresses,
                          })
                        }
                        className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                        disabled={!canWriteVlanParentType || refreshing}
                        aria-label={tc("delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-sm text-muted-foreground text-center mt-3">
          {t(`table.showingVlans.${vlanTabMessage[type]}`, { count: items.length })}
        </p>
      </>
    );
  };

  const filteredTunnel = tunnelInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.encapsulation || "").toLowerCase().includes(q) ||
      (iface.remote || "").toLowerCase().includes(q)
    );
  });

  const filteredWireGuard = wireGuardInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      iface.description?.toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q))
    );
  });

  const filteredVxlan = vxlanInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.vni || "").includes(q)
    );
  });

  const filteredDummy = dummyInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.vrf || "").toLowerCase().includes(q)
    );
  });

  const filteredGeneve = geneveInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.remote || "").toLowerCase().includes(q) ||
      (iface.vni || "").includes(q)
    );
  });

  const filteredInput = inputInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.redirect || "").toLowerCase().includes(q)
    );
  });

  const filteredL2tpv3 = l2tpv3Interfaces.filter((iface) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description?.toLowerCase().includes(q) ?? false) ||
      (iface.remote?.toLowerCase().includes(q) ?? false) ||
      iface.addresses.some((a) => a.toLowerCase().includes(q))
    );
  });

  const filteredLoopback = loopbackInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q))
    );
  });

  const filteredMacsec = macsecInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.source_interface || "").toLowerCase().includes(q) ||
      (iface.security?.cipher || "").toLowerCase().includes(q)
    );
  });

  // The mode in effect: the set one, or the device default while the leaf is unset.
  const bondingMode = (iface: BondingInterface) => iface.mode || bondingCapabilities?.defaults.mode || "";
  const filteredBonding = bondingInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      bondingMode(iface).toLowerCase().includes(q) ||
      iface.members?.some((m) => m.toLowerCase().includes(q))
    );
  });

  const filteredBridge = bridgeInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      iface.members?.some((m) => m.name.toLowerCase().includes(q))
    );
  });

  const filteredPppoe = pppoeInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.source_interface || "").toLowerCase().includes(q) ||
      (iface.access_concentrator || "").toLowerCase().includes(q) ||
      (iface.authentication?.username || "").toLowerCase().includes(q)
    );
  });

  // The mode in effect: the set one, or the device default while the leaf is unset.
  const pseudoEthernetMode = (iface: PseudoEthernetInterface) => iface.mode || pseudoEthernetCapabilities?.defaults.mode || "";
  const filteredPseudoEthernet = pseudoEthernetInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.source_interface || "").toLowerCase().includes(q) ||
      iface.addresses?.some((a) => a.toLowerCase().includes(q))
    );
  });

  const filteredSstpc = sstpcInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.server || "").toLowerCase().includes(q) ||
      (iface.vrf || "").toLowerCase().includes(q) ||
      (iface.authentication?.username || "").toLowerCase().includes(q)
    );
  });

  const filteredVirtualEthernet = virtualEthernetInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.peer_name || "").toLowerCase().includes(q) ||
      iface.addresses?.some((a) => a.toLowerCase().includes(q))
    );
  });

  const filteredVti = vtiInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.vrf || "").toLowerCase().includes(q)
    );
  });

  const filteredWireless = wirelessInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.ssid || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.vrf || "").toLowerCase().includes(q)
    );
  });

  const filteredWwan = wwanInterfaces.filter((iface) => {
    if (searchQuery === "") return true;
    const q = searchQuery.toLowerCase();
    return (
      iface.name.toLowerCase().includes(q) ||
      (iface.description || "").toLowerCase().includes(q) ||
      (iface.apn || "").toLowerCase().includes(q) ||
      iface.addresses?.some((addr) => addr.toLowerCase().includes(q)) ||
      (iface.vrf || "").toLowerCase().includes(q)
    );
  });

  const filterVppIface = <T extends { name: string; description: string | null }>(items: T[]): T[] => {
    if (searchQuery === "") return items;
    const q = searchQuery.toLowerCase();
    return items.filter((i) => i.name.toLowerCase().includes(q) || (i.description || "").toLowerCase().includes(q));
  };

  const vppSubTabData = Object.fromEntries(
    ALL_VPP_SUB_TYPES.map((st) => [st, { items: filterVppIface<VppAnyConfig>(vppRows[st]), label: vppSubTypeLabel(st) }]),
  ) as Record<VppSubType, { items: VppAnyConfig[]; label: string }>;

  // A load failed: the lists, totals and capabilities in state are those of an earlier load (or
  // none), so nothing that shows or uses them is rendered until a load succeeds.
  if (error) {
    return (
      <AppLayout>
        <div className="p-6">
          <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-destructive mt-0.5" />
            <div className="flex-1">
              <h3 className="font-semibold text-destructive">{t("page.failedToLoadInterfaces")}</h3>
              <p className="text-sm text-destructive/90 mt-1">{error}</p>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => {
                  setLoading(true);
                  void loadData();
                }}
                className="mt-3"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-2 ${loading ? "animate-spin" : ""}`} />
                {t("page.tryAgain")}
              </Button>
            </div>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex h-full overflow-hidden">
        {/* Left Sidebar - Interface Type Selector */}
        <div className="w-80 border-r border-border bg-card flex flex-col h-full min-h-0">
          <div className="p-6 pb-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">{t("page.title")}</h2>
                {!loading && (
                  <p className="text-sm text-muted-foreground mt-1">
                    {t("page.total", { count: totalInterfaces + totalVlans + totalWireGuard + totalVxlan + totalTunnel + totalDummy + totalGeneve + totalInput + totalL2tpv3 + totalLoopback + totalMacsec + totalBonding + totalBridge + totalPppoe + totalPseudoEthernet + totalSstpc + totalVirtualEthernet + totalVpp + totalVti + totalWireless + totalWwan })}
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                size="icon"
                onClick={reload}
                disabled={loading || refreshing}
                className="h-8 w-8"
                aria-label={tc("refresh")}
              >
                <RefreshCw className={`h-4 w-4 ${loading || refreshing ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          <Separator />

          {/* Interface Type List */}
          <ScrollArea className="flex-1 min-h-0 overflow-hidden px-3">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <LoadingSpinner message="" size="sm" />
              </div>
            ) : (
              <div className="space-y-1 py-3">
                {/* Bonding */}
                {(canRead(FeatureGroup.BONDING) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("bonding")}
                  hidden={refusedTypes.has("bonding")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "bonding"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "bonding" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Link2 className={cn(
                        "h-4 w-4",
                        selectedType === "bonding" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.bonding")}</span>
                        {selectedType === "bonding" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalBonding })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Bridge */}
                {(canRead(FeatureGroup.BRIDGE) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("bridge")}
                  hidden={refusedTypes.has("bridge")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "bridge"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "bridge" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <GitMerge className={cn(
                        "h-4 w-4",
                        selectedType === "bridge" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.bridge")}</span>
                        {selectedType === "bridge" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalBridge })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Dummy */}
                {(canRead(FeatureGroup.DUMMY) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("dummy")}
                  hidden={refusedTypes.has("dummy")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "dummy"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "dummy" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Box className={cn(
                        "h-4 w-4",
                        selectedType === "dummy" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.dummy")}</span>
                        {selectedType === "dummy" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalDummy })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Ethernet */}
                {(canRead(FeatureGroup.ETHERNET) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("ethernet")}
                  hidden={refusedTypes.has("ethernet")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "ethernet"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "ethernet" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Cable className={cn(
                        "h-4 w-4",
                        selectedType === "ethernet" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.ethernet")}</span>
                        {selectedType === "ethernet" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalInterfaces })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* GENEVE */}
                {(canRead(FeatureGroup.GENEVE) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("geneve")}
                  hidden={refusedTypes.has("geneve")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "geneve"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "geneve" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Layers className={cn(
                        "h-4 w-4",
                        selectedType === "geneve" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">GENEVE</span>
                        {selectedType === "geneve" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalGeneve })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Input */}
                {(canRead(FeatureGroup.INPUT_IFACE) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("input")}
                  hidden={refusedTypes.has("input")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "input"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "input" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <ArrowDownToLine className={cn(
                        "h-4 w-4",
                        selectedType === "input" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.input")}</span>
                        {selectedType === "input" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalInput })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* L2TPv3 */}
                {canRead(FeatureGroup.INTERFACES) && (
                <button
                  onClick={() => setSelectedType("l2tpv3")}
                  hidden={refusedTypes.has("l2tpv3")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "l2tpv3"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "l2tpv3" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Cable className={cn(
                        "h-4 w-4",
                        selectedType === "l2tpv3" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">L2TPv3</span>
                        {selectedType === "l2tpv3" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalL2tpv3 })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Loopback */}
                {(canRead(FeatureGroup.LOOPBACK) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("loopback")}
                  hidden={refusedTypes.has("loopback")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "loopback"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "loopback" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Repeat className={cn(
                        "h-4 w-4",
                        selectedType === "loopback" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.loopback")}</span>
                        {selectedType === "loopback" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalLoopback })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* MACsec */}
                {(canRead(FeatureGroup.MACSEC) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("macsec")}
                  hidden={refusedTypes.has("macsec")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "macsec"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "macsec" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Lock className={cn(
                        "h-4 w-4",
                        selectedType === "macsec" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">MACsec</span>
                        {selectedType === "macsec" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalMacsec })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* PPPoE */}
                {(canRead(FeatureGroup.PPPOE) || canRead(FeatureGroup.INTERFACES)) && (
                  <button
                    onClick={() => setSelectedType("pppoe")}
                    hidden={refusedTypes.has("pppoe")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedType === "pppoe"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "pppoe" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Cable className={cn(
                          "h-4 w-4",
                          selectedType === "pppoe" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">PPPoE</span>
                          {selectedType === "pppoe" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t("sidebar.interfaceCount", { count: totalPppoe })}
                        </span>
                      </div>
                    </div>
                  </button>
                )}

                {/* Pseudo-Ethernet */}
                {(canRead(FeatureGroup.PSEUDO_ETHERNET) || canRead(FeatureGroup.INTERFACES)) && (
                  <button
                    onClick={() => setSelectedType("pseudo-ethernet")}
                    hidden={refusedTypes.has("pseudo-ethernet")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedType === "pseudo-ethernet"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "pseudo-ethernet" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Layers className={cn(
                          "h-4 w-4",
                          selectedType === "pseudo-ethernet" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">{t("types.pseudoEthernet")}</span>
                          {selectedType === "pseudo-ethernet" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t("sidebar.interfaceCount", { count: totalPseudoEthernet })}
                        </span>
                      </div>
                    </div>
                  </button>
                )}

                {/* SSTPC */}
                {(canRead(FeatureGroup.SSTPC) || canRead(FeatureGroup.INTERFACES)) && (
                  <button
                    onClick={() => setSelectedType("sstpc")}
                    hidden={refusedTypes.has("sstpc")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedType === "sstpc"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "sstpc" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Lock className={cn(
                          "h-4 w-4",
                          selectedType === "sstpc" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">SSTPC</span>
                          {selectedType === "sstpc" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t("sidebar.interfaceCount", { count: totalSstpc })}
                        </span>
                      </div>
                    </div>
                  </button>
                )}

                {/* Tunnel */}
                {(canRead(FeatureGroup.TUNNEL) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("tunnel")}
                  hidden={refusedTypes.has("tunnel")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "tunnel"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "tunnel" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Waypoints className={cn(
                        "h-4 w-4",
                        selectedType === "tunnel" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.tunnel")}</span>
                        {selectedType === "tunnel" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalTunnel })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Virtual Ethernet */}
                {(canRead(FeatureGroup.VIRTUAL_ETHERNET) || canRead(FeatureGroup.INTERFACES)) && (
                  <button
                    onClick={() => setSelectedType("virtual-ethernet")}
                    hidden={refusedTypes.has("virtual-ethernet")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedType === "virtual-ethernet"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "virtual-ethernet" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <ArrowLeftRight className={cn(
                          "h-4 w-4",
                          selectedType === "virtual-ethernet" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">{t("types.virtualEthernet")}</span>
                          {selectedType === "virtual-ethernet" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t("sidebar.interfaceCount", { count: totalVirtualEthernet })}
                        </span>
                      </div>
                    </div>
                  </button>
                )}

                {/* VLAN: the VLANs of the ethernet and bonding interfaces */}
                {(canRead(FeatureGroup.ETHERNET) || canRead(FeatureGroup.BONDING) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("vlan")}
                  hidden={refusedTypes.has("ethernet") && refusedTypes.has("bonding")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "vlan"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "vlan" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Network className={cn(
                        "h-4 w-4",
                        selectedType === "vlan" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">VLAN</span>
                        {selectedType === "vlan" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.vlanCount", { count: totalVlans })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* VPP — only shown when capabilities confirm VyOS 1.5+ support */}
                {(canRead(FeatureGroup.VPP) || canRead(FeatureGroup.INTERFACES)) && vppCapabilities?.supported && (
                  <button
                    onClick={() => setSelectedType("vpp")}
                    className={cn(
                      "w-full text-left rounded-lg px-3 py-3 transition-all",
                      selectedType === "vpp"
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className={cn(
                        "mt-0.5 rounded-md p-1.5",
                        selectedType === "vpp" ? "bg-primary/10" : "bg-muted"
                      )}>
                        <Boxes className={cn(
                          "h-4 w-4",
                          selectedType === "vpp" ? "text-primary" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-sm text-foreground">VPP</span>
                          {selectedType === "vpp" && (
                            <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {t("sidebar.interfaceCount", { count: totalVpp })}
                        </span>
                      </div>
                    </div>
                  </button>
                )}

                {/* VTI */}
                {(canRead(FeatureGroup.VTI) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("vti")}
                  hidden={refusedTypes.has("vti")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "vti"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "vti" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Lock className={cn(
                        "h-4 w-4",
                        selectedType === "vti" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">VTI</span>
                        {selectedType === "vti" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalVti })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* VXLAN */}
                {(canRead(FeatureGroup.VXLAN) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("vxlan")}
                  hidden={refusedTypes.has("vxlan")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "vxlan"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "vxlan" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Boxes className={cn(
                        "h-4 w-4",
                        selectedType === "vxlan" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">
                          VXLAN
                        </span>
                        {selectedType === "vxlan" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.tunnelCount", { count: totalVxlan })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* WireGuard */}
                {canRead(FeatureGroup.WIREGUARD) && (
                <button
                  onClick={() => setSelectedType("wireguard")}
                  hidden={refusedTypes.has("wireguard")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "wireguard"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "wireguard" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Shield className={cn(
                        "h-4 w-4",
                        selectedType === "wireguard" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">
                          WireGuard
                        </span>
                        {selectedType === "wireguard" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.tunnelCount", { count: totalWireGuard })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* Wireless */}
                {(canRead(FeatureGroup.WIRELESS) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("wireless")}
                  hidden={refusedTypes.has("wireless")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "wireless"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "wireless" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Wifi className={cn(
                        "h-4 w-4",
                        selectedType === "wireless" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">{t("types.wireless")}</span>
                        {selectedType === "wireless" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalWireless })}
                      </span>
                    </div>
                  </div>
                </button>
                )}

                {/* WWAN */}
                {(canRead(FeatureGroup.WWAN) || canRead(FeatureGroup.INTERFACES)) && (
                <button
                  onClick={() => setSelectedType("wwan")}
                  hidden={refusedTypes.has("wwan")}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-3 transition-all",
                    selectedType === "wwan"
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-md p-1.5",
                      selectedType === "wwan" ? "bg-primary/10" : "bg-muted"
                    )}>
                      <Signal className={cn(
                        "h-4 w-4",
                        selectedType === "wwan" ? "text-primary" : "text-muted-foreground"
                      )} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-medium text-sm text-foreground">WWAN</span>
                        {selectedType === "wwan" && (
                          <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("sidebar.interfaceCount", { count: totalWwan })}
                      </span>
                    </div>
                  </div>
                </button>
                )}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <div className="p-6 pb-4 border-b border-border">
            <div className="flex items-start justify-between mb-4">
              <div className="flex-1">
                <h1 className="text-2xl font-bold text-foreground">
                  {selectedType === "ethernet" ? t("titles.ethernet") : selectedType === "vlan" ? t("titles.vlan") : selectedType === "vxlan" ? t("titles.vxlan") : selectedType === "tunnel" ? t("titles.tunnel") : selectedType === "l2tpv3" ? t("titles.l2tpv3") : selectedType === "dummy" ? t("titles.dummy") : selectedType === "geneve" ? t("titles.geneve") : selectedType === "input" ? t("titles.input") : selectedType === "loopback" ? t("titles.loopback") : selectedType === "macsec" ? t("titles.macsec") : selectedType === "bonding" ? t("titles.bonding") : selectedType === "bridge" ? t("titles.bridge") : selectedType === "pppoe" ? t("titles.pppoe") : selectedType === "pseudo-ethernet" ? t("titles.pseudoEthernet") : selectedType === "sstpc" ? t("titles.sstpc") : selectedType === "virtual-ethernet" ? t("titles.virtualEthernet") : selectedType === "vpp" ? t("titles.vpp") : selectedType === "vti" ? t("titles.vti") : selectedType === "wireless" ? t("titles.wireless") : selectedType === "wwan" ? t("titles.wwan") : t("titles.wireguard")}
                </h1>
                <p className="text-sm text-muted-foreground mt-2">
                  {selectedType === "ethernet"
                    ? t("descriptions.ethernet")
                    : selectedType === "vlan"
                      ? t("descriptions.vlan")
                      : selectedType === "vxlan"
                        ? t("descriptions.vxlan")
                        : selectedType === "tunnel"
                          ? t("descriptions.tunnel")
                          : selectedType === "l2tpv3"
                            ? t("descriptions.l2tpv3")
                            : selectedType === "dummy"
                              ? t("descriptions.dummy")
                            : selectedType === "geneve"
                              ? t("descriptions.geneve")
                              : selectedType === "input"
                              ? t("descriptions.input")
                              : selectedType === "loopback"
                              ? t("descriptions.loopback")
                              : selectedType === "macsec"
                              ? t("descriptions.macsec")
                              : selectedType === "bonding"
                              ? t("descriptions.bonding")
                              : selectedType === "bridge"
                              ? t("descriptions.bridge")
                              : selectedType === "pppoe"
                                ? t("descriptions.pppoe")
                                : selectedType === "pseudo-ethernet"
                                  ? t("descriptions.pseudoEthernet")
                                  : selectedType === "sstpc"
                                    ? t("descriptions.sstpc")
                                    : selectedType === "virtual-ethernet"
                                      ? t("descriptions.virtualEthernet")
                                      : selectedType === "vpp"
                                        ? t("descriptions.vpp")
                                        : selectedType === "vti"
                                          ? t("descriptions.vti")
                                          : selectedType === "wireless"
                                            ? t("descriptions.wireless")
                                            : selectedType === "wwan"
                                              ? t("descriptions.wwan")
                                              : t("descriptions.wireguard")}
                </p>
              </div>
              <Button
                className="gap-2"
                onClick={() => {
                  if (selectedType === "vlan") {
                    handleCreateVlan();
                  } else if (selectedType === "wireguard") {
                    window.location.href = "/vpn/wireguard";
                  } else if (selectedType === "vxlan") {
                    openVxlanModal(null);
                  } else if (selectedType === "tunnel") {
                    openTunnelModal(null);
                  } else if (selectedType === "dummy") {
                    openDummyModal(null);
                  } else if (selectedType === "geneve") {
                    openGeneveModal(null);
                  } else if (selectedType === "input") {
                    setIsCreateInputModalOpen(true);
                  } else if (selectedType === "l2tpv3") {
                    openL2tpv3Modal(null);
                  } else if (selectedType === "loopback") {
                    const existingLo = loopbackInterfaces.find((i) => i.name === "lo");
                    if (existingLo) {
                      setEditingLoopback(existingLo);
                    } else {
                      setIsCreateLoopbackModalOpen(true);
                    }
                  } else if (selectedType === "macsec") {
                    openMacsecModal(null);
                  } else if (selectedType === "bonding") {
                    openBondingModal(null);
                  } else if (selectedType === "bridge") {
                    openBridgeModal(null);
                  } else if (selectedType === "pppoe") {
                    openPppoeModal(null);
                  } else if (selectedType === "pseudo-ethernet") {
                    openPseudoEthernetModal(null);
                  } else if (selectedType === "sstpc") {
                    setIsCreateSstpcModalOpen(true);
                  } else if (selectedType === "virtual-ethernet") {
                    openVirtualEthernetModal(null);
                  } else if (selectedType === "vpp") {
                    openVppModal(null);
                  } else if (selectedType === "vti") {
                    openVtiModal(null);
                  } else if (selectedType === "wireless") {
                    openWirelessModal(null);
                  } else if (selectedType === "wwan") {
                    openWwanModal(null);
                  } else {
                    openEthernetModal(null);
                  }
                }}
                disabled={!canWriteSelectedType() || refreshing}
              >
                <Plus className="h-4 w-4" />
                {selectedType === "ethernet"
                  ? t("create.ethernet")
                  : selectedType === "vlan"
                    ? t("create.vlan", { label: vlanSubTabLabel[vlanSubTab] })
                    : selectedType === "vxlan"
                      ? t("create.vxlan")
                      : selectedType === "tunnel"
                        ? t("create.tunnel")
                        : selectedType === "dummy"
                          ? t("create.dummy")
                          : selectedType === "geneve"
                            ? t("create.geneve")
                            : selectedType === "input"
                            ? t("create.input")
                            : selectedType === "l2tpv3"
                            ? t("create.l2tpv3")
                            : selectedType === "loopback"
                            ? t("create.loopback")
                            : selectedType === "macsec"
                            ? t("create.macsec")
                            : selectedType === "bonding"
                            ? t("create.bonding")
                            : selectedType === "bridge"
                            ? t("create.bridge")
                            : selectedType === "pppoe"
                              ? t("create.pppoe")
                              : selectedType === "pseudo-ethernet"
                                ? t("create.pseudoEthernet")
                                : selectedType === "sstpc"
                                  ? t("create.sstpc")
                                  : selectedType === "virtual-ethernet"
                                    ? t("create.virtualEthernet")
                                    : selectedType === "vpp"
                                      ? t("create.vpp")
                                      : selectedType === "vti"
                                        ? t("create.vti")
                                        : selectedType === "wireless"
                                          ? t("create.wireless")
                                          : selectedType === "wwan"
                                            ? t("create.wwan")
                                            : t("create.wireguard")}
              </Button>
            </div>

            {/* VLAN parent-type tabs + sub-tabs */}
            {selectedType === "vlan" && (
              <div className="mb-4 space-y-3">
                <Tabs value={vlanParent} onValueChange={(v) => setVlanParent(v as "ethernet" | "bonding")}>
                  <TabsList>
                    <TabsTrigger value="ethernet" className="gap-1.5">
                      {t("types.ethernet")}
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{totalEthernetVlans}</Badge>
                    </TabsTrigger>
                    <TabsTrigger value="bonding" className="gap-1.5">
                      {t("types.bonding")}
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{totalBondingVlans}</Badge>
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <Tabs value={vlanSubTab} onValueChange={(v) => setVlanSubTab(v as VlanSubTab)}>
                  <TabsList>
                    <TabsTrigger value="vif" className="gap-1.5">
                      802.1Q VLAN
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{activeVifs.length}</Badge>
                    </TabsTrigger>
                    <TabsTrigger value="vif-s" className="gap-1.5">
                      {t("vlan.tabVifS")}
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{activeVifS.length}</Badge>
                    </TabsTrigger>
                    <TabsTrigger value="vif-c" className="gap-1.5">
                      {t("vlan.tabVifC")}
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{activeVifC.length}</Badge>
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            )}

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={
                  selectedType === "ethernet"
                    ? t("search.ethernet")
                    : selectedType === "vlan"
                      ? t("search.vlan")
                      : selectedType === "vxlan"
                        ? t("search.vxlan")
                        : selectedType === "tunnel"
                          ? t("search.tunnel")
                          : selectedType === "dummy"
                            ? t("search.dummy")
                            : selectedType === "geneve"
                              ? t("search.geneve")
                              : selectedType === "input"
                              ? t("search.input")
                              : selectedType === "l2tpv3"
                              ? t("search.l2tpv3")
                              : selectedType === "loopback"
                              ? t("search.loopback")
                              : selectedType === "bonding"
                              ? t("search.bonding")
                              : selectedType === "bridge"
                              ? t("search.bridge")
                              : selectedType === "pppoe"
                                ? t("search.pppoe")
                                : selectedType === "pseudo-ethernet"
                                  ? t("search.pseudoEthernet")
                                  : selectedType === "virtual-ethernet"
                                    ? t("search.virtualEthernet")
                                    : t("search.default")
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>

          {/* Table Content */}
          <div className="flex-1 overflow-auto p-6">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <LoadingSpinner message={t("page.loading")} size="sm" />
              </div>
            ) : selectedType === "ethernet" ? (
              /* Ethernet Table */
              filteredInterfaces.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Cable className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery
                          ? t("empty.ethernet.noMatch")
                          : t("empty.ethernet.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>VRF</TableHead>
                          <TableHead>{t("table.macHwId")}</TableHead>
                          <TableHead>{t("table.vlans")}</TableHead>
                          <TableHead>{t("table.optic")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredInterfaces.map((iface) => {
                          const vlanCount = (iface.vif?.length || 0) + (iface.vif_s?.length || 0) +
                            (iface.vif_s?.reduce((count, serviceVlan) => count + (serviceVlan.vif_c?.length || 0), 0) || 0);
                          const optic = opticSeverity(transceiverStatuses[iface.name]);
                          const opticLabel = opticColumnLabel(optic);
                          const showOpticDiagnostics = opticDiagnosticsAvailable(optic);
                          const openOptic = () => setDiagnosticsInterface(iface.name);
                          return (
                            <TableRow key={iface.name}>
                              <TableCell>
                                <code className="font-semibold font-mono text-foreground">{iface.name}</code>
                              </TableCell>
                              <TableCell>
                                {iface.disable ? (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-muted-foreground max-w-[200px] truncate">
                                {iface.description || "—"}
                              </TableCell>
                              <TableCell>
                                {iface.addresses && iface.addresses.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {iface.addresses.slice(0, 2).map((addr, idx) => (
                                      <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">
                                        {addr}
                                      </code>
                                    ))}
                                    {iface.addresses.length > 2 && (
                                      <Badge variant="secondary" className="text-xs px-1.5 py-0">
                                        +{iface.addresses.length - 2}
                                      </Badge>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {iface.vrf ? (
                                  <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs">
                                    {iface.vrf}
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {iface.hw_id ? (
                                  <code className="text-xs font-mono text-muted-foreground">{iface.hw_id}</code>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {vlanCount > 0 ? (
                                  <Badge variant="secondary" className="text-xs">{vlanCount}</Badge>
                                ) : (
                                  <span className="text-muted-foreground">0</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {!opticLabel ? <span className="text-muted-foreground">-</span> : null}
                                {optic === "none" ? <span className="text-muted-foreground" title={t("optic.noneTitle")}>{t("optic.na")}</span> : null}
                                {optic === "error" ? <Badge variant="outline" className="cursor-pointer" onClick={openOptic} title={t("optic.errorTitle")}>{t("optic.error")}</Badge> : null}
                                {optic === "absent" ? <Badge variant="outline" className="cursor-pointer border-yellow-500/30 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400" onClick={openOptic} title={t("optic.absentTitle")}>{t("optic.warning")}</Badge> : null}
                                {optic === "alarm" ? <Badge variant="destructive" className="cursor-pointer" onClick={openOptic} title={t("optic.alarmTitle")}>{t("optic.alarm")}</Badge> : null}
                                {optic === "warning" ? <Badge variant="outline" className="cursor-pointer border-yellow-500/30 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400" onClick={openOptic} title={t("optic.warningTitle")}>{t("optic.warning")}</Badge> : null}
                                {optic === "ok" ? <Badge variant="outline" className="cursor-pointer border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400" onClick={openOptic} title={t("optic.healthyTitle")}>{t("optic.healthy")}</Badge> : null}
                              </TableCell>
                              <TableCell>
                                <div className="flex gap-1 justify-end">
                                  {showOpticDiagnostics ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={openOptic}
                                      className="h-7 w-7 p-0"
                                      disabled={!canRead(FeatureGroup.ETHERNET) && !canRead(FeatureGroup.INTERFACES)}
                                      title={t("actions.viewDiagnostics")}
                                      aria-label={t("actions.viewDiagnostics")}
                                    >
                                      <Signal className="h-3.5 w-3.5" />
                                    </Button>
                                  ) : null}
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => openEthernetModal(iface)}
                                    className="h-7 w-7 p-0"
                                    disabled={(!canWrite(FeatureGroup.ETHERNET) && !canWrite(FeatureGroup.INTERFACES)) || refreshing}
                                    aria-label={tc("edit")}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => openDeleteEthernet(iface)}
                                    className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                                    disabled={(!canWrite(FeatureGroup.ETHERNET) && !canWrite(FeatureGroup.INTERFACES)) || refreshing}
                                    aria-label={tc("delete")}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredInterfaces.length, total: totalInterfaces })}
                  </p>
                </>
              )
            ) : selectedType === "vlan" ? (
              /* VLAN Tables - based on sub-tab */
              <>
                {vlanSubTab === "vif" && renderVlanTable(filteredVifs, "vif")}
                {vlanSubTab === "vif-s" && renderVlanTable(filteredVifS, "vif-s")}
                {vlanSubTab === "vif-c" && renderVlanTable(filteredVifC, "vif-c")}
              </>
            ) : selectedType === "vxlan" ? (
              /* VXLAN Table */
              filteredVxlan.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Boxes className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.vxlan.noMatch") : t("empty.vxlan.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>VNI</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.source")}</TableHead>
                          <TableHead>{t("table.remotes")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVxlan.map((vx) => (
                          <TableRow key={vx.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{vx.name}</code></TableCell>
                            <TableCell className="font-mono text-sm">{vx.vni || "—"}</TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{vx.description || "—"}</TableCell>
                            <TableCell>
                              {vx.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {vx.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {vx.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{vx.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-sm">{vx.source_address || vx.source_interface || "—"}</TableCell>
                            <TableCell>
                              {vx.remotes.length > 0 ? (
                                <Badge variant="secondary" className="text-xs">{vx.remotes.length}</Badge>
                              ) : vx.group ? (
                                <span className="text-xs text-muted-foreground">{vx.group}</span>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {vx.disabled ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {canWrite(FeatureGroup.VXLAN) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openVxlanModal(vx)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteVxlan(vx)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingTunnels", { shown: filteredVxlan.length, total: totalVxlan })}
                  </p>
                </>
              )
            ) : selectedType === "tunnel" ? (
              /* Tunnel Table */
              filteredTunnel.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Waypoints className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.tunnel.noMatch") : t("empty.tunnel.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.encapsulation")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.source")}</TableHead>
                          <TableHead>{t("table.remote")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredTunnel.map((tun) => (
                          <TableRow key={tun.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{tun.name}</code></TableCell>
                            <TableCell>
                              {tun.encapsulation ? (
                                <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/20 text-xs">
                                  {tun.encapsulation}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{tun.description || "—"}</TableCell>
                            <TableCell>
                              {tun.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {tun.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {tun.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{tun.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-sm">{tun.source_address || tun.source_interface || "—"}</TableCell>
                            <TableCell className="text-sm">{tun.remote || "—"}</TableCell>
                            <TableCell>
                              {tun.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.TUNNEL) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openTunnelModal(tun)} aria-label={tc("edit")} disabled={refreshing}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteTunnel(tun)} aria-label={tc("delete")} disabled={refreshing}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredTunnel.length, total: totalTunnel })}
                  </p>
                </>
              )
            ) : selectedType === "dummy" ? (
              /* Dummy Table */
              filteredDummy.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Box className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.dummy.noMatch") : t("empty.dummy.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>MTU</TableHead>
                          <TableHead>VRF</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredDummy.map((dum) => (
                          <TableRow key={dum.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{dum.name}</code></TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{dum.description || "—"}</TableCell>
                            <TableCell>
                              {dum.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {dum.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {dum.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{dum.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-sm">{dum.mtu || "—"}</TableCell>
                            <TableCell>
                              {dum.vrf ? (
                                <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs">
                                  {dum.vrf}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {dum.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.DUMMY) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openDummyModal(dum)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteDummy(dum)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredDummy.length, total: totalDummy })}
                  </p>
                </>
              )
            ) : selectedType === "geneve" ? (
              /* GENEVE Table */
              filteredGeneve.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Layers className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.geneve.noMatch") : t("empty.geneve.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.remote")}</TableHead>
                          <TableHead>VNI</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredGeneve.map((gnv) => (
                          <TableRow key={gnv.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{gnv.name}</code></TableCell>
                            <TableCell className="text-sm">{gnv.remote || "—"}</TableCell>
                            <TableCell className="font-mono text-sm">{gnv.vni || "—"}</TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{gnv.description || "—"}</TableCell>
                            <TableCell>
                              {gnv.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {gnv.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {gnv.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{gnv.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {gnv.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.GENEVE) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openGeneveModal(gnv)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteGeneve(gnv)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredGeneve.length, total: totalGeneve })}
                  </p>
                </>
              )
            ) : selectedType === "l2tpv3" ? (
              /* L2TPv3 Table */
              filteredL2tpv3.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Cable className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.l2tpv3.noMatch") : t("empty.l2tpv3.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.remote")}</TableHead>
                          <TableHead>{t("table.tunnelId")}</TableHead>
                          <TableHead>{t("table.sessionId")}</TableHead>
                          <TableHead>{t("table.encapsulation")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredL2tpv3.map((iface) => (
                          <TableRow key={iface.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{iface.name}</code></TableCell>
                            <TableCell className="text-muted-foreground">{iface.remote || "—"}</TableCell>
                            <TableCell className="text-muted-foreground">{iface.tunnel_id || "—"}</TableCell>
                            <TableCell className="text-muted-foreground">{iface.session_id || "—"}</TableCell>
                            <TableCell>
                              {iface.encapsulation ? (
                                <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.encapsulation}</code>
                              ) : <span className="text-muted-foreground">{l2tpv3Capabilities?.defaults?.encapsulation || "—"}</span>}
                            </TableCell>
                            <TableCell>
                              {iface.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {canWrite(FeatureGroup.INTERFACES) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openL2tpv3Modal(iface)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteL2tpv3(iface)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredL2tpv3.length, total: totalL2tpv3 })}
                  </p>
                </>
              )
            ) : selectedType === "input" ? (
              /* Input Table */
              filteredInput.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <ArrowDownToLine className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.input.noMatch") : t("empty.input.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.redirect")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredInput.map((ifb) => (
                          <TableRow key={ifb.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{ifb.name}</code></TableCell>
                            <TableCell className="text-muted-foreground max-w-[200px] truncate">{ifb.description || "—"}</TableCell>
                            <TableCell>
                              {ifb.redirect ? (
                                <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{ifb.redirect}</code>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {ifb.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.INPUT_IFACE) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditingInput(ifb)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeletingInput(ifb)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredInput.length, total: totalInput })}
                  </p>
                </>
              )
            ) : selectedType === "loopback" ? (
              /* Loopback Table */
              filteredLoopback.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Repeat className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.loopback.noMatch") : t("empty.loopback.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.sourceValidation")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredLoopback.map((lo) => (
                          <TableRow key={lo.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{lo.name}</code></TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{lo.description || "\u2014"}</TableCell>
                            <TableCell>
                              {lo.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {lo.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {lo.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{lo.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">{"\u2014"}</span>}
                            </TableCell>
                            <TableCell>
                              {lo.ip_source_validation ? (
                                <Badge variant="outline" className="text-xs">{lo.ip_source_validation}</Badge>
                              ) : <span className="text-muted-foreground">{"\u2014"}</span>}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.LOOPBACK) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditingLoopback(lo)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeletingLoopback(lo)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredLoopback.length, total: totalLoopback })}
                  </p>
                </>
              )
            ) : selectedType === "macsec" ? (
              /* MACsec Table */
              filteredMacsec.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Lock className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.macsec.noMatch") : t("empty.macsec.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.source")}</TableHead>
                          <TableHead>{t("table.cipher")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.securityMode")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredMacsec.map((iface) => {
                          const securityMode = iface.security?.static ? "Static" : iface.security?.mka ? "MKA" : null;
                          return (
                            <TableRow key={iface.name} className="group">
                              <TableCell><code className="font-semibold font-mono text-foreground">{iface.name}</code></TableCell>
                              <TableCell>
                                {iface.source_interface ? (
                                  <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.source_interface}</code>
                                ) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell>
                                {iface.security?.cipher ? (
                                  <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/20 text-xs">
                                    {iface.security.cipher}
                                  </Badge>
                                ) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell>
                                {iface.addresses?.length ? (
                                  <div className="flex flex-wrap gap-1">
                                    {iface.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                    {iface.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{iface.addresses.length - 2}</Badge>}
                                  </div>
                                ) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell>
                                {securityMode ? (
                                  <Badge variant="outline" className={securityMode === "MKA" ? "bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs" : "bg-orange-500/10 text-orange-500 border-orange-500/20 text-xs"}>
                                    {securityMode === "Static" ? t("macsec.static") : securityMode}
                                  </Badge>
                                ) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell>
                                {iface.disabled ? (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {(canWrite(FeatureGroup.MACSEC) || canWrite(FeatureGroup.INTERFACES)) && (
                                    <>
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openMacsecModal(iface)} aria-label={tc("edit")}>
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => { setDeletingMacsec(iface); setDeleteMacsecKey((key) => key + 1); setDeleteMacsecOpen(true); }} aria-label={tc("delete")}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredMacsec.length, total: totalMacsec })}
                  </p>
                </>
              )
            ) : selectedType === "pppoe" ? (
              /* PPPoE Table */
              filteredPppoe.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Cable className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.pppoe.noMatch") : t("empty.pppoe.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.source")}</TableHead>
                          <TableHead>{t("table.acService")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPppoe.map((iface) => (
                          <TableRow key={iface.name} className="group">
                            <TableCell>
                              <code className="font-semibold font-mono text-foreground">{iface.name}</code>
                            </TableCell>
                            <TableCell>
                              {iface.source_interface ? (
                                <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.source_interface}</code>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">
                              {iface.access_concentrator && (
                                <span>{iface.access_concentrator}</span>
                              )}
                              {iface.access_concentrator && iface.service_name && (
                                <span className="mx-1 text-muted-foreground/50">/</span>
                              )}
                              {iface.service_name && (
                                <span>{iface.service_name}</span>
                              )}
                              {!iface.access_concentrator && !iface.service_name && "—"}
                            </TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">
                              {iface.description || "—"}
                            </TableCell>
                            <TableCell>
                              {iface.disabled ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.PPPOE) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openPppoeModal(iface)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeletePppoe(iface)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredPppoe.length, total: totalPppoe })}
                  </p>
                </>
              )
            ) : selectedType === "pseudo-ethernet" ? (
              /* Pseudo-Ethernet Table */
              filteredPseudoEthernet.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Layers className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.pseudoEthernet.noMatch") : t("empty.pseudoEthernet.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.sourceInterface")}</TableHead>
                          <TableHead>{t("table.mode")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPseudoEthernet.map((iface) => (
                          <TableRow key={iface.name} className="group">
                            <TableCell>
                              <code className="font-semibold font-mono text-foreground">{iface.name}</code>
                            </TableCell>
                            <TableCell>
                              {iface.source_interface ? (
                                <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.source_interface}</code>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {pseudoEthernetMode(iface) ? (
                                <Badge variant="outline" className={
                                  pseudoEthernetMode(iface) === "private" ? "bg-muted/50 text-muted-foreground border-muted-foreground/20 text-xs" :
                                  pseudoEthernetMode(iface) === "vepa" ? "bg-blue-500/10 text-blue-500 border-blue-500/20 text-xs" :
                                  pseudoEthernetMode(iface) === "bridge" ? "bg-green-500/10 text-green-500 border-green-500/20 text-xs" :
                                  "bg-orange-500/10 text-orange-500 border-orange-500/20 text-xs"
                                }>
                                  {pseudoEthernetMode(iface)}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {iface.addresses.slice(0, 2).map((addr, idx) => (
                                    <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>
                                  ))}
                                  {iface.addresses.length > 2 && (
                                    <Badge variant="secondary" className="text-xs px-1.5 py-0">+{iface.addresses.length - 2}</Badge>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">
                              {iface.description || "—"}
                            </TableCell>
                            <TableCell>
                              {iface.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.PSEUDO_ETHERNET) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openPseudoEthernetModal(iface)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeletePseudoEthernet(iface)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredPseudoEthernet.length, total: pseudoEthernetInterfaces.length })}
                  </p>
                </>
              )
            ) : selectedType === "sstpc" ? (
              /* SSTPC Table */
              filteredSstpc.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Lock className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.sstpc.noMatch") : t("empty.sstpc.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.server")}</TableHead>
                          <TableHead>{t("table.port")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredSstpc.map((iface) => (
                          <TableRow key={iface.name} className="group">
                            <TableCell>
                              <code className="font-semibold font-mono text-foreground">{iface.name}</code>
                            </TableCell>
                            <TableCell>
                              {iface.server ? (
                                <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.server}</code>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">
                              {iface.port || "443"}
                            </TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">
                              {iface.description || "—"}
                            </TableCell>
                            <TableCell>
                              {iface.disabled ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.SSTPC) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditingSstpc(iface)} aria-label={tc("edit")}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeletingSstpc(iface)} aria-label={tc("delete")}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredSstpc.length, total: totalSstpc })}
                  </p>
                </>
              )
            ) : selectedType === "virtual-ethernet" ? (
              /* Virtual Ethernet Table */
              filteredVirtualEthernet.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <ArrowLeftRight className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.virtualEthernet.noMatch") : t("empty.virtualEthernet.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.peer")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.namespace")}</TableHead>
                          <TableHead>{t("table.subInterfaces")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVirtualEthernet.map((iface) => {
                          const subIfaceCount = iface.vif.length + iface.vif_s.reduce((count, vifS) => count + 1 + vifS.vif_c.length, 0);
                          return (
                            <TableRow key={iface.name} className="group">
                              <TableCell>
                                <code className="font-semibold font-mono text-foreground">{iface.name}</code>
                              </TableCell>
                              <TableCell>
                                {iface.peer_name ? (
                                  <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.peer_name}</code>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {iface.addresses?.length ? (
                                  <div className="flex flex-wrap gap-1">
                                    {iface.addresses.slice(0, 2).map((addr, idx) => (
                                      <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>
                                    ))}
                                    {iface.addresses.length > 2 && (
                                      <Badge variant="secondary" className="text-xs px-1.5 py-0">+{iface.addresses.length - 2}</Badge>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {iface.netns ? (
                                  <code className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{iface.netns}</code>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {subIfaceCount > 0 ? (
                                  <Badge variant="secondary" className="text-xs">{subIfaceCount}</Badge>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-muted-foreground max-w-[180px] truncate">
                                {iface.description || "—"}
                              </TableCell>
                              <TableCell>
                                {iface.disable ? (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {(canWrite(FeatureGroup.VIRTUAL_ETHERNET) || canWrite(FeatureGroup.INTERFACES)) && (
                                    <>
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openVirtualEthernetModal(iface)} aria-label={tc("edit")} disabled={refreshing}>
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteVirtualEthernet(iface)} aria-label={tc("delete")} disabled={refreshing}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredVirtualEthernet.length, total: virtualEthernetInterfaces.length })}
                  </p>
                </>
              )
            ) : selectedType === "vpp" ? (
              /* VPP Interfaces */
              <>
                {/* VPP sub-type tab bar */}
                <div className="mb-4">
                  <Tabs value={vppSubTab} onValueChange={(v) => setVppSubTab(v as VppSubType)}>
                    <TabsList>
                      {ALL_VPP_SUB_TYPES.map((st) => {
                        return (
                          <TabsTrigger key={st} value={st} className="gap-1.5">
                            {vppSubTypeLabel(st)}
                            <Badge variant="secondary" className="text-xs px-1.5 py-0 ml-1">{vppRows[st].length}</Badge>
                          </TabsTrigger>
                        );
                      })}
                    </TabsList>
                  </Tabs>
                </div>
                {(() => {
                  const { items } = vppSubTabData[vppSubTab];
                  if (items.length === 0) {
                    return (
                      <Card className="border-border">
                        <CardContent className="py-12">
                          <div className="flex flex-col items-center gap-2">
                            <Boxes className="h-12 w-12 text-muted-foreground/30" />
                            <p className="text-muted-foreground">
                              {searchQuery ? t("empty.vpp.noMatch", { label: vppSubTabData[vppSubTab].label }) : t("empty.vpp.none", { label: vppSubTabData[vppSubTab].label })}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  }
                  return (
                    <>
                      <div className="rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{tc("name")}</TableHead>
                              {vppSubTab === "bonding" && <><TableHead>{t("table.mode")}</TableHead><TableHead>{t("table.hashPolicy")}</TableHead><TableHead>MAC</TableHead></>}
                              {vppSubTab === "bridge" && <TableHead>{t("table.members")}</TableHead>}
                              {(vppSubTab === "gre" || vppSubTab === "ipip" || vppSubTab === "vxlan") && <><TableHead>{t("table.remote")}</TableHead><TableHead>{t("table.source")}</TableHead></>}
                              {vppSubTab === "gre" && <><TableHead>{t("table.tunnelType")}</TableHead><TableHead>{t("table.key")}</TableHead></>}
                              {vppSubTab === "vxlan" && <TableHead>VNI</TableHead>}
                              {(vppSubTab === "bonding" || vppSubTab === "gre" || vppSubTab === "ipip" || vppSubTab === "loopback" || vppSubTab === "vxlan") && <TableHead>{t("table.addresses")}</TableHead>}
                              {vppSubTab === "xconnect" && <TableHead>{t("table.members")}</TableHead>}
                              {(vppSubTab === "bonding" || vppSubTab === "gre" || vppSubTab === "ipip" || vppSubTab === "loopback" || vppSubTab === "vxlan") && <TableHead>MTU</TableHead>}
                              <TableHead>{tc("description")}</TableHead>
                              {vppSubTab !== "bridge" && <TableHead>{tc("status")}</TableHead>}
                              <TableHead className="w-[80px]"></TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {items.map((iface) => {
                              const subType = vppSubTab;
                              const hasDisabled = "disabled" in iface;
                              const isDisabled = hasDisabled && (iface as { disabled: boolean }).disabled;
                              const hasAddresses = "addresses" in iface;
                              const hasMtu = "mtu" in iface;
                              return (
                                <TableRow key={iface.name} className="group">
                                  <TableCell><code className="font-semibold font-mono text-foreground">{iface.name}</code></TableCell>
                                  {vppSubTab === "bonding" && (() => {
                                    const b = iface as VppBondingConfig;
                                    return (
                                      <>
                                        <TableCell>{b.mode ? <Badge variant="secondary" className="text-xs">{b.mode}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                                        <TableCell>{b.hash_policy ? <Badge variant="outline" className="text-xs">{b.hash_policy}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                                        <TableCell>{b.mac ? <code className="text-xs font-mono">{b.mac}</code> : <span className="text-muted-foreground">—</span>}</TableCell>
                                      </>
                                    );
                                  })()}
                                  {vppSubTab === "bridge" && (() => {
                                    const b = iface as VppBridgeConfig;
                                    const bviCount = b.members.filter((m) => m.bvi).length;
                                    return (
                                      <TableCell>
                                        {b.members.length > 0 ? (
                                          <span className="text-sm">{t("vpp.bridgeMembers", { count: b.members.length, bvi: bviCount })}</span>
                                        ) : <span className="text-muted-foreground">—</span>}
                                      </TableCell>
                                    );
                                  })()}
                                  {(vppSubTab === "gre" || vppSubTab === "ipip" || vppSubTab === "vxlan") && (() => {
                                    const t = iface as VppGreConfig | VppIpipConfig | VppVxlanConfig;
                                    return (
                                      <>
                                        <TableCell>{t.remote ? <code className="text-xs font-mono">{t.remote}</code> : <span className="text-muted-foreground">—</span>}</TableCell>
                                        <TableCell>{t.source_address ? <code className="text-xs font-mono">{t.source_address}</code> : <span className="text-muted-foreground">—</span>}</TableCell>
                                      </>
                                    );
                                  })()}
                                  {vppSubTab === "gre" && (() => {
                                    const g = iface as VppGreConfig;
                                    return (
                                      <>
                                        <TableCell>{g.tunnel_type ? <Badge variant="outline" className="text-xs">{g.tunnel_type}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                                        <TableCell>{g.key ?? <span className="text-muted-foreground">—</span>}</TableCell>
                                      </>
                                    );
                                  })()}
                                  {vppSubTab === "vxlan" && (() => {
                                    const v = iface as VppVxlanConfig;
                                    return <TableCell>{v.vni ? <Badge variant="secondary" className="text-xs">{v.vni}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>;
                                  })()}
                                  {hasAddresses && vppSubTab !== "bridge" && vppSubTab !== "xconnect" && (() => {
                                    const addrs = (iface as { addresses: string[] }).addresses;
                                    return (
                                      <TableCell>
                                        {addrs.length > 0 ? (
                                          <div className="flex flex-wrap gap-1">
                                            {addrs.slice(0, 2).map((a, i) => (
                                              <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{a}</code>
                                            ))}
                                            {addrs.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{addrs.length - 2}</Badge>}
                                          </div>
                                        ) : <span className="text-muted-foreground">—</span>}
                                      </TableCell>
                                    );
                                  })()}
                                  {vppSubTab === "xconnect" && (() => {
                                    const x = iface as VppXconnectConfig;
                                    return (
                                      <TableCell>
                                        {x.members.length > 0 ? (
                                          <div className="flex flex-wrap gap-1">
                                            {x.members.map((m) => <code key={m} className="text-xs font-mono px-1 py-0.5 rounded bg-accent">{m}</code>)}
                                          </div>
                                        ) : <span className="text-muted-foreground">—</span>}
                                      </TableCell>
                                    );
                                  })()}
                                  {hasMtu && vppSubTab !== "bridge" && (
                                    <TableCell className="text-sm text-muted-foreground">
                                      {(iface as { mtu: string | null }).mtu ?? "—"}
                                    </TableCell>
                                  )}
                                  <TableCell className="text-muted-foreground max-w-[160px] truncate">{iface.description || "—"}</TableCell>
                                  {vppSubTab !== "bridge" && (
                                    <TableCell>
                                      {isDisabled ? (
                                        <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                      ) : (
                                        <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                      )}
                                    </TableCell>
                                  )}
                                  <TableCell>
                                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      {(canWrite(FeatureGroup.VPP) || canWrite(FeatureGroup.INTERFACES)) && (
                                        <>
                                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openVppModal({ data: iface, subType })} aria-label={tc("edit")}>
                                            <Pencil className="h-3.5 w-3.5" />
                                          </Button>
                                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteVpp({ name: iface.name, subType })} aria-label={tc("delete")}>
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </Button>
                                        </>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                      <p className="text-sm text-muted-foreground text-center mt-3">
                        {t("table.showingVpp", { shown: items.length, total: vppRows[vppSubTab].length })}
                      </p>
                    </>
                  );
                })()}
              </>
            ) : selectedType === "bonding" ? (
              /* Bonding Table */
              filteredBonding.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Link2 className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.bonding.noMatch") : t("empty.bonding.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.mode")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.members")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredBonding.map((bond) => (
                          <TableRow key={bond.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{bond.name}</code></TableCell>
                            <TableCell>
                              {bondingMode(bond) ? (
                                <Badge variant="outline" className="bg-orange-500/10 text-orange-500 border-orange-500/20 text-xs">
                                  {bondingMode(bond)}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{bond.description || "—"}</TableCell>
                            <TableCell>
                              {bond.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {bond.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {bond.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{bond.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {bond.members?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {bond.members.slice(0, 3).map((m, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{m}</code>)}
                                  {bond.members.length > 3 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{bond.members.length - 3}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {bond.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.BONDING) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openBondingModal(bond)} aria-label={tc("edit")} disabled={refreshing}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteBonding(bond)} aria-label={tc("delete")} disabled={refreshing}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredBonding.length, total: totalBonding })}
                  </p>
                </>
              )
            ) : selectedType === "bridge" ? (
              /* Bridge Table */
              filteredBridge.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <GitMerge className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.bridge.noMatch") : t("empty.bridge.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8"></TableHead>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>STP</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{t("table.members")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredBridge.map((br) => {
                          const isExpanded = expandedBridges.has(br.name);
                          const vifCount = br.vif.length;
                          return (
                            <Fragment key={br.name}>
                              <TableRow className="group">
                                <TableCell className="pr-0 pl-3">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={() => toggleBridgeExpand(br.name)}
                                    aria-label={t("actions.showVlans", { name: br.name })}
                                    aria-expanded={isExpanded}
                                  >
                                    <ChevronDown className={cn("h-3.5 w-3.5 transition-transform text-muted-foreground", isExpanded ? "rotate-0" : "-rotate-90")} />
                                  </Button>
                                </TableCell>
                                <TableCell>
                                  <div className="flex items-center gap-2">
                                    <code className="font-semibold font-mono text-foreground">{br.name}</code>
                                    {vifCount > 0 && (
                                      <Badge variant="secondary" className="text-xs px-1.5 py-0 cursor-pointer" onClick={() => toggleBridgeExpand(br.name)}>
                                        {t("bridge.vifCount", { count: vifCount })}
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className={cn("text-xs", br.stp ? "bg-green-500/10 text-green-500 border-green-500/20" : "bg-muted text-muted-foreground")}>
                                    {br.stp ? tc("enabled") : tc("disabled")}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-muted-foreground max-w-[180px] truncate">{br.description || "\u2014"}</TableCell>
                                <TableCell>
                                  {br.addresses?.length ? (
                                    <div className="flex flex-wrap gap-1">
                                      {br.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                      {br.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{br.addresses.length - 2}</Badge>}
                                    </div>
                                  ) : <span className="text-muted-foreground">{"\u2014"}</span>}
                                </TableCell>
                                <TableCell>
                                  {br.members?.length ? (
                                    <div className="flex flex-wrap gap-1">
                                      {br.members.slice(0, 3).map((m, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{m.name}</code>)}
                                      {br.members.length > 3 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{br.members.length - 3}</Badge>}
                                    </div>
                                  ) : <span className="text-muted-foreground">{"\u2014"}</span>}
                                </TableCell>
                                <TableCell>
                                  {br.disable ? (
                                    <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                  ) : (
                                    <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                  )}
                                </TableCell>
                                <TableCell>
                                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    {(canWrite(FeatureGroup.BRIDGE) || canWrite(FeatureGroup.INTERFACES)) && (
                                      <>
                                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openBridgeModal(br)} aria-label={tc("edit")} disabled={refreshing}>
                                          <Pencil className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteBridge(br)} aria-label={tc("delete")} disabled={refreshing}>
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                              {isExpanded && (
                                <TableRow className="hover:bg-transparent">
                                  <TableCell colSpan={8} className="p-0">
                                    <div className="mx-4 mb-3 mt-1 rounded-lg border bg-muted/30">
                                      <div className="flex items-center justify-between px-4 py-2 border-b">
                                        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("bridge.vifSubInterfaces", { count: vifCount })}</span>
                                        {(canWrite(FeatureGroup.BRIDGE) || canWrite(FeatureGroup.INTERFACES)) && (
                                          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openBridgeVif(br, null)} disabled={refreshing || !br.enable_vlan}>
                                            <Plus className="h-3 w-3 mr-1" /> {t("bridge.addVif")}
                                          </Button>
                                        )}
                                      </div>
                                      {vifCount > 0 ? (
                                        <Table>
                                          <TableHeader>
                                            <TableRow className="hover:bg-transparent">
                                              <TableHead className="h-8 text-xs pl-4">{t("table.subInterface")}</TableHead>
                                              <TableHead className="h-8 text-xs">{t("table.addresses")}</TableHead>
                                              <TableHead className="h-8 text-xs">{tc("description")}</TableHead>
                                              <TableHead className="h-8 text-xs">MTU</TableHead>
                                              <TableHead className="h-8 text-xs">{tc("status")}</TableHead>
                                              <TableHead className="h-8 w-[70px]"></TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {br.vif.map((vif) => (
                                              <TableRow key={vif.vlan_id} className="group/vif hover:bg-muted/50">
                                                <TableCell className="py-2 pl-4">
                                                  <code className="font-mono text-sm font-medium">{br.name}.{vif.vlan_id}</code>
                                                </TableCell>
                                                <TableCell className="py-2">
                                                  {vif.addresses.length ? (
                                                    <div className="flex flex-wrap gap-1">
                                                      {vif.addresses.map((addr, i) => (
                                                        <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>
                                                      ))}
                                                    </div>
                                                  ) : <span className="text-muted-foreground text-xs">{"\u2014"}</span>}
                                                </TableCell>
                                                <TableCell className="py-2 text-muted-foreground text-sm">{vif.description || "\u2014"}</TableCell>
                                                <TableCell className="py-2 text-sm font-mono text-muted-foreground">{vif.mtu || "\u2014"}</TableCell>
                                                <TableCell className="py-2">
                                                  {vif.disable ? (
                                                    <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                                  ) : (
                                                    <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                                  )}
                                                </TableCell>
                                                <TableCell className="py-2 pr-3">
                                                  <div className="flex gap-1 opacity-0 group-hover/vif:opacity-100 transition-opacity justify-end">
                                                    {(canWrite(FeatureGroup.BRIDGE) || canWrite(FeatureGroup.INTERFACES)) && (
                                                      <>
                                                        <Button
                                                          variant="ghost"
                                                          size="icon"
                                                          className="h-6 w-6"
                                                          onClick={() => openBridgeVif(br, { ...vif, parentInterface: br.name })}
                                                          aria-label={tc("edit")}
                                                          disabled={refreshing}
                                                        >
                                                          <Pencil className="h-3 w-3" />
                                                        </Button>
                                                        <Button
                                                          variant="ghost"
                                                          size="icon"
                                                          className="h-6 w-6 text-destructive"
                                                          onClick={() =>
                                                            openDeleteBridgeVif({
                                                              level: "vif",
                                                              parentInterface: br.name,
                                                              vlanId: vif.vlan_id,
                                                              description: vif.description,
                                                              addresses: vif.addresses,
                                                            })
                                                          }
                                                          aria-label={tc("delete")}
                                                          disabled={refreshing}
                                                        >
                                                          <Trash2 className="h-3 w-3" />
                                                        </Button>
                                                      </>
                                                    )}
                                                  </div>
                                                </TableCell>
                                              </TableRow>
                                            ))}
                                          </TableBody>
                                        </Table>
                                      ) : (
                                        <p className="text-sm text-muted-foreground px-4 py-3">
                                          {br.enable_vlan ? t("bridge.noVifs") : tBridge("vifNeedsVlanAware", { name: br.name })}
                                        </p>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              )}
                            </Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredBridge.length, total: totalBridge })}
                  </p>
                </>
              )
            ) : selectedType === "vti" ? (
              /* VTI Table */
              filteredVti.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Lock className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.vti.noMatch") : t("empty.vti.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{tc("description")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>MTU</TableHead>
                          <TableHead>VRF</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVti.map((vti) => (
                          <TableRow key={vti.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{vti.name}</code></TableCell>
                            <TableCell className="text-muted-foreground max-w-[180px] truncate">{vti.description || "—"}</TableCell>
                            <TableCell>
                              {vti.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {vti.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {vti.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{vti.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-sm">{vti.mtu || "—"}</TableCell>
                            <TableCell>
                              {vti.vrf ? (
                                <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs">
                                  {vti.vrf}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {vti.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.VTI) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openVtiModal(vti)} aria-label={tc("edit")} disabled={refreshing}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteVti(vti)} aria-label={tc("delete")} disabled={refreshing}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredVti.length, total: totalVti })}
                  </p>
                </>
              )
            ) : selectedType === "wireless" ? (
              /* Wireless Table */
              filteredWireless.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Wifi className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.wireless.noMatch") : t("empty.wireless.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>{t("table.type")}</TableHead>
                          <TableHead>{t("table.mode")}</TableHead>
                          <TableHead>SSID</TableHead>
                          <TableHead>{t("table.channel")}</TableHead>
                          <TableHead>{t("table.security")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredWireless.map((iface) => {
                          // The WPA mode and the type are shown as the CLI takes them; unset, as the device default.
                          const wpaMode = iface.security.wpa.configured
                            ? iface.security.wpa.mode || wirelessCapabilities?.defaults.wpa_mode || "WPA"
                            : null;
                          const securityBadge = wpaMode
                            ? <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs font-mono">{wpaMode}</Badge>
                            : iface.security.wep.keys.length > 0
                              ? <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">WEP</Badge>
                              : <Badge variant="outline" className="text-xs">{t("wireless.open")}</Badge>;
                          const wirelessType = iface.wireless_type || wirelessCapabilities?.defaults.type;
                          const typeBadge = wirelessType
                            ? <Badge variant="outline" className="text-xs font-mono">{wirelessType}</Badge>
                            : <span className="text-muted-foreground">—</span>;
                          return (
                            <TableRow key={iface.name} className="group">
                              <TableCell><code className="font-semibold font-mono text-foreground">{iface.name}</code></TableCell>
                              <TableCell>{typeBadge}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">{iface.mode ?? "—"}</TableCell>
                              <TableCell className="text-sm">{iface.ssid ?? "—"}</TableCell>
                              <TableCell className="text-sm">{iface.channel ?? "—"}</TableCell>
                              <TableCell>{securityBadge}</TableCell>
                              <TableCell>
                                {iface.addresses?.length ? (
                                  <div className="flex flex-wrap gap-1">
                                    {iface.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                    {iface.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{iface.addresses.length - 2}</Badge>}
                                  </div>
                                ) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                              <TableCell>
                                {iface.disable ? (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                                ) : (
                                  <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {(canWrite(FeatureGroup.WIRELESS) || canWrite(FeatureGroup.INTERFACES)) && (
                                    <>
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openWirelessModal(iface)} aria-label={tc("edit")} disabled={refreshing}>
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteWireless(iface)} aria-label={tc("delete")} disabled={refreshing}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredWireless.length, total: totalWireless })}
                  </p>
                </>
              )
            ) : selectedType === "wwan" ? (
              /* WWAN Table */
              filteredWwan.length === 0 ? (
                <Card className="border-border">
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center gap-2">
                      <Signal className="h-12 w-12 text-muted-foreground/30" />
                      <p className="text-muted-foreground">
                        {searchQuery ? t("empty.wwan.noMatch") : t("empty.wwan.none")}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tc("name")}</TableHead>
                          <TableHead>APN</TableHead>
                          <TableHead>{tc("status")}</TableHead>
                          <TableHead>{t("table.addresses")}</TableHead>
                          <TableHead>VRF</TableHead>
                          <TableHead className="w-[80px]"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredWwan.map((iface) => (
                          <TableRow key={iface.name} className="group">
                            <TableCell><code className="font-semibold font-mono text-foreground">{iface.name}</code></TableCell>
                            <TableCell>
                              {iface.apn ? (
                                <Badge variant="outline" className="text-xs font-mono">{iface.apn}</Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {iface.disable ? (
                                <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                              ) : (
                                <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              {iface.addresses?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {iface.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                  {iface.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{iface.addresses.length - 2}</Badge>}
                                </div>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              {iface.vrf ? (
                                <Badge variant="outline" className="bg-purple-500/10 text-purple-500 border-purple-500/20 text-xs">
                                  {iface.vrf}
                                </Badge>
                              ) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                {(canWrite(FeatureGroup.WWAN) || canWrite(FeatureGroup.INTERFACES)) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openWwanModal(iface)} aria-label={tc("edit")} disabled={refreshing}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => openDeleteWwan(iface)} aria-label={tc("delete")} disabled={refreshing}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <p className="text-sm text-muted-foreground text-center mt-3">
                    {t("table.showingInterfaces", { shown: filteredWwan.length, total: totalWwan })}
                  </p>
                </>
              )
            ) : filteredWireGuard.length === 0 ? (
              <Card className="border-border">
                <CardContent className="py-12">
                  <div className="flex flex-col items-center gap-2">
                    <Shield className="h-12 w-12 text-muted-foreground/30" />
                    <p className="text-muted-foreground">
                      {searchQuery ? t("empty.wireguard.noMatch") : t("empty.wireguard.none")}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tc("name")}</TableHead>
                        <TableHead>{tc("description")}</TableHead>
                        <TableHead>{t("table.addresses")}</TableHead>
                        <TableHead>{t("table.port")}</TableHead>
                        <TableHead>{t("table.peers")}</TableHead>
                        <TableHead>{tc("status")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredWireGuard.map((wg) => (
                        <TableRow key={wg.name}>
                          <TableCell><code className="font-semibold font-mono text-foreground">{wg.name}</code></TableCell>
                          <TableCell className="text-muted-foreground max-w-[220px] truncate">{wg.description || "—"}</TableCell>
                          <TableCell>
                            {wg.addresses?.length ? (
                              <div className="flex flex-wrap gap-1">
                                {wg.addresses.slice(0, 2).map((addr, idx) => <code key={idx} className="text-xs font-mono px-1.5 py-0.5 rounded bg-accent text-foreground">{addr}</code>)}
                                {wg.addresses.length > 2 && <Badge variant="secondary" className="text-xs px-1.5 py-0">+{wg.addresses.length - 2}</Badge>}
                              </div>
                            ) : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell>{wg.port || t("wireguard.auto")}</TableCell>
                          <TableCell><Badge variant="secondary" className="text-xs">{wg.peer_count}</Badge></TableCell>
                          <TableCell>
                            {wg.disabled ? (
                              <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-xs">{tc("disabled")}</Badge>
                            ) : (
                              <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-xs">{tc("enabled")}</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="text-sm text-muted-foreground text-center mt-3">
                  {t("table.showingTunnels", { shown: filteredWireGuard.length, total: totalWireGuard })}
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Ethernet Modals */}
      <ComprehensiveEthernetModal
        key={ethernetModalKey}
        open={ethernetModalOpen}
        onOpenChange={setEthernetModalOpen}
        onSuccess={reload}
        capabilities={capabilities}
        existing={editingInterface}
        configuredNames={interfaces.map((i) => i.name)}
      />
      <DeleteEthernetModal
        key={deleteEthernetKey}
        open={deleteEthernetOpen}
        onOpenChange={setDeleteEthernetOpen}
        onSuccess={reload}
        interfaceData={deletingInterface}
      />

      <TransceiverDiagnosticsDialog
        interfaceName={diagnosticsInterface}
        open={!!diagnosticsInterface}
        onOpenChange={(open) => !open && setDiagnosticsInterface(null)}
      />

      {/* VLAN Modals (vif, vif-s and vif-c of ethernet and bond parents) */}
      {vlanModal && (
        <ComprehensiveVLANModal
          key={vlanModalKey}
          level={vlanModal.level}
          open={vlanModalOpen}
          onOpenChange={setVlanModalOpen}
          onSuccess={reload}
          existing={vlanModal.existing}
          {...vlanContext(vlanModal.parentType)}
        />
      )}
      {deletingVLAN && (
        <DeleteVLANModal
          key={deleteVlanKey}
          open={deleteVlanOpen}
          onOpenChange={setDeleteVlanOpen}
          onSuccess={reload}
          target={deletingVLAN.target}
          service={vlanContext(deletingVLAN.parentType).service}
        />
      )}

      {/* VXLAN Modals */}
      <VxlanModal
        key={vxlanModalKey}
        open={vxlanModalOpen}
        onOpenChange={setVxlanModalOpen}
        onSuccess={loadData}
        capabilities={vxlanCapabilities}
        others={vxlanInterfaces.filter((i) => i.name !== editingVxlan?.name)}
        bridgeMember={!!editingVxlan && bridgeInterfaces.some((b) => b.members.some((m) => m.name === editingVxlan.name))}
        existing={editingVxlan}
      />
      <DeleteVxlanModal
        key={deleteVxlanKey}
        open={deleteVxlanOpen}
        onOpenChange={setDeleteVxlanOpen}
        onSuccess={loadData}
        interfaceData={deletingVxlan}
      />
      {/* Tunnel Modals */}
      <TunnelModal
        key={tunnelModalKey}
        open={tunnelModalOpen}
        onOpenChange={setTunnelModalOpen}
        onSuccess={reload}
        capabilities={tunnelCapabilities}
        others={tunnelInterfaces.filter((i) => i.name !== editingTunnel?.name)}
        existing={editingTunnel}
      />
      <DeleteTunnelModal
        key={deleteTunnelKey}
        open={deleteTunnelOpen}
        onOpenChange={setDeleteTunnelOpen}
        onSuccess={reload}
        interfaceData={deletingTunnel}
      />
      {/* Dummy Modals */}
      <DummyModal
        key={dummyModalKey}
        open={dummyModalOpen}
        onOpenChange={setDummyModalOpen}
        onSuccess={loadData}
        capabilities={dummyCapabilities}
        others={dummyInterfaces.filter((i) => i.name !== editingDummy?.name)}
        bridgeMember={!!editingDummy && bridgeInterfaces.some((b) => b.members.some((m) => m.name === editingDummy.name))}
        netnsNames={dummyNetnsNames}
        existing={editingDummy}
      />
      <DeleteDummyModal
        key={deleteDummyKey}
        open={deleteDummyOpen}
        onOpenChange={setDeleteDummyOpen}
        onSuccess={loadData}
        interfaceData={deletingDummy}
      />
      {/* GENEVE Modals */}
      <GeneveModal
        key={geneveModalKey}
        open={geneveModalOpen}
        onOpenChange={setGeneveModalOpen}
        onSuccess={loadData}
        capabilities={geneveCapabilities}
        others={geneveInterfaces.filter((i) => i.name !== editingGeneve?.name)}
        bridgeMember={!!editingGeneve && bridgeInterfaces.some((b) => b.members.some((m) => m.name === editingGeneve.name))}
        existing={editingGeneve}
      />
      <DeleteGeneveModal
        key={deleteGeneveKey}
        open={deleteGeneveOpen}
        onOpenChange={setDeleteGeneveOpen}
        onSuccess={loadData}
        interfaceData={deletingGeneve}
      />
      {/* Input Modals */}
      <InputModal
        open={isCreateInputModalOpen || !!editingInput}
        onOpenChange={(open) => {
          if (!open) {
            setIsCreateInputModalOpen(false);
            setEditingInput(null);
          }
        }}
        onSuccess={() => {
          setEditingInput(null);
          loadData();
        }}
        capabilities={inputCapabilities}
        existingInterfaces={inputInterfaces.map((i) => i.name)}
        existing={editingInput}
      />
      <DeleteInputModal
        open={!!deletingInput}
        onOpenChange={(open) => !open && setDeletingInput(null)}
        onSuccess={() => {
          setDeletingInput(null);
          loadData();
        }}
        interfaceData={deletingInput}
      />
      {/* L2TPv3 Modals */}
      <L2TPv3Modal
        key={l2tpv3ModalKey}
        open={l2tpv3ModalOpen}
        onOpenChange={setL2tpv3ModalOpen}
        onSuccess={loadData}
        capabilities={l2tpv3Capabilities}
        others={l2tpv3Interfaces.filter((i) => i.name !== editingL2tpv3?.name)}
        bridgeMember={!!editingL2tpv3 && bridgeInterfaces.some((b) => b.members.some((m) => m.name === editingL2tpv3.name))}
        existing={editingL2tpv3}
      />
      <DeleteL2TPv3Modal
        key={deleteL2tpv3Key}
        open={deleteL2tpv3Open}
        onOpenChange={setDeleteL2tpv3Open}
        onSuccess={loadData}
        interfaceData={deletingL2tpv3}
      />
      {/* Loopback Modals */}
      <LoopbackModal
        open={isCreateLoopbackModalOpen || !!editingLoopback}
        onOpenChange={(open) => {
          if (!open) {
            setIsCreateLoopbackModalOpen(false);
            setEditingLoopback(null);
          }
        }}
        onSuccess={() => {
          setEditingLoopback(null);
          loadData();
        }}
        capabilities={loopbackCapabilities}
        existing={editingLoopback}
      />
      <DeleteLoopbackModal
        open={!!deletingLoopback}
        onOpenChange={(open) => !open && setDeletingLoopback(null)}
        onSuccess={() => {
          setDeletingLoopback(null);
          loadData();
        }}
        interfaceData={deletingLoopback}
      />
      {/* MACsec Modals */}
      <MacsecModal
        key={macsecModalKey}
        open={macsecModalOpen}
        onOpenChange={setMacsecModalOpen}
        onSuccess={loadData}
        capabilities={macsecCapabilities}
        existingInterfaces={macsecInterfaces.map((i) => i.name)}
        existing={editingMacsec}
      />
      <DeleteMacsecModal
        key={deleteMacsecKey}
        open={deleteMacsecOpen}
        onOpenChange={setDeleteMacsecOpen}
        onSuccess={loadData}
        interfaceData={deletingMacsec}
      />
      {/* Bonding Modals */}
      <BondingModal
        key={bondingModalKey}
        open={bondingModalOpen}
        onOpenChange={setBondingModalOpen}
        onSuccess={reload}
        capabilities={bondingCapabilities}
        others={bondingInterfaces.filter((i) => i.name !== editingBonding?.name)}
        ethernet={interfaces}
        bridgeMembers={bridgeInterfaces.flatMap((b) => b.members.map((m) => m.name))}
        existing={editingBonding}
      />
      <DeleteBondingModal
        key={deleteBondingKey}
        open={deleteBondingOpen}
        onOpenChange={setDeleteBondingOpen}
        onSuccess={reload}
        interfaceData={deletingBonding}
      />
      {/* PPPoE Modals */}
      <PppoeModal
        key={pppoeModalKey}
        open={pppoeModalOpen}
        onOpenChange={setPppoeModalOpen}
        onSuccess={loadData}
        capabilities={pppoeCapabilities}
        existingInterfaces={pppoeInterfaces.map((i) => i.name)}
        existing={editingPppoe}
      />
      <DeletePppoeModal
        key={deletePppoeKey}
        open={deletePppoeOpen}
        onOpenChange={setDeletePppoeOpen}
        onSuccess={loadData}
        interfaceData={deletingPppoe}
      />
      {/* Pseudo-Ethernet Modals */}
      <PseudoEthernetModal
        key={pseudoEthernetModalKey}
        open={pseudoEthernetModalOpen}
        onOpenChange={setPseudoEthernetModalOpen}
        onSuccess={reload}
        onVlanChange={reload}
        capabilities={pseudoEthernetCapabilities}
        others={pseudoEthernetInterfaces.filter((i) => i.name !== editingPseudoEthernet?.name)}
        // As the last load has it, so the dialog's VLAN list follows a VLAN save.
        existing={
          editingPseudoEthernet &&
          (pseudoEthernetInterfaces.find((i) => i.name === editingPseudoEthernet.name) ?? editingPseudoEthernet)
        }
      />
      <DeletePseudoEthernetModal
        key={deletePseudoEthernetKey}
        open={deletePseudoEthernetOpen}
        onOpenChange={setDeletePseudoEthernetOpen}
        onSuccess={reload}
        interfaceData={deletingPseudoEthernet}
      />
      {/* SSTPC Modals */}
      <SstpcModal
        open={isCreateSstpcModalOpen || !!editingSstpc}
        onOpenChange={(open) => {
          if (!open) {
            setIsCreateSstpcModalOpen(false);
            setEditingSstpc(null);
          }
        }}
        onSuccess={() => {
          setEditingSstpc(null);
          loadData();
        }}
        capabilities={sstpcCapabilities}
        existingInterfaces={sstpcInterfaces.map((i) => i.name)}
        existing={editingSstpc}
      />
      <DeleteSstpcModal
        open={!!deletingSstpc}
        onOpenChange={(o) => !o && setDeletingSstpc(null)}
        onSuccess={() => {
          setDeletingSstpc(null);
          loadData();
        }}
        interfaceData={deletingSstpc}
      />
      {/* Virtual Ethernet Modals */}
      <VirtualEthernetModal
        key={virtualEthernetModalKey}
        open={virtualEthernetModalOpen}
        onOpenChange={setVirtualEthernetModalOpen}
        onSuccess={reload}
        onVlanChange={reload}
        capabilities={virtualEthernetCapabilities}
        netnsNames={virtualEthernetNetnsNames}
        others={virtualEthernetInterfaces.filter((i) => i.name !== editingVirtualEthernet?.name)}
        // As the last load has it, so the dialog's VLAN list follows a VLAN save.
        existing={
          editingVirtualEthernet &&
          (virtualEthernetInterfaces.find((i) => i.name === editingVirtualEthernet.name) ?? editingVirtualEthernet)
        }
      />
      <DeleteVirtualEthernetModal
        key={deleteVirtualEthernetKey}
        open={deleteVirtualEthernetOpen}
        onOpenChange={setDeleteVirtualEthernetOpen}
        onSuccess={reload}
        interfaceData={deletingVirtualEthernet}
        others={virtualEthernetInterfaces.filter((i) => i.name !== deletingVirtualEthernet?.name)}
      />
      {/* VPP Modals */}
      <VppModal
        key={vppModalKey}
        open={vppModalOpen}
        onOpenChange={setVppModalOpen}
        onSuccess={loadData}
        capabilities={vppCapabilities}
        rows={vppRows}
        settingsInterfaces={vppSettingsInterfaces}
        featureInterfaces={vppFeatureInterfaces}
        pppoeServerInterfaces={vppPppoeServerInterfaces}
        tunnelSourceAddresses={vppTunnelSourceAddresses}
        existing={editingVpp?.data ?? null}
        existingSubType={editingVpp?.subType ?? null}
      />
      <PageConfirmDialog open={deleteVppOpen} onOpenChange={setDeleteVppOpen} action={deleteVppAction} />
      {/* VTI Modals */}
      <VtiModal
        key={vtiModalKey}
        open={vtiModalOpen}
        onOpenChange={setVtiModalOpen}
        onSuccess={loadData}
        capabilities={vtiCapabilities}
        others={vtiInterfaces.filter((i) => i.name !== editingVti?.name)}
        existing={editingVti}
      />
      <DeleteVtiModal
        key={deleteVtiKey}
        open={deleteVtiOpen}
        onOpenChange={setDeleteVtiOpen}
        onSuccess={loadData}
        interfaceData={deletingVti}
      />
      {/* Wireless Modals */}
      <WirelessModal
        key={wirelessModalKey}
        open={wirelessModalOpen}
        onOpenChange={setWirelessModalOpen}
        onSuccess={reload}
        capabilities={wirelessCapabilities}
        others={wirelessInterfaces.filter((i) => i.name !== editingWireless?.name)}
        existing={editingWireless}
      />
      <DeleteWirelessModal
        key={deleteWirelessKey}
        open={deleteWirelessOpen}
        onOpenChange={setDeleteWirelessOpen}
        onSuccess={reload}
        interfaceData={deletingWireless}
      />
      {/* WWAN Modals */}
      <WwanModal
        key={wwanModalKey}
        open={wwanModalOpen}
        onOpenChange={setWwanModalOpen}
        onSuccess={reload}
        capabilities={wwanCapabilities}
        others={wwanInterfaces.filter((i) => i.name !== editingWwan?.name).map((i) => i.name)}
        existing={editingWwan}
      />
      <DeleteWwanModal
        key={deleteWwanKey}
        open={deleteWwanOpen}
        onOpenChange={setDeleteWwanOpen}
        onSuccess={reload}
        interfaceData={deletingWwan}
      />
      {/* Bridge Modals */}
      <BridgeModal
        key={bridgeModalKey}
        open={bridgeModalOpen}
        onOpenChange={setBridgeModalOpen}
        onSuccess={reload}
        capabilities={bridgeCapabilities}
        others={bridgeInterfaces
          .filter((i) => i.name !== editingBridge?.name)
          .map((i) => ({ name: i.name, members: i.members.map((m) => m.name) }))}
        bondMembers={bondingInterfaces.flatMap((b) => b.members)}
        ports={bridgePorts([
          ...interfaces,
          ...bondingInterfaces,
          ...bridgeInterfaces,
          ...dummyInterfaces,
          ...vxlanInterfaces,
          ...geneveInterfaces,
          ...l2tpv3Interfaces,
          ...tunnelInterfaces,
          ...macsecInterfaces,
          ...pppoeInterfaces,
          ...pseudoEthernetInterfaces,
          ...sstpcInterfaces,
          ...virtualEthernetInterfaces,
          ...vtiInterfaces,
          ...wireGuardInterfaces,
          ...wirelessInterfaces,
          ...wwanInterfaces,
        ])}
        existing={editingBridge}
      />
      <DeleteBridgeModal
        key={deleteBridgeKey}
        open={deleteBridgeOpen}
        onOpenChange={setDeleteBridgeOpen}
        onSuccess={reload}
        interfaceData={deletingBridge}
      />
      {/* Bridge VIF Modals: the shared VLAN dialogs on the one bridge the row opened them for */}
      {bridgeVif && (
        <ComprehensiveVLANModal
          key={bridgeVifKey}
          level="vif"
          open={bridgeVifOpen}
          onOpenChange={setBridgeVifOpen}
          onSuccess={reload}
          existing={bridgeVif.existing}
          parents={[bridgeAsVlanParent(bridgeVif.bridge)]}
          service={bridgeService}
          capabilities={bridgeSubCapabilities(bridgeCapabilities)}
        />
      )}
      {deletingBridgeVif && (
        <DeleteVLANModal
          key={deleteBridgeVifKey}
          open={deleteBridgeVifOpen}
          onOpenChange={setDeleteBridgeVifOpen}
          onSuccess={reload}
          target={deletingBridgeVif}
          service={bridgeService}
        />
      )}
    </AppLayout>
  );
}

export default function InterfacesPage() {
  return (
    <Suspense>
      <InterfacesPageInner />
    </Suspense>
  );
}
