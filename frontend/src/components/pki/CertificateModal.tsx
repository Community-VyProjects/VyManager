"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileText } from "lucide-react";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  pkiService,
  type PKICA,
  type PKICapabilities,
  type PKICertificate,
  type PKIX509Defaults,
} from "@/lib/api/pki";
import {
  KEEP,
  NEW_KEY,
  acmeCreateForm,
  certificateProblem,
  generateKeyProblem,
  generateKeyRequest,
  generateSubjectProblem,
  generateSubjectRequest,
  nameProblem,
  newSubject,
  sanProblem,
  signingCAProblem,
  splitList,
  type CertificateForm,
} from "@/lib/api/pki-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { GenerateKeyFields, SubjectFields } from "./PkiFields";
import { PkiFormDialog, usePkiSave, type PkiDialogProps } from "./PkiFormDialog";
import { PKIStoredValueField } from "./PKIStoredValueField";
import { pemHeader } from "./pki-pem";

type Mode = "manual" | "acme" | "generate";

interface CertificateModalProps extends PkiDialogProps {
  /** null for Add. */
  existing: PKICertificate | null;
  capabilities: PKICapabilities;
  availableCAs: PKICA[];
  x509Defaults: PKIX509Defaults;
  /** Names already configured (Add refuses them). */
  existingNames: string[];
}

