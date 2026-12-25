"use client";

import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Copy, Check, Eye, EyeOff, Loader2, ShieldCheck, FileText, Key, Terminal, Lock, type LucideIcon } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { answeredMessage } from "@/lib/api-error";
import { copyText } from "@/lib/clipboard";
import { MASKED_SECRET, type PKIItemKind } from "@/lib/api/pki-save-ops";
import { pkiService } from "@/lib/api/pki";
import type {
  PKICA,
  PKICertificate,
  PKIDH,
  PKIKeyPair,
  PKIOpenSSH,
  PKIOpenVPNSharedSecret,
} from "@/lib/api/pki";
import { formatPem, publicPemLabel, secretPemLabel, type PublicPemField } from "./pki-pem";

// ============================================================================
// Shared helpers
// ============================================================================

function CopyButton({ value }: { value: string }) {
  const t = useTranslations("pki");
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    if (!(await copyText(value))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [value]);

  return (
    <Button variant="ghost" size="sm" onClick={handleCopy} className="h-7 px-2 text-xs">
      {copied ? <Check className="h-3 w-3 mr-1 text-green-600" /> : <Copy className="h-3 w-3 mr-1" />}
      {copied ? t("detail.copied") : t("detail.copy")}
    </Button>
  );
}

function RevealableField({
  itemType,
  itemName,
  field,
  label,
  isMasked,
  canReveal,
  pemLabel,
}: {
  itemType: PKIItemKind;
  itemName: string;
  field: string;
  label: string;
  isMasked: boolean;
  canReveal: boolean;
  /** Armor label of the revealed value. */
  pemLabel: string;
}) {
  const t = useTranslations("pki");
  const [revealed, setRevealed] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleReveal = async () => {
    if (revealed) {
      setRevealed(false);
      setValue(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const val = await pkiService.revealValue(itemType, itemName, field);
      if (!val) {
        setError(t("detail.revealFailed"));
        return;
      }
      setValue(val);
      setRevealed(true);
    } catch (err) {
      setError(answeredMessage(err, t("detail.revealFailed")));
    } finally {
      setLoading(false);
    }
  };

  if (!isMasked) return null;

  // Without write permission the route refuses: say the value is stored, offer no Reveal.
  if (!canReveal) {
    return (
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("shared.present")}</Badge>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex items-center gap-1">
          {revealed && value && <CopyButton value={formatPem(value, pemLabel)} />}
          <Button variant="outline" size="sm" onClick={handleReveal} className="h-7 px-2 text-xs" disabled={loading}>
            {loading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : revealed ? (
              <><EyeOff className="h-3 w-3 mr-1" />{t("detail.hide")}</>
            ) : (
              <><Eye className="h-3 w-3 mr-1" />{t("detail.reveal")}</>
            )}
          </Button>
        </div>
      </div>
      <FormErrorLine message={error} />
      {revealed && value && (
        <pre className="text-xs font-mono bg-muted rounded-md p-3 max-h-48 overflow-auto break-all whitespace-pre-wrap border">
          {formatPem(value, pemLabel)}
        </pre>
      )}
    </div>
  );
}

function ValueField({ label, value, pemField }: { label: string; value: string | null | undefined; pemField?: PublicPemField }) {
  if (!value || value === MASKED_SECRET) return null;

  const formatted = pemField ? formatPem(value, publicPemLabel(pemField)) : value;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <CopyButton value={formatted} />
      </div>
      <pre className="text-xs font-mono bg-muted rounded-md p-3 max-h-48 overflow-auto break-all whitespace-pre-wrap border">
        {formatted}
      </pre>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <span className="text-xs text-muted-foreground">{label}</span>
      <p className="text-sm mt-0.5">{value}</p>
    </div>
  );
}

// ============================================================================
// Detail content for each PKI entity type
// ============================================================================

