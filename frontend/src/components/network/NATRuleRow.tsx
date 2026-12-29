"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { SourceNATRule, DestinationNATRule, NATRuleTranslation, StaticNATRule } from "@/lib/api/nat";
import type { ListNATType } from "@/lib/api/nat-reorder";
import type { GroupsConfigResponse } from "@/lib/api/types/firewall-groups";
import { natGroupMembers } from "./nat-groups";
import { cn } from "@/lib/utils";

/** Members of a configured group, looked up by its CLI type (`address-group`, `interface-group`) and name. */
type GroupMembers = (type: string, name: string) => string[];

function groupMembersOf(config: GroupsConfigResponse | null): GroupMembers {
  return (type, name) => natGroupMembers(config, type, name);
}

interface NATRuleRowProps {
  rule: SourceNATRule | DestinationNATRule | StaticNATRule;
  ruleType: ListNATType;
  onEdit: () => void;
  onDelete: () => void;
  isDragging?: boolean;
  canWrite?: boolean;
  /** Edit and Delete are off while the list reloads or an order is unsaved. */
  actionsDisabled?: boolean;
  /** Edit only (Delete stays on): the source/destination dialogs need the capabilities. */
  editDisabled?: boolean;
  /** Dragging is off while the list reloads, an order is saved, or a search hides rules. */
  dragDisabled?: boolean;
  /** Configured firewall groups for the member tooltips; null when not loaded or not readable. */
  groups?: GroupsConfigResponse | null;
}

