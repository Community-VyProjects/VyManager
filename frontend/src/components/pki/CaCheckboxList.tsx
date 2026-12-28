"use client";

import { useTranslations } from "next-intl";
import { ValueChecks } from "@/components/network/ValueFieldControls";
import type { PkiNames } from "@/lib/pick-lists";

/** A `ca-certificate` multi leaf: one checkbox per CA of the PKI. */
export function CaCheckboxList({
  id,
  label,
  values,
  onChange,
  pki,
  disabled,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  pki: PkiNames;
  disabled?: boolean;
}) {
  const t = useTranslations("pki");
  return (
    <ValueChecks
      id={id}
      label={label}
      values={pki.cas}
      selected={values}
      onChange={onChange}
      disabled={disabled}
      emptyText={pki.loaded ? t("shared.noCas") : undefined}
    />
  );
}
