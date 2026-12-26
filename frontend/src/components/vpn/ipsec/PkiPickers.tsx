"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { pkiService } from "@/lib/api/pki";
import { listedNames } from "@/lib/named-list-select-options";
import { isRefused } from "@/lib/refused-reads";
import { caughtMessage } from "@/lib/api-error";

/** The PKI names the pickers offer. */
export interface PkiPickLists {
  /** The PKI read succeeded, so an empty list means the PKI has none. */
  loaded: boolean;
  cas: string[];
  /** Certificates with their private key (x509 needs it). */
  certificates: string[];
  /** Key pairs with a private key (an RSA local key). */
  privateKeys: string[];
  /** Key pairs with a public key (an RSA remote key). */
  publicKeys: string[];
  /** DH parameter names. */
  dh: string[];
}

const NO_PKI: PkiPickLists = { loaded: false, cas: [], certificates: [], privateKeys: [], publicKeys: [], dh: [] };

/**
 * Reads the PKI names while the dialog is open. A refused read (403) leaves each picker with its
 * loaded value only and stays silent; any other failure is shown.
 */
export function usePkiPickLists(open: boolean): { pki: PkiPickLists; pkiError: string | null } {
  const t = useTranslations("ipsec");
  const [pki, setPki] = useState<PkiPickLists>(NO_PKI);
  const [pkiError, setPkiError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    pkiService.getConfig().then(
      (config) => {
        if (!active) return;
        setPki({
          loaded: true,
          cas: config.ca.map((item) => item.name),
          certificates: config.certificates.filter((item) => !!item.private_key).map((item) => item.name),
          privateKeys: config.key_pairs.filter((item) => !!item.private_key).map((item) => item.name),
          publicKeys: config.key_pairs.filter((item) => !!item.public_key).map((item) => item.name),
          dh: config.dh.map((item) => item.name),
        });
        setPkiError(null);
      },
      (err: unknown) => {
        if (active) setPkiError(isRefused(err) ? null : caughtMessage(err, t("modal.loadPkiFailed")));
      },
    );
    return () => {
      active = false;
    };
  }, [open, t]);

  return { pki, pkiError };
}

interface CaCheckboxListProps {
  idPrefix: string;
  values: string[];
  onChange: (values: string[]) => void;
  pki: PkiPickLists;
}

/** The `x509 ca-certificate` multi leaf as a checkbox list of the PKI CAs (a stored one the PKI lacks stays listed). */
export function CaCheckboxList({ idPrefix, values, onChange, pki }: CaCheckboxListProps) {
  const t = useTranslations("ipsec");
  const names = values.reduce((all, name) => listedNames(all, name), pki.cas);
  const toggle = (name: string, checked: boolean) =>
    onChange(checked ? [...values, name] : values.filter((item) => item !== name));
  return (
    <div role="group" aria-labelledby={`${idPrefix}-label`} className="space-y-2">
      <p id={`${idPrefix}-label`} className="text-sm font-medium">{t("modal.caCertificate")}</p>
      {names.length === 0 ? (
        pki.loaded && <p className="text-xs text-muted-foreground">{t("modal.noCas")}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
          {names.map((name, i) => (
            <div key={name} className="flex items-center gap-2">
              <Checkbox
                id={`${idPrefix}-${i}`}
                checked={values.includes(name)}
                onCheckedChange={(v) => toggle(name, v === true)}
              />
              <Label htmlFor={`${idPrefix}-${i}`} className="cursor-pointer font-mono text-sm">{name}</Label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