function CADetail({ item, canReveal }: { item: PKICA; canReveal: boolean }) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  return (
    <div className="space-y-4">
      <DetailRow label={tc("description")} value={item.description} />
      <div className="flex flex-wrap gap-1.5">
        {item.revoke && <Badge variant="destructive">{t("shared.revoked")}</Badge>}
        {item.system_install && <Badge variant="outline">{t("shared.systemInstall")}</Badge>}
        {item.password_protected && <Badge variant="outline">{t("shared.passwordProtected")}</Badge>}
        {item.crl?.length > 0 && <Badge variant="outline">{t("shared.crlCount", { count: item.crl.length })}</Badge>}
      </div>
      <Separator />
      {item.certificate && item.certificate !== MASKED_SECRET && (
        <ValueField label={t("shared.certificate")} value={item.certificate} pemField="certificate" />
      )}
      <RevealableField
        canReveal={canReveal}
        itemType="ca"
        itemName={item.name}
        field="private_key"
        label={t("shared.privateKey")}
        isMasked={!!item.private_key}
        pemLabel={secretPemLabel("ca", item)}
      />
      {item.crl?.length > 0 && (
        <div className="space-y-2">
          <span className="text-sm font-medium">{t("detail.crlEntries", { count: item.crl.length })}</span>
          {item.crl.map((c, i) => {
            const formattedCrl = formatPem(c, publicPemLabel("crl"));
            return (
            <div key={i} className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t("detail.crlNumber", { number: String(i + 1) })}</span>
                <CopyButton value={formattedCrl} />
              </div>
              <pre className="text-xs font-mono bg-muted rounded-md p-3 break-all whitespace-pre-wrap max-h-32 overflow-auto border">
                {formattedCrl}
              </pre>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CertDetail({ item, canReveal }: { item: PKICertificate; canReveal: boolean }) {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  return (
    <div className="space-y-4">
      <DetailRow label={tc("description")} value={item.description} />
      <div className="flex flex-wrap gap-1.5">
        {item.acme ? (
          <Badge variant="secondary" className="bg-blue-500/10 text-blue-600">ACME</Badge>
        ) : (
          <Badge variant="secondary">{t("shared.manual")}</Badge>
        )}
        {item.revoke && <Badge variant="destructive">{t("shared.revoked")}</Badge>}
        {item.password_protected && <Badge variant="outline">{t("shared.passwordProtected")}</Badge>}
      </div>
      <Separator />
      {item.certificate && item.certificate !== MASKED_SECRET && (
        <ValueField label={t("shared.certificate")} value={item.certificate} pemField="certificate" />
      )}
      <RevealableField
        canReveal={canReveal}
        itemType="certificate"
        itemName={item.name}
        field="private_key"
        label={t("shared.privateKey")}
        isMasked={!!item.private_key}
        pemLabel={secretPemLabel("certificate", item)}
      />
      {item.acme && (
        <>
          <Separator />
          <div className="space-y-3">
            <span className="text-sm font-medium">{t("detail.acmeConfig")}</span>
            <div className="grid grid-cols-2 gap-3">
              {item.acme.domain_names?.length > 0 && (
                <div className="col-span-2">
                  <span className="text-xs text-muted-foreground">{t("detail.domains")}</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {item.acme.domain_names.map((d) => (
                      <Badge key={d} variant="secondary" className="text-xs">{d}</Badge>
                    ))}
                  </div>
                </div>
              )}
              <DetailRow label={t("shared.email")} value={item.acme.email} />
              <DetailRow label={t("shared.listenAddress")} value={item.acme.listen_address} />
              <DetailRow label={t("shared.rsaKeySize")} value={item.acme.rsa_key_size} />
              {item.acme.url && (
                <div className="col-span-2">
                  <span className="text-xs text-muted-foreground">URL</span>
                  <p className="text-sm mt-0.5 break-all">{item.acme.url}</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function KeyPairDetail({ item, canReveal }: { item: PKIKeyPair; canReveal: boolean }) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {item.password_protected && <Badge variant="outline">{t("shared.passwordProtected")}</Badge>}
      </div>
      {item.public_key && item.public_key !== MASKED_SECRET && (
        <ValueField label={t("shared.publicKey")} value={item.public_key} pemField="public_key" />
      )}
      <RevealableField
        canReveal={canReveal}
        itemType="key_pair"
        itemName={item.name}
        field="private_key"
        label={t("shared.privateKey")}
        isMasked={!!item.private_key}
        pemLabel={secretPemLabel("key_pair", item)}
      />
    </div>
  );
}

function DHDetail({ item, canReveal }: { item: PKIDH; canReveal: boolean }) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-4">
      <RevealableField
        canReveal={canReveal}
        itemType="dh"
        itemName={item.name}
        field="parameters"
        label={t("shared.dhParameters")}
        isMasked={!!item.parameters}
        pemLabel={secretPemLabel("dh", item)}
      />
    </div>
  );
}

function OpenSSHDetail({ item, canReveal }: { item: PKIOpenSSH; canReveal: boolean }) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {item.public_type && <Badge variant="secondary">{item.public_type}</Badge>}
        {item.password_protected && <Badge variant="outline">{t("shared.passwordProtected")}</Badge>}
      </div>
      {item.public_key && item.public_key !== MASKED_SECRET && (
        <ValueField label={t("shared.publicKey")} value={item.public_type ? `${item.public_type} ${item.public_key}` : item.public_key} />
      )}
      <RevealableField
        canReveal={canReveal}
        itemType="openssh"
        itemName={item.name}
        field="private_key"
        label={t("shared.privateKey")}
        isMasked={!!item.private_key}
        pemLabel={secretPemLabel("openssh", item)}
      />
    </div>
  );
}

function OpenVPNDetail({ item, canReveal }: { item: PKIOpenVPNSharedSecret; canReveal: boolean }) {
  const t = useTranslations("pki");
  return (
    <div className="space-y-4">
      <DetailRow label={t("shared.version")} value={item.version} />
      <RevealableField
        canReveal={canReveal}
        itemType="openvpn"
        itemName={item.name}
        field="key"
        label={t("detail.sharedSecretKey")}
        isMasked={!!item.key}
        pemLabel={secretPemLabel("openvpn", item)}
      />
    </div>
  );
}

// ============================================================================
// Discriminated union for the sheet's viewing item
// ============================================================================

export type PKIViewingItem =
  | { type: "ca"; item: PKICA }
  | { type: "certificate"; item: PKICertificate }
  | { type: "dh"; item: PKIDH }
  | { type: "key_pair"; item: PKIKeyPair }
  | { type: "openssh"; item: PKIOpenSSH }
  | { type: "openvpn"; item: PKIOpenVPNSharedSecret };

const TYPE_ICONS: Record<PKIItemKind, LucideIcon> = {
  ca: ShieldCheck,
  certificate: FileText,
  dh: Key,
  key_pair: Key,
  openssh: Terminal,
  openvpn: Lock,
};

// ============================================================================
// Main sheet component
// ============================================================================

interface PKIDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewing: PKIViewingItem;
  /** The reveal route takes PKI write permission; without it the control could only fail. */
  canReveal: boolean;
}

export function PKIDetailSheet({ open, onOpenChange, viewing, canReveal }: PKIDetailSheetProps) {
  const t = useTranslations("pki");
  const Icon = TYPE_ICONS[viewing.type];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-lg w-full overflow-y-auto">
        <SheetHeader>
          <div className="flex items-center gap-2">
            <Icon className="h-5 w-5 text-muted-foreground" />
            <SheetTitle>{viewing.item.name}</SheetTitle>
          </div>
          <SheetDescription>{t(`itemTypes.${viewing.type}`)}</SheetDescription>
        </SheetHeader>
        <Separator className="my-4" />
        {viewing.type === "ca" && <CADetail item={viewing.item} canReveal={canReveal} />}
        {viewing.type === "certificate" && <CertDetail item={viewing.item} canReveal={canReveal} />}
        {viewing.type === "dh" && <DHDetail item={viewing.item} canReveal={canReveal} />}
        {viewing.type === "key_pair" && <KeyPairDetail item={viewing.item} canReveal={canReveal} />}
        {viewing.type === "openssh" && <OpenSSHDetail item={viewing.item} canReveal={canReveal} />}
        {viewing.type === "openvpn" && <OpenVPNDetail item={viewing.item} canReveal={canReveal} />}
      </SheetContent>
    </Sheet>
  );
}