export function NATRuleRow({
  rule,
  ruleType,
  onEdit,
  onDelete,
  isDragging,
  canWrite = false,
  actionsDisabled = false,
  editDisabled = false,
  dragDisabled = false,
  groups = null,
}: NATRuleRowProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const draggable = canWrite && !dragDisabled;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
    isOver,
  } = useSortable({
    id: rule.rule_number,
    disabled: !draggable,
    attributes: { roleDescription: tc("ruleDrag.roleDescription") },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const isActuallyDragging = isDragging || isSortableDragging;

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative",
        isActuallyDragging && "opacity-50 bg-primary/5",
        isOver && !isActuallyDragging && "border-t-4 border-t-primary bg-primary/5"
      )}
    >
      {/* Drag Handle */}
      <TableCell className="w-[40px] p-0">
        <div
          {...(draggable ? attributes : {})}
          {...(draggable ? listeners : {})}
          aria-label={draggable ? t("ruleRow.drag", { number: String(rule.rule_number) }) : undefined}
          className={cn(
            "h-full flex items-center justify-center px-2",
            draggable && "cursor-grab active:cursor-grabbing hover:bg-primary/10 group/drag",
            !draggable && "cursor-not-allowed opacity-50"
          )}
        >
          <GripVertical className={cn(
            "h-4 w-4 text-muted-foreground transition-colors",
            draggable && "group-hover/drag:text-primary"
          )} />
        </div>
      </TableCell>

      {/* Rule Number */}
      <TableCell className="font-mono font-semibold text-base">
        {rule.rule_number}
      </TableCell>

      {/* Rule Type Specific Content */}
      {ruleType === "source" && <SourceNATContent rule={rule as SourceNATRule} getGroupMembers={groupMembersOf(groups)} />}
      {ruleType === "destination" && (
        <DestinationNATContent rule={rule as DestinationNATRule} getGroupMembers={groupMembersOf(groups)} />
      )}
      {ruleType === "static" && <StaticNATContent rule={rule as StaticNATRule} />}

      {/* Actions */}
      <TableCell>
        {canWrite && (
          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={t("ruleRow.edit", { number: String(rule.rule_number) })}
              disabled={actionsDisabled || editDisabled}
              onClick={onEdit}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
              aria-label={t("ruleRow.delete", { number: String(rule.rule_number) })}
              disabled={actionsDisabled}
              onClick={onDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

function GroupTooltipBadge({ name, inv, members, isPort }: { name: string; inv: boolean; members: string[]; isPort?: boolean }) {
  const t = useTranslations("nat");
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant="outline"
            className={cn(
              "text-xs cursor-help",
              inv && "bg-orange-500/10 text-orange-500 border-orange-500/20",
              !inv && isPort && "bg-blue-500/10 text-blue-500 border-blue-500/20"
            )}
          >
            {inv && "!"}{name}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          <div className="max-w-xs">
            <p className="font-semibold text-xs mb-2">{inv ? t("ruleRow.not", { name }) : name}</p>
            {members.length > 0 ? (
              <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                {members.map((m, i) => (
                  <code key={i} className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted/60 whitespace-nowrap">{m}</code>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t("ruleRow.noMembers")}</p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

interface NATEndpointCellProps {
  address?: string | null;
  fqdn?: string | null;
  port?: string | null;
  group?: Record<string, string> | null;
  getGroupMembers: GroupMembers;
}

function NATEndpointCell({ address, fqdn, port, group, getGroupMembers }: NATEndpointCellProps) {
  const tc = useTranslations("common");
  const addressGroups = group ? Object.entries(group).filter(([t]) => t !== "port-group") : [];
  const portGroupEntry = group?.["port-group"];
  const hasAnything = address || fqdn || addressGroups.length > 0 || port || portGroupEntry;

  if (!hasAnything) {
    return <span className="text-sm text-muted-foreground">{tc("shown.any")}</span>;
  }

  return (
    <div className="flex flex-col gap-1">
      {address && (
        <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{address}</code>
      )}
      {fqdn && (
        <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono break-all">{fqdn}</code>
      )}
      {addressGroups.map(([type, name]) => {
        const inv = name.startsWith("!");
        const display = inv ? name.substring(1) : name;
        return <GroupTooltipBadge key={type} name={display} inv={inv} members={getGroupMembers(type, name)} />;
      })}
      {port && (
        <code className="text-xs bg-blue-500/10 text-blue-500 px-2 py-1 rounded font-mono">{port}</code>
      )}
      {portGroupEntry && (() => {
        const inv = portGroupEntry.startsWith("!");
        const display = inv ? portGroupEntry.substring(1) : portGroupEntry;
        return <GroupTooltipBadge name={display} inv={inv} members={getGroupMembers("port-group", portGroupEntry)} isPort />;
      })()}
    </div>
  );
}

/**
 * A rule's translation as its table cell and the drag preview show it: `address:port`, then the
 * redirect of a destination rule (it sends the match to the router itself, with or without a port).
 */
export function natTranslationText(translation: NATRuleTranslation | null | undefined, redirectLabel: string): string {
  const target =
    translation?.address || translation?.port
      ? `${translation.address || "-"}${translation.port ? `:${translation.port}` : ""}`
      : "";
  const redirect = translation?.redirect
    ? `${redirectLabel}${translation.redirect.port ? ` :${translation.redirect.port}` : ""}`
    : "";
  return [target, redirect].filter(Boolean).join(" ") || "-";
}

function SourceNATContent({ rule, getGroupMembers }: { rule: SourceNATRule; getGroupMembers: GroupMembers }) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const isMasquerade = rule.translation?.address === "masquerade";

  return (
    <>
      <TableCell>
        {rule.protocol ? (
          <span className="text-sm font-medium text-foreground uppercase">
            {rule.protocol}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">{tc("shown.all")}</span>
        )}
      </TableCell>
      <TableCell>
        <NATEndpointCell
          address={rule.source?.address}
          fqdn={rule.source?.fqdn}
          port={rule.source?.port}
          group={rule.source?.group}
          getGroupMembers={getGroupMembers}
        />
      </TableCell>
      <TableCell>
        <NATEndpointCell
          address={rule.destination?.address}
          fqdn={rule.destination?.fqdn}
          port={rule.destination?.port}
          group={rule.destination?.group}
          getGroupMembers={getGroupMembers}
        />
      </TableCell>
      <TableCell>
        {isMasquerade ? (
          <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/20">
            {tc("shown.masquerade")}
          </Badge>
        ) : (
          <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
            {natTranslationText(rule.translation, t("fields.redirect"))}
          </code>
        )}
      </TableCell>
      <TableCell>
        {rule.outbound_interface?.group ? (
          (() => {
            const g = rule.outbound_interface.group;
            const inv = g.startsWith("!");
            const display = inv ? g.substring(1) : g;
            return <GroupTooltipBadge name={display} inv={inv} members={getGroupMembers("interface-group", g)} />;
          })()
        ) : (
          <Badge variant="outline" className="font-mono text-xs">
            {rule.outbound_interface?.name || tc("shown.any")}
          </Badge>
        )}
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">
          {rule.description || "-"}
        </span>
      </TableCell>
      <TableCell>
        <Badge
          variant="outline"
          className={
            rule.disable
              ? "bg-gray-500/10 text-gray-500 border-gray-500/20"
              : "bg-green-500/10 text-green-500 border-green-500/20"
          }
        >
          {rule.disable ? tc("disabled") : tc("enabled")}
        </Badge>
      </TableCell>
    </>
  );
}

function DestinationNATContent({ rule, getGroupMembers }: { rule: DestinationNATRule; getGroupMembers: GroupMembers }) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");

  return (
    <>
      <TableCell>
        {rule.protocol ? (
          <span className="text-sm font-medium text-foreground uppercase">
            {rule.protocol}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">{tc("shown.all")}</span>
        )}
      </TableCell>
      <TableCell>
        <NATEndpointCell
          address={rule.source?.address}
          fqdn={rule.source?.fqdn}
          port={rule.source?.port}
          group={rule.source?.group}
          getGroupMembers={getGroupMembers}
        />
      </TableCell>
      <TableCell>
        <NATEndpointCell
          address={rule.destination?.address}
          fqdn={rule.destination?.fqdn}
          port={rule.destination?.port}
          group={rule.destination?.group}
          getGroupMembers={getGroupMembers}
        />
      </TableCell>
      <TableCell>
        <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
          {natTranslationText(rule.translation, t("fields.redirect"))}
        </code>
      </TableCell>
      <TableCell>
        {rule.inbound_interface?.group ? (
          (() => {
            const g = rule.inbound_interface.group;
            const inv = g.startsWith("!");
            const display = inv ? g.substring(1) : g;
            return <GroupTooltipBadge name={display} inv={inv} members={getGroupMembers("interface-group", g)} />;
          })()
        ) : (
          <Badge variant="outline" className="font-mono text-xs">
            {rule.inbound_interface?.name || tc("shown.any")}
          </Badge>
        )}
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">
          {rule.description || "-"}
        </span>
      </TableCell>
      <TableCell>
        <Badge
          variant="outline"
          className={
            rule.disable
              ? "bg-gray-500/10 text-gray-500 border-gray-500/20"
              : "bg-green-500/10 text-green-500 border-green-500/20"
          }
        >
          {rule.disable ? tc("disabled") : tc("enabled")}
        </Badge>
      </TableCell>
    </>
  );
}

function StaticNATContent({ rule }: { rule: StaticNATRule }) {
  const tc = useTranslations("common");
  return (
    <>
      <TableCell>
        <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">
          {rule.destination?.address || "-"}
        </code>
      </TableCell>
      <TableCell>
        <code className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-1 rounded font-mono">
          {rule.translation?.address || "-"}
        </code>
      </TableCell>
      <TableCell>
        <Badge variant="outline" className="font-mono text-xs">
          {rule.inbound_interface || tc("shown.any")}
        </Badge>
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">
          {rule.description || "-"}
        </span>
      </TableCell>
    </>
  );
}
