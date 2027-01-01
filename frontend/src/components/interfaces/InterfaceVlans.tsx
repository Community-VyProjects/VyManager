"use client";

/**
 * The VLANs tab of an interface dialog and the dialogs it opens. The
 * pseudo-ethernet, virtual-ethernet and wireless dialogs list the vif, vif-s
 * and vif-c sub-interfaces of the interface they edit here. Each VLAN save or
 * delete is its own commit, through the dialogs the ethernet VLANs use.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { ComprehensiveVLANModal, type VlanRow } from "@/components/network/ComprehensiveVLANModal";
import { useInterfaceDeleteActions } from "@/components/interfaces/useInterfaceDeleteActions";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  findVlanTarget,
  VLAN_LEVEL_KEY,
  type SubInterfaceCapabilities,
  type VlanConfig,
  type VlanDeleteTarget,
  type VlanLevel,
} from "@/lib/api/ethernet-save-ops";
import type { VIFConfig, VIFSConfig, VlanBatchService, VlanParent } from "@/lib/api/types/ethernet";

const LEVELS: VlanLevel[] = ["vif", "vif-s", "vif-c"];

/** An interface with its VLANs as the page last loaded them. */
interface VlanInterface {
  name: string;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

/** One line of the tab: a vif, a vif-s or a vif-c of the interface. */
interface VlanLine {
  level: VlanLevel;
  name: string;
  sVlanId?: string;
  config: VlanConfig;
}

function vlanLines(iface: VlanInterface): VlanLine[] {
  return [
    ...iface.vif.map((v): VlanLine => ({ level: "vif", name: `${iface.name}.${v.vlan_id}`, config: v })),
    ...iface.vif_s.flatMap((s): VlanLine[] => [
      { level: "vif-s", name: `${iface.name}.${s.vlan_id}`, config: s },
      ...s.vif_c.map(
        (c): VlanLine => ({
          level: "vif-c",
          name: `${iface.name}.${s.vlan_id}.${c.vlan_id}`,
          sVlanId: s.vlan_id,
          config: c,
        }),
      ),
    ]),
  ];
}

interface InterfaceVlansOptions<T extends VlanInterface> {
  /** The edited interface as the page last loaded it; null while one is being created. */
  live: T | null;
  /** The interface as the shared VLAN dialog reads a parent. */
  asParent: (iface: T) => VlanParent;
  service: VlanBatchService;
  capabilities: SubInterfaceCapabilities | null;
  /** A VLAN was saved or deleted: the page reloads the config and the interface dialog stays open. */
  onChange: () => void;
}

/** The state `InterfaceVlanList` (in the tab) and `InterfaceVlanDialogs` (beside the interface dialog) share. */
export function useInterfaceVlans<T extends VlanInterface>({
  live,
  asParent,
  service,
  capabilities,
  onChange,
}: InterfaceVlansOptions<T>) {
  // Each open gets a new key, so no form or error survives from the last one.
  const [dialog, setDialog] = useState<{ level: VlanLevel; existing: VlanRow | null } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const deleteActions = useInterfaceDeleteActions();
  // The delete confirm's action is built each render from the VLANs of now, and a reload that drops
  // the VLAN closes it; the action it opened with stays set, so the text does not change while it animates out.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteState, setDeleteState] = useState<{ target: VlanDeleteTarget; opened: PageConfirmAction } | null>(null);

  const deleteConfirm = (target: VlanDeleteTarget): PageConfirmAction | null => {
    const row = live && findVlanTarget([live], target);
    return row ? { ...deleteActions.vlan(target, row, service), onSuccess: onChange } : null;
  };
  const currentDelete = deleteState && deleteConfirm(deleteState.target);
  if (deleteOpen && !currentDelete) setDeleteOpen(false);

  const openDialog = (level: VlanLevel, line: VlanLine | null) => {
    if (!live) return;
    setDialog({
      level,
      existing: line ? { ...line.config, parentInterface: live.name, sVlanId: line.sVlanId } : null,
    });
    setDialogKey((key) => key + 1);
    setDialogOpen(true);
  };

  const openDelete = (line: VlanLine) => {
    if (!live) return;
    const target = { level: line.level, parentInterface: live.name, vlanId: line.config.vlan_id, sVlanId: line.sVlanId };
    const opened = deleteConfirm(target);
    if (!opened) return;
    setDeleteState({ target, opened });
    setDeleteOpen(true);
  };

  return {
    lines: live ? vlanLines(live) : [],
    parent: live && asParent(live),
    service,
    capabilities,
    onChange,
    dialog,
    dialogKey,
    dialogOpen,
    setDialogOpen,
    openDialog,
    deleteOpen,
    setDeleteOpen,
    deleteAction: currentDelete ?? deleteState?.opened ?? null,
    openDelete,
  };
}

type InterfaceVlans = ReturnType<typeof useInterfaceVlans>;

interface InterfaceVlanListProps {
  vlans: InterfaceVlans;
  /** The interface dialog is saving, or the page is reloading the VLANs. */
  disabled: boolean;
  /** The device takes no new VLAN on this interface. */
  addDisabled?: boolean;
}

/** The tab's content: an add button per level and the configured VLANs. */
export function InterfaceVlanList({ vlans, disabled, addDisabled = false }: InterfaceVlanListProps) {
  const te = useTranslations("ethernet");
  const tv = useTranslations("vlan");
  const ti = useTranslations("interfaces");
  const tc = useTranslations("common");

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {LEVELS.map((level) => (
          <Button
            key={level}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => vlans.openDialog(level, null)}
            disabled={disabled || addDisabled}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            {tv(`${VLAN_LEVEL_KEY[level]}.create`)}
          </Button>
        ))}
      </div>
      {vlans.lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tv("empty")}</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("name")}</TableHead>
                <TableHead>{ti("table.type")}</TableHead>
                <TableHead>{tc("description")}</TableHead>
                <TableHead>{te("fields.ipAddresses")}</TableHead>
                <TableHead className="w-[80px]">
                  <span className="sr-only">{tc("actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vlans.lines.map((line) => (
                <TableRow key={line.name}>
                  <TableCell className="font-mono">{line.name}</TableCell>
                  <TableCell>{tv(`delete.types.${VLAN_LEVEL_KEY[line.level]}`)}</TableCell>
                  <TableCell className="max-w-[200px] truncate text-muted-foreground">
                    {line.config.description || "—"}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {line.config.addresses.length ? line.config.addresses.join(", ") : "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => vlans.openDialog(line.level, line)}
                        aria-label={tv(`${VLAN_LEVEL_KEY[line.level]}.editTitle`, { name: line.name })}
                        disabled={disabled}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() => vlans.openDelete(line)}
                        aria-label={tv("delete.title", { name: line.name })}
                        disabled={disabled}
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
      )}
    </>
  );
}

/** Rendered beside the interface dialog, not inside its form. */
export function InterfaceVlanDialogs({ vlans }: { vlans: InterfaceVlans }) {
  return (
    <>
      {vlans.parent && vlans.dialog && (
        <ComprehensiveVLANModal
          key={vlans.dialogKey}
          level={vlans.dialog.level}
          open={vlans.dialogOpen}
          onOpenChange={vlans.setDialogOpen}
          onSuccess={vlans.onChange}
          capabilities={vlans.capabilities}
          parents={[vlans.parent]}
          service={vlans.service}
          existing={vlans.dialog.existing}
        />
      )}
      <PageConfirmDialog open={vlans.deleteOpen} onOpenChange={vlans.setDeleteOpen} action={vlans.deleteAction} />
    </>
  );
}
