"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Settings } from "lucide-react";
import { pkiService, type PKIX509Defaults } from "@/lib/api/pki";
import { x509DefaultsForm, x509DefaultsProblem } from "@/lib/api/pki-save-ops";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { DistinguishedNameFields } from "./PkiFields";
import { usePkiProblemText } from "./usePkiProblemText";

interface X509DefaultsModalProps extends FormDialogHandlers {
  open: boolean;
  current: PKIX509Defaults;
}

export function X509DefaultsModal({ open, onOpenChange, onSuccess, current }: X509DefaultsModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());
  const [form, setForm] = useState(() => x509DefaultsForm(current));

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={Settings}
      title={t("x509.title")}
      description={t("x509.description")}
      submitLabel={tc("saveChanges")}
      savingLabel={tc("saving")}
      saving={saving}
      error={error}
      onSubmit={() =>
        save(x509DefaultsProblem(form), () => pkiService.updateX509Defaults(current, form), tc("saveFailed"))
      }
    >
      <DistinguishedNameFields
        idPrefix="x509"
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        saving={saving}
      />
    </FormDialog>
  );
}
