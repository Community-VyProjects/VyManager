"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { pkiService, type PKICA, type PKIX509Defaults } from "@/lib/api/pki";
import {
  KEEP,
  NEW_KEY,
  caProblem,
  generateKeyProblem,
  generateKeyRequest,
  generateSubjectProblem,
  generateSubjectRequest,
  nameProblem,
  newSubject,
  splitCrlList,
  type CAForm,
} from "@/lib/api/pki-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { GenerateKeyFields, SubjectFields } from "./PkiFields";
import { PkiModeTabs, type PkiMode } from "./PkiModeTabs";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";
import { usePkiProblemText } from "./usePkiProblemText";

interface CAModalProps extends FormDialogHandlers {
  open: boolean;
  /** null for Add. */
  existing: PKICA | null;
  x509Defaults: PKIX509Defaults;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function CAModal({ open, onOpenChange, onSuccess, existing, x509Defaults, existingNames }: CAModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = useFormSave({ onOpenChange, onSuccess }, usePkiProblemText());

  const [mode, setMode] = useState<PkiMode>("import");
  const [name, setName] = useState("");
  const [form, setForm] = useState<Omit<CAForm, "crl">>(() => ({
    certificate: KEEP,
    description: existing?.description ?? "",
    privateKey: KEEP,
    passwordProtected: existing?.password_protected ?? false,
    revoke: existing?.revoke ?? false,
    systemInstall: existing?.system_install ?? false,
  }));
  const [crl, setCrl] = useState(() => existing?.crl.join("\n") ?? "");
  const [key, setKey] = useState(NEW_KEY);
  const [subject, setSubject] = useState(() => newSubject(x509Defaults, "3650"));

  const update = (patch: Partial<CAForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const handleSubmit = () => {
    if (existing) {
      const next = { ...form, crl: splitCrlList(crl) };
      return save(caProblem(next), () => pkiService.updateCA(existing.name, existing, next), tc("saveFailed"));
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      return save(
        badName ?? generateSubjectProblem(subject) ?? generateKeyProblem(key),
        () =>
          pkiService.generateCA({
            name: name.trim(),
            ...generateKeyRequest(key),
            ...generateSubjectRequest(subject),
            revoke: form.revoke,
            system_install: form.systemInstall,
          }),
        t("shared.generationFailed"),
      );
    }
    const created = { ...form, crl: splitCrlList(crl) };
    return save(badName ?? caProblem(created), () => pkiService.createCA(name.trim(), created), tc("saveFailed"));
  };

  const importFields = (
    <>
      <PKIStoredValueField
        id="ca-cert"
        label={t("shared.certificatePem")}
        value={form.certificate}
        onChange={(certificate) => update({ certificate })}
        stored={!!existing?.certificate}
        placeholder={pemHeader("CERTIFICATE")}
      />
      <TextField
        id="ca-desc"
        label={tc("description")}
        value={form.description}
        onChange={(description) => update({ description })}
      />
      <PKIStoredValueField
        id="ca-key"
        label={t("shared.privateKeyPem")}
        value={form.privateKey}
        onChange={(privateKey) => update({ privateKey })}
        stored={!!existing?.private_key}
        placeholder={pemHeader("PRIVATE KEY")}
      />
      <CheckField
        id="ca-pwd"
        label={t("shared.passwordProtected")}
        checked={form.passwordProtected}
        onChange={(passwordProtected) => update({ passwordProtected })}
      />
      <div className="space-y-2">
        <Label htmlFor="ca-crl">{t("ca.crl")}</Label>
        <Textarea
          id="ca-crl"
          value={crl}
          onChange={(e) => setCrl(e.target.value)}
          placeholder={pemHeader("X509 CRL")}
          className="font-mono text-xs"
          rows={3}
        />
      </div>
    </>
  );

  const generating = !existing && mode === "generate";
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={ShieldCheck}
      title={existing ? t("ca.titleEdit") : t("ca.titleAdd")}
      description={existing ? t("ca.editing", { name: existing.name }) : t("ca.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : generating ? t("ca.generateButton") : t("ca.importButton")}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        importFields
      ) : (
        <>
          <TextField id="ca-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-ca" })} />
          <PkiModeTabs
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              clearError();
            }}
            importFields={importFields}
            generateFields={
              <>
                <SubjectFields
                  idPrefix="ca-gen"
                  form={subject}
                  onChange={setSubject}
                  commonNameExample={t("ca.commonNameExample")}
                  saving={saving}
                />
                <GenerateKeyFields idPrefix="ca-gen" form={key} onChange={setKey} saving={saving} />
              </>
            }
          />
        </>
      )}
      <CheckField
        id="ca-revoke"
        label={t("shared.revoke")}
        checked={form.revoke}
        onChange={(revoke) => update({ revoke })}
      />
      <CheckField
        id="ca-system-install"
        label={t("shared.systemInstall")}
        checked={form.systemInstall}
        onChange={(systemInstall) => update({ systemInstall })}
      />
    </FormDialog>
  );
}
