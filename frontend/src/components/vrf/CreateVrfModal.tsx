"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertCircle, Loader2 } from "lucide-react";
import { vrfService } from "@/lib/api/vrf";
import { caughtMessage } from "@/lib/api-error";

interface CreateVrfModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  existingNames: string[];
}

export function CreateVrfModal({
  open,
  onOpenChange,
  onCreated,
  existingNames,
}: CreateVrfModalProps) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  const [name, setName] = useState("");
  const [table, setTable] = useState("");
  const [description, setDescription] = useState("");
  const [vni, setVni] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setName("");
    setTable("");
    setDescription("");
    setVni("");
    setDisabled(false);
    setError(null);
  };

  const handleClose = (isOpen: boolean) => {
    if (!isOpen && saving) return;
    if (!isOpen) resetForm();
    onOpenChange(isOpen);
  };

  const validate = (): string | null => {
    if (!name.trim()) return t("create.nameRequired");
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name.trim())) {
      return t("create.nameInvalid");
    }
    if (existingNames.includes(name.trim())) {
      return t("create.nameExists", { name: name.trim() });
    }
    if (!table.trim()) return t("create.tableRequired");
    const tableNum = parseInt(table.trim());
    if (isNaN(tableNum) || tableNum < 1 || tableNum > 4294967295) {
      return t("create.tableInvalid");
    }
    if (vni.trim()) {
      const vniNum = parseInt(vni.trim());
      if (isNaN(vniNum) || vniNum < 0 || vniNum > 16777215) {
        return t("create.vniInvalid");
      }
    }
    return null;
  };

  const handleCreate = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const result = await vrfService.createVrf(name.trim(), {
        table: table.trim(),
        description: description.trim() || undefined,
        vni: vni.trim() || undefined,
        disabled,
      });
      if (!result.success) {
        throw new Error(result.error || t("create.createFailed"));
      }
      resetForm();
      onCreated();
    } catch (err) {
      setError(caughtMessage(err, t("create.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>
            {t("create.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 p-3 bg-destructive/10 text-destructive rounded-lg text-sm">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="vrf-name">{t("create.nameLabel")}</Label>
            <Input
              id="vrf-name"
              placeholder={t("example", { value: "MGMT, CUSTOMER" })}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="vrf-table">{t("create.tableLabel")}</Label>
            <Input
              id="vrf-table"
              placeholder={t("example", { value: "100" })}
              type="number"
              min={1}
              value={table}
              onChange={(e) => setTable(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t("create.tableHint")}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="vrf-desc">{tc("description")}</Label>
            <Input
              id="vrf-desc"
              placeholder={tc("optionalDescription")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="vrf-vni">VNI</Label>
            <Input
              id="vrf-vni"
              placeholder={t("vxlanNetworkId")}
              type="number"
              min={0}
              value={vni}
              onChange={(e) => setVni(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="vrf-disabled"
              checked={disabled}
              onCheckedChange={(checked) => setDisabled(checked === true)}
            />
            <Label htmlFor="vrf-disabled" className="text-sm font-normal">
              {t("create.createDisabled")}
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleCreate} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("createVrf")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
