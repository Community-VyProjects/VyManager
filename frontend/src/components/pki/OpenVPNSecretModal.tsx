"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { pkiService, type PKIOpenVPNSharedSecret } from "@/lib/api/pki";
import { KEEP, nameProblem, openVPNSecretProblem, type OpenVPNSecretForm } from "@/lib/api/pki-save-ops";
import { TextField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { PkiModeTabs, type PkiMode } from "./PkiModeTabs";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";
import { usePkiProblemText } from "./usePkiProblemText";

interface OpenVPNSecretModalProps extends FormDialogHandlers {
  open: boolean;
  /** null for Add. */
  existing: PKIOpenVPNSharedSecret | null;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function OpenVPNSecretModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  existingNames,
}: OpenVPNSecretModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());

  const [mode, setMode] = useState<PkiMode>("import");
  const [name, setName] = useState("");
  const [form, setForm] = useState<OpenVPNSecretForm>(() => ({ key: KEEP, version: existing?.version ?? "" }));

  const update = (patch: Partial<OpenVPNSecretForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const handleSubmit = () => {
    if (existing) {
      return save(
        openVPNSecretProblem(form),
        () => pkiService.updateOpenVPNSecret(existing.name, existing, form),
        tc("saveFailed"),
      );
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      return save(badName, () => pkiService.generateOpenVPNSecret(name.trim()), t("shared.generationFailed"));
    }
    return save(
      badName ?? openVPNSecretProblem(form),
      () => pkiService.createOpenVPNSecret(name.trim(), form),
      tc("saveFailed"),
    );
  };

  const importFields = (
    <>
      <PKIStoredValueField
        id="ovpn-key"
        label={t("shared.key")}
        value={form.key}
        onChange={(key) => update({ key })}
        stored={!!existing?.key}
        placeholder={pemHeader("OpenVPN Static key V1")}
        rows={6}
      />
      <TextField
        id="ovpn-version"
        label={t("shared.version")}
        value={form.version}
        onChange={(version) => update({ version })}
        placeholder={t("shared.eg", { value: "1" })}
      />
    </>
  );

  const generating = !existing && mode === "generate";
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={Lock}
      title={existing ? t("openvpn.titleEdit") : t("openvpn.titleAdd")}
      description={existing ? t("openvpn.editing", { name: existing.name }) : t("openvpn.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : generating ? t("openvpn.generateButton") : t("openvpn.importButton")}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        importFields
      ) : (
        <>
          <TextField id="ovpn-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-secret" })} />
          <PkiModeTabs
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              clearError();
            }}
            importFields={importFields}
            generateFields={null}
          />
        </>
      )}
    </FormDialog>
  );
}
