"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowDownToLine, Loader2 } from "lucide-react";
import { inputService, type InputInterface, type InputCapabilities } from "@/lib/api/input";
import { showService, type InterfaceName } from "@/lib/api/show";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { answeredMessage, caughtMessage } from "@/lib/api-error";
import { DESCRIPTION_MAX } from "@/lib/api/vti-save-ops";
import { utf8Length } from "@/lib/validators/utf8-length";
import { firstFreeName } from "@/lib/free-name";

interface InputModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: InputCapabilities | null;
  existingInterfaces: string[];
  existing?: InputInterface | null;
}

export function InputModal({
  open,
  onOpenChange,
  onSuccess,
  existingInterfaces,
  existing,
}: InputModalProps) {
  const t = useTranslations("input");
  const tc = useTranslations("common");
  const ti = useTranslations("interfaces");
  const te = useTranslations("ethernet");
  const isEdit = !!existing;
  const [name, setName] = useState("ifb0");
  const [description, setDescription] = useState("");
  const [redirect, setRedirect] = useState("");
  const [disabled, setDisabled] = useState(false);

  const [availableInterfaces, setAvailableInterfaces] = useState<InterfaceName[]>([]);
  /** The interface list did not load: the pickers offer nothing, and the dialog says why. */
  const [listError, setListError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setName(firstFreeName("ifb", existingInterfaces));
    setDescription("");
    setRedirect("");
    setDisabled(false);
    setError(null);
  };

  const populateForm = (interfaceData: InputInterface) => {
    setName(interfaceData.name);
    setDescription(interfaceData.description ?? "");
    setRedirect(interfaceData.redirect ?? "");
    setDisabled(interfaceData.disable ?? false);
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    showService.getAllInterfaces().then(
      (res) => {
        if (!active) return;
        setAvailableInterfaces(res.interfaces);
        setListError(null);
      },
      (err) => {
        if (active) setListError(answeredMessage(err, ti("page.failedToLoadInterfaces")));
      },
    );
    if (existing) {
      populateForm(existing);
    } else {
      resetForm();
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing]);

  const validateForm = (): string | null => {
    if (!name.trim()) return tc("interfaceNameRequired");
    if (!/^ifb\d+$/.test(name)) return t("modal.errors.namePattern");
    if (existingInterfaces.includes(name)) return t("modal.errors.nameExists", { name });
    return descriptionProblem();
  };

  const descriptionProblem = (): string | null =>
    utf8Length(description.trim()) > DESCRIPTION_MAX ? te("errors.descriptionTooLong", { max: DESCRIPTION_MAX }) : null;

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const submitUpdate = async () => {
    if (!existing) return;
    const problem = descriptionProblem();
    if (problem) {
      setError(problem);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await inputService.updateInterface(existing.name, existing, {
        description: description.trim() || null,
        redirect: redirect.trim() || null,
        disabled,
      });

      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("modal.errors.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (isEdit) {
      await submitUpdate();
      return;
    }

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const config: Parameters<typeof inputService.createInterface>[0] = {
        name,
      };

      if (description.trim()) config.description = description.trim();
      if (redirect.trim()) config.redirect = redirect.trim();
      if (disabled) config.disabled = true;

      await inputService.createInterface(config);

      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("modal.errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowDownToLine className="h-5 w-5" />
            {isEdit ? t("modal.editTitle") : t("modal.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? (
              <>
                {t.rich("modal.editingInterface", {
                  name: existing.name,
                  code: (chunks) => (
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">
                      {chunks}
                    </code>
                  ),
                })}
              </>
            ) : (
              t("modal.createDescription")
            )}
          </DialogDescription>
        </DialogHeader>

        <FormErrorLine message={listError} />

        <fieldset disabled={loading} className="min-w-0 space-y-4 mt-2">
          <div className="space-y-2">
            <Label htmlFor="name">{t("modal.interfaceName")} {isEdit ? null : <span className="text-destructive">*</span>}</Label>
            <Input
              id="name"
              value={isEdit ? existing.name : name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ifb0"
              disabled={isEdit}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">{tc("description")}</Label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tc("optionalDescription")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="input-redirect">{t("modal.redirectTo")}</Label>
            <InterfaceSelect
              disabled={loading}
              id="input-redirect"
              value={redirect || "none"}
              onValueChange={(v) => setRedirect(v === "none" ? "" : v)}
              interfaces={availableInterfaces}
              noneOption={{ label: tc("none"), value: "none" }}
              placeholder={tc("none")}
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox checked={disabled} onCheckedChange={(c) => setDisabled(c === true)} id="disabled" />
            <Label htmlFor="disabled" className="font-normal">{t("modal.disableInterface")}</Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEdit ? tc("saving") : tc("creating")}
              </>
            ) : isEdit ? (
              tc("saveChanges")
            ) : (
              t("modal.createInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