export function CertificateModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  capabilities,
  availableCAs,
  x509Defaults,
  existingNames,
}: CertificateModalProps) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const { saving, error, clearError, save } = usePkiSave({ onOpenChange, onSuccess });
  const { rsa_key_sizes: acmeKeySizes, listen_address_ipv6: listenIpv6 } = capabilities.features.acme;

  const [mode, setMode] = useState<Mode>("manual");
  const [name, setName] = useState("");
  const [form, setForm] = useState<Omit<CertificateForm, "domainNames">>(() => ({
    certificate: KEEP,
    description: existing?.description ?? "",
    privateKey: KEEP,
    passwordProtected: existing?.password_protected ?? false,
    revoke: existing?.revoke ?? false,
    // An edit can turn ACME on or off; an Add sends it from the ACME tab only.
    acme: !!existing?.acme,
    email: existing?.acme?.email ?? "",
    listenAddress: existing?.acme?.listen_address ?? "",
    rsaKeySize: existing?.acme?.rsa_key_size ?? "",
    url: existing?.acme?.url ?? "",
  }));
  const [domainNames, setDomainNames] = useState(() => existing?.acme?.domain_names.join(", ") ?? "");
  const [caName, setCaName] = useState("");
  const [key, setKey] = useState(NEW_KEY);
  const [subject, setSubject] = useState(() => newSubject(x509Defaults, "365"));
  const [sans, setSans] = useState("");

  const update = (patch: Partial<CertificateForm>) => setForm((prev) => ({ ...prev, ...patch }));

  // Signing needs the CA's certificate and its unencrypted private key.
  const signableCAs = availableCAs.filter((ca) => ca.certificate && ca.private_key && !ca.password_protected);
  const generating = !existing && mode === "generate";

  const handleSubmit = () => {
    const entered: CertificateForm = { ...form, domainNames: splitList(domainNames) };
    if (existing) {
      return save(
        certificateProblem(entered, listenIpv6),
        () => pkiService.updateCertificate(existing.name, existing, entered),
        tc("saveFailed"),
      );
    }
    const badName = nameProblem(name, existingNames);
    if (mode === "generate") {
      const altNames = splitList(sans);
      return save(
        badName ??
          signingCAProblem(caName) ??
          generateSubjectProblem(subject) ??
          sanProblem(altNames) ??
          generateKeyProblem(key),
        () =>
          pkiService.generateCertificate({
            name: name.trim(),
            ca_name: caName,
            ...generateKeyRequest(key),
            ...generateSubjectRequest(subject),
            subject_alt_names: altNames.length > 0 ? altNames : undefined,
          }),
        t("shared.generationFailed"),
      );
    }
    const created = mode === "acme" ? acmeCreateForm(entered) : entered;
    return save(
      badName ?? certificateProblem(created, listenIpv6),
      () => pkiService.createCertificate(name.trim(), created),
      tc("saveFailed"),
    );
  };

  const manualFields = (
    <>
      <PKIStoredValueField
        id="cert-pem"
        label={t("shared.certificatePem")}
        value={form.certificate}
        onChange={(certificate) => update({ certificate })}
        stored={!!existing?.certificate}
        placeholder={pemHeader("CERTIFICATE")}
      />
      <TextField
        id="cert-desc"
        label={tc("description")}
        value={form.description}
        onChange={(description) => update({ description })}
        placeholder={tc("optionalDescription")}
      />
      <PKIStoredValueField
        id="cert-key"
        label={t("shared.privateKeyPem")}
        value={form.privateKey}
        onChange={(privateKey) => update({ privateKey })}
        stored={!!existing?.private_key}
        placeholder={pemHeader("PRIVATE KEY")}
      />
      <CheckField
        id="cert-pwd"
        label={t("shared.passwordProtected")}
        checked={form.passwordProtected}
        onChange={(passwordProtected) => update({ passwordProtected })}
      />
      <CheckField
        id="cert-revoke"
        label={t("shared.revoke")}
        checked={form.revoke}
        onChange={(revoke) => update({ revoke })}
      />
    </>
  );

  const acmeFields = (
    <>
      <TextField
        id="acme-domains"
        label={t("cert.domainNames")}
        value={domainNames}
        onChange={setDomainNames}
        placeholder={t("shared.eg", { value: "example.com, www.example.com" })}
      />
      <TextField
        id="acme-email"
        label={t("shared.email")}
        value={form.email}
        onChange={(email) => update({ email })}
        placeholder={t("shared.eg", { value: "admin@example.com" })}
      />
      <TextField
        id="acme-listen"
        label={t("shared.listenAddress")}
        value={form.listenAddress}
        onChange={(listenAddress) => update({ listenAddress })}
        placeholder={listenIpv6 ? t("cert.listenIpv4or6") : t("cert.listenIpv4")}
      />
      <div className="space-y-2">
        <Label htmlFor="acme-rsa">{t("shared.rsaKeySize")}</Label>
        <NamedListSelect
          id="acme-rsa"
          value={form.rsaKeySize}
          names={acmeKeySizes}
          onValueChange={(rsaKeySize) => update({ rsaKeySize })}
          noneLabel={tc("default")}
          disabled={saving}
        />
      </div>
      <TextField
        id="acme-url"
        label={t("cert.acmeUrl")}
        value={form.url}
        onChange={(url) => update({ url })}
        placeholder={t("shared.eg", { value: "https://acme-v02.api.letsencrypt.org/directory" })}
      />
    </>
  );

  const generateFields = (
    <>
      {signableCAs.length > 0 ? (
        <div className="space-y-2">
          <Label htmlFor="cert-gen-ca">{t("cert.signingCA")}</Label>
          <Select value={caName} onValueChange={setCaName} disabled={saving}>
            <SelectTrigger id="cert-gen-ca">
              <SelectValue placeholder={t("cert.selectCA")} />
            </SelectTrigger>
            <SelectContent>
              {signableCAs.map((ca) => (
                <SelectItem key={ca.name} value={ca.name}>{ca.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <p className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-600">
          {t("cert.noSignableCAs")}
        </p>
      )}
      <SubjectFields
        idPrefix="cert-gen"
        form={subject}
        onChange={setSubject}
        commonNameExample="server.example.com"
        saving={saving}
      />
      <TextField
        id="cert-gen-sans"
        label={t("cert.sans")}
        value={sans}
        onChange={setSans}
        placeholder={t("shared.eg", { value: "server.example.com, 10.0.0.1, *.example.com" })}
      />
      <GenerateKeyFields idPrefix="cert-gen" form={key} onChange={setKey} saving={saving} />
    </>
  );

  const submitLabels: Record<Mode, string> = {
    manual: t("cert.importButton"),
    acme: t("cert.createAcmeButton"),
    generate: t("cert.generateButton"),
  };

  return (
    <PkiFormDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={FileText}
      title={existing ? t("cert.titleEdit") : t("cert.titleAdd")}
      description={existing ? t("cert.editing", { name: existing.name }) : t("cert.importOrGenerate")}
      submitLabel={existing ? tc("saveChanges") : submitLabels[mode]}
      savingLabel={generating ? t("shared.generating") : tc("saving")}
      submitDisabled={generating && signableCAs.length === 0}
      saving={saving}
      error={error}
      onSubmit={handleSubmit}
    >
      {existing ? (
        <>
          {manualFields}
          <CheckField
            id="cert-acme"
            label={t("cert.acmeEnabled")}
            checked={form.acme}
            onChange={(acme) => update({ acme })}
          />
          {form.acme && acmeFields}
        </>
      ) : (
        <>
          <TextField id="cert-name" label={tc("name")} value={name} onChange={setName} placeholder={t("shared.eg", { value: "my-cert" })} />
          <Tabs
            value={mode}
            onValueChange={(v) => {
              setMode(v as Mode);
              clearError();
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="manual" className="flex-1">{t("shared.import")}</TabsTrigger>
              <TabsTrigger value="acme" className="flex-1">ACME</TabsTrigger>
              <TabsTrigger value="generate" className="flex-1">{t("shared.generate")}</TabsTrigger>
            </TabsList>
            <TabsContent value="manual" className="mt-4 space-y-4">{manualFields}</TabsContent>
            <TabsContent value="acme" className="mt-4 space-y-4">{acmeFields}</TabsContent>
            <TabsContent value="generate" className="mt-4 space-y-4">{generateFields}</TabsContent>
          </Tabs>
        </>
      )}
    </PkiFormDialog>
  );
}
