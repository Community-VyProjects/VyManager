"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Terminal } from "lucide-react";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { pkiService, type PKICapabilities, type PKIOpenSSH } from "@/lib/api/pki";
import {
  KEEP,
  KEY_SIZES,
  nameProblem,
  openSSHProblem,
  withDefaultPublicType,
  type OpenSSHForm,
} from "@/lib/api/pki-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { KeySizeSelect } from "./PkiFields";
import { PkiModeTabs, type PkiMode } from "./PkiModeTabs";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";
import { usePkiProblemText } from "./usePkiProblemText";

interface OpenSSHModalProps extends FormDialogHandlers {
  open: boolean;
  /** null for Add. */
  existing: PKIOpenSSH | null;
  capabilities: PKICapabilities;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function OpenSSHModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  capabilities,
  existingNames,
}: OpenSSHModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());
  const publicTypes = capabilities.features.openssh.public_types;

  const [mode, setMode] = useState<PkiMode>("import");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<OpenSSHForm>(() => ({
    privateKey: KEEP,
    publicKey: KEEP,
    publicType: existing?.public_type ?? "",
    passwordProtected: existing?.password_protected ?? false,
  }));
  const [keySize, setKeySize] = useState(KEY_SIZES.rsa[0]);
  // The picker shows the default the save will send (only while a public key is set or kept).
  const form = withDefaultPublicType(existing, draft, publicTypes);

  const update = (patch: Partial<OpenSSHForm>) => setDraft((prev) => ({ ...prev, ...patch }));

  const handleSubmit = () => {
    if (existing) {
      return save(
        openSSHProblem(existing, form),
        () => pkiService.updateOpenSSH(existing.name, existing, form),
        tc("saveFailed"),
      );
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      return save(
        badName,
        () => pkiService.generateOpenSSH({ name: name.trim(), key_size: Number(keySize) }),
        t("shared.generationFailed"),
      );
    }
    return save(
      badName ?? openSSHProblem(null, form),
      () => pkiService.createOpenSSH(name.trim(), form),
      tc("saveFailed"),
    );
  };

  const importFields = (
    <>
      <PKIStoredValueField
        id="ssh-private"
        label={t("shared.privateKeyPem")}
        value={form.privateKey}
        onChange={(privateKey) => update({ privateKey })}
        stored={!!existing?.private_key}
        placeholder={pemHeader("OPENSSH PRIVATE KEY")}
      />
      <PKIStoredValueField
        id="ssh-public"
        label={t("shared.publicKey")}
        value={form.publicKey}
        onChange={(publicKey) => update({ publicKey })}
        stored={!!existing?.public_key}
        placeholder={t("shared.eg", { value: "ssh-rsa AAAAB3NzaC1yc2E... user@host" })}
        rows={3}
      />
      <div className="space-y-2">
        <Label htmlFor="ssh-type">{t("openssh.publicKeyType")}</Label>
        <NamedListSelect
          id="ssh-type"
          value={form.publicType}
          names={publicTypes}
          onValueChange={(publicType) => update({ publicType })}
          disabled={saving}
        />
      </div>
      <CheckField
        id="ssh-pwd"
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
      icon={Terminal}
      title={existing ? t("openssh.titleEdit") : t("openssh.titleAdd")}
      description={existing ? t("openssh.editing", { name: existing.name }) : t("openssh.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : generating ? t("openssh.generateButton") : t("openssh.importButton")}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        importFields
      ) : (
        <>
          <TextField id="ssh-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-ssh-key" })} />
          <PkiModeTabs
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              clearError();
            }}
            importFields={importFields}
            generateFields={
              <KeySizeSelect
                id="ssh-gen-size"
                label={t("shared.rsaKeySize")}
                keyType="rsa"
                value={keySize}
                onChange={setKeySize}
                saving={saving}
              />
            }
          />
        </>
      )}
    </FormDialog>
  );
}
