"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Key } from "lucide-react";
import { pkiService, type PKIDH } from "@/lib/api/pki";
import { dhProblem, KEEP, KEY_SIZES, nameProblem, type StoredValue } from "@/lib/api/pki-save-ops";
import { TextField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { KeySizeSelect } from "./PkiFields";
import { PkiModeTabs, type PkiMode } from "./PkiModeTabs";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";
import { usePkiProblemText } from "./usePkiProblemText";

interface DHModalProps extends FormDialogHandlers {
  open: boolean;
  /** null for Add. */
  existing: PKIDH | null;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function DHModal({ open, onOpenChange, onSuccess, existing, existingNames }: DHModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());

  const [mode, setMode] = useState<PkiMode>("import");
  const [name, setName] = useState("");
  const [parameters, setParameters] = useState<StoredValue>(KEEP);
  const [keySize, setKeySize] = useState(KEY_SIZES.rsa[0]);

  const handleSubmit = () => {
    if (existing) {
      return save(dhProblem({ parameters }), () => pkiService.updateDH(existing.name, existing, { parameters }), tc("saveFailed"));
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      return save(
        badName,
        () => pkiService.generateDH({ name: name.trim(), key_size: Number(keySize) }),
        t("shared.generationFailed"),
      );
    }
    return save(
      badName ?? dhProblem({ parameters }),
      () => pkiService.createDH(name.trim(), { parameters }),
      tc("saveFailed"),
    );
  };

  const importFields = (
    <PKIStoredValueField
      id="dh-params"
      label={t("dh.parametersPem")}
      value={parameters}
      onChange={setParameters}
      stored={!!existing?.parameters}
      placeholder={pemHeader("DH PARAMETERS")}
      rows={6}
    />
  );

  const generating = !existing && mode === "generate";
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={Key}
      title={existing ? t("dh.titleEdit") : t("dh.titleAdd")}
      description={existing ? t("dh.editing", { name: existing.name }) : t("dh.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : generating ? t("dh.generateButton") : t("dh.importButton")}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        importFields
      ) : (
        <>
          <TextField id="dh-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-dh" })} />
          <PkiModeTabs
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              clearError();
            }}
            importFields={importFields}
            generateFields={
              <>
                <KeySizeSelect
                  id="dh-gen-size"
                  label={t("shared.keySize")}
                  keyType="rsa"
                  value={keySize}
                  onChange={setKeySize}
                  saving={saving}
                />
                <p className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-600">
                  {t("dh.generationWarning")}
                </p>
              </>
            }
          />
        </>
      )}
    </FormDialog>
  );
}
