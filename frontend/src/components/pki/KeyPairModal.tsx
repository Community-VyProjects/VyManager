"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Key } from "lucide-react";
import { pkiService, type PKIKeyPair } from "@/lib/api/pki";
import {
  KEEP,
  NEW_KEY,
  generateKeyProblem,
  generateKeyRequest,
  keyPairProblem,
  nameProblem,
  type KeyPairForm,
} from "@/lib/api/pki-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { GenerateKeyFields } from "./PkiFields";
import { PkiModeTabs, type PkiMode } from "./PkiModeTabs";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";
import { usePkiProblemText } from "./usePkiProblemText";

interface KeyPairModalProps extends FormDialogHandlers {
  open: boolean;
  /** null for Add. */
  existing: PKIKeyPair | null;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function KeyPairModal({ open, onOpenChange, onSuccess, existing, existingNames }: KeyPairModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());

  const [mode, setMode] = useState<PkiMode>("import");
  const [name, setName] = useState("");
  const [form, setForm] = useState<KeyPairForm>(() => ({
    privateKey: KEEP,
    publicKey: KEEP,
    passwordProtected: existing?.password_protected ?? false,
  }));
  const [key, setKey] = useState(NEW_KEY);

  const update = (patch: Partial<KeyPairForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const handleSubmit = () => {
    if (existing) {
      return save(
        keyPairProblem(form),
        () => pkiService.updateKeyPair(existing.name, existing, form),
        tc("saveFailed"),
      );
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      return save(
        badName ?? generateKeyProblem(key),
        () => pkiService.generateKeyPair({ name: name.trim(), ...generateKeyRequest(key) }),
        t("shared.generationFailed"),
      );
    }
    return save(
      badName ?? keyPairProblem(form),
      () => pkiService.createKeyPair(name.trim(), form),
      tc("saveFailed"),
    );
  };

  const importFields = (
    <>
      <PKIStoredValueField
        id="kp-private"
        label={t("shared.privateKeyPem")}
        value={form.privateKey}
        onChange={(privateKey) => update({ privateKey })}
        stored={!!existing?.private_key}
        placeholder={pemHeader("PRIVATE KEY")}
      />
      <PKIStoredValueField
        id="kp-public"
        label={t("shared.publicKeyPem")}
        value={form.publicKey}
        onChange={(publicKey) => update({ publicKey })}
        stored={!!existing?.public_key}
        placeholder={pemHeader("PUBLIC KEY")}
      />
      <CheckField
        id="kp-pwd"
        label={t("shared.passwordProtected")}
        checked={form.passwordProtected}
        onChange={(passwordProtected) => update({ passwordProtected })}
      />
    </>
  );

  const generating = !existing && mode === "generate";
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={Key}
      title={existing ? t("keyPair.titleEdit") : t("keyPair.titleAdd")}
      description={existing ? t("keyPair.editing", { name: existing.name }) : t("keyPair.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : generating ? t("keyPair.generateButton") : t("keyPair.importButton")}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        importFields
      ) : (
        <>
          <TextField id="kp-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-key-pair" })} />
          <PkiModeTabs
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              clearError();
            }}
            importFields={importFields}
            generateFields={<GenerateKeyFields idPrefix="kp-gen" form={key} onChange={setKey} saving={saving} />}
          />
        </>
      )}
    </FormDialog>
  );
}
