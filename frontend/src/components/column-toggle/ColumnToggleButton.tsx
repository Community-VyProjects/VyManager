"use client";

import { useState } from "react";
import { SlidersHorizontal, GripVertical, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ruleDragAccessibility } from "@/lib/rule-drag-accessibility";
import type { ColumnDef } from "@/hooks/useColumnVisibility";

interface SortableColumnItemProps {
  column: ColumnDef;
  checked: boolean;
  onToggle: () => void;
}

function SortableColumnItem({ column, checked, onToggle }: SortableColumnItemProps) {
  const t = useTranslations("common");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: column.id, attributes: { roleDescription: t("columnToggle.roleDescription") } });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 px-2 py-1.5 rounded-sm select-none ${isDragging ? "opacity-50 bg-accent" : "hover:bg-accent"}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("columnToggle.drag", { name: column.label })}
        className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground touch-none"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <Checkbox
        id={`col-${column.id}`}
        checked={checked}
        onCheckedChange={onToggle}
      />
      <label
        htmlFor={`col-${column.id}`}
        className="text-sm cursor-pointer flex-1 leading-none"
      >
        {column.label}
      </label>
    </div>
  );
}

interface ColumnToggleButtonProps {
  columns: ColumnDef[];
  visibleColumns: Set<string>;
  onToggle: (id: string) => void;
  onReorder: (activeId: string, overId: string) => void;
  onReset: () => void;
}

export function ColumnToggleButton({
  columns,
  visibleColumns,
  onToggle,
  onReorder,
  onReset,
}: ColumnToggleButtonProps) {
  const t = useTranslations("common.columnToggle");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const columnName = (id: UniqueIdentifier) => columns.find((column) => column.id === id)?.label ?? String(id);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    setDragging(false);
    const { active, over } = event;
    if (over && active.id !== over.id) {
      onReorder(String(active.id), String(over.id));
    }
  };

  return (
    // Open until a move ends: Escape then cancels the move only, and no move goes on behind a closed list.
    <Popover open={open} onOpenChange={(next) => { if (!dragging) setOpen(next); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <SlidersHorizontal className="h-4 w-4 mr-2" />
          {t("columns")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-2" align="end">
        <p className="text-xs font-medium text-muted-foreground px-2 py-1">{t("hint")}</p>
        <Separator className="my-1" />
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={ruleDragAccessibility(tc, columnName)}
          onDragStart={() => setDragging(true)}
          onDragCancel={() => setDragging(false)}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={columns.map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            {/* Clipped, so a dragged row does not make the popover longer and scroll without end. */}
            <div className="overflow-hidden">
              {columns.map((col) => (
                <SortableColumnItem
                  key={col.id}
                  column={col}
                  checked={visibleColumns.has(col.id)}
                  onToggle={() => onToggle(col.id)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
        <Separator className="my-1" />
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start text-muted-foreground hover:text-foreground"
          onClick={onReset}
        >
          <RotateCcw className="h-3.5 w-3.5 mr-2" />
          {t("reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
