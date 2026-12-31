"use client";

/** The Encryption and TLS tabs of the OpenVPN dialog, and the wizard's encryption step (`quick`). */

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CaCheckboxList } from "@/components/pki/CaCheckboxList";
import { SelectField, ValueChecks } from "@/components/network/ValueFieldControls";
import {
  openvpnSecurityKind,
  openvpnShows,
  openvpnValues,
  type OpenvpnSecurityKind,
  type OpenvpnTlsKeyMode,
} from "@/lib/api/openvpn-save-ops";
import { ChipField, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

const SECURITY_KINDS: OpenvpnSecurityKind[] = ["psk", "tls"];
const TLS_KEY_MODES: Exclude<OpenvpnTlsKeyMode, "">[] = ["auth", "crypt"];

export function OpenvpnEncryptionFields({ form, update, capabilities, disabled }: OpenvpnFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const shows = openvpnShows(form, capabilities);

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        {shows.cipher && (
          <SelectField
            id="openvpn-cipher"
            label={t("fields.cipher")}
            value={form.cipher}
            names={openvpnValues(capabilities, "cipher")}
            onChange={(cipher) => update({ cipher })}
            noneLabel={tc("notSet")}
            disabled={disabled}
          />
        )}
        {shows.dataCiphersFallback && (
          <SelectField
            id="openvpn-data-ciphers-fallback"
            label={t("fields.dataCiphersFallback")}
            value={form.data_ciphers_fallback}
            names={openvpnValues(capabilities, "data_cipher_fallback")}
            onChange={(data_ciphers_fallback) => update({ data_ciphers_fallback })}
            noneLabel={tc("notSet")}
            disabled={disabled}
          />
        )}
        <SelectField
          id="openvpn-hash"
          label={t("fields.hash")}
          value={form.hash}
          names={openvpnValues(capabilities, "hash")}
          onChange={(hash) => update({ hash })}
          noneLabel={tc("notSet")}
          disabled={disabled}
        />
      </div>
      {shows.ncpCiphers && (
        <ValueChecks
          id="openvpn-ncp-ciphers"
          label={t("fields.ncpCiphers")}
          values={openvpnValues(capabilities, "ncp_cipher")}
          selected={form.ncp_ciphers}
          onChange={(ncp_ciphers) => update({ ncp_ciphers })}
          disabled={disabled}
        />
      )}
      {shows.dataCiphers && (
        <ValueChecks
          id="openvpn-data-ciphers"
          label={t("fields.dataCiphers")}
          values={openvpnValues(capabilities, "data_cipher")}
          selected={form.data_ciphers}
          onChange={(data_ciphers) => update({ data_ciphers })}
          disabled={disabled}
        />
      )}
    </>
  );
}

export function OpenvpnTlsFields({ form, update, capabilities, pki, disabled, quick }: OpenvpnFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const shows = openvpnShows(form, capabilities);
  const keyModeLabels = { auth: t("fields.tlsKeyModes.auth"), crypt: t("fields.tlsKeyModes.crypt") };
  const securityKinds = { psk: t("fields.securityPsk"), tls: t("tabs.tls") };

  return (
    <>
      {shows.security && (
        <div className="space-y-2">
          <Label htmlFor="openvpn-security">{t("fields.security")}</Label>
          {/* One of the two is required: the pick has no unset item. */}
          <Select
            value={openvpnSecurityKind(form)}
            onValueChange={(security) => update({ security: security as OpenvpnSecurityKind })}
            disabled={disabled}
          >
            <SelectTrigger id="openvpn-security">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SECURITY_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {securityKinds[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {shows.sharedSecret && (
        <SelectField
          id="openvpn-shared-secret"
          label={t("fields.sharedSecretKey")}
          value={form.shared_secret_key}
          names={pki.sharedSecrets}
          onChange={(shared_secret_key) => update({ shared_secret_key })}
          noneLabel={tc("none")}
          disabled={disabled}
        />
      )}

      {shows.tls && (
        <>
          <CaCheckboxList
            id="openvpn-tls-ca"
            label={t("fields.caCertificates")}
            values={form.tls_ca_certificates}
            onChange={(tls_ca_certificates) => update({ tls_ca_certificates })}
            pki={pki}
            disabled={disabled}
          />
          <div className="grid grid-cols-2 gap-4">
            <SelectField
              id="openvpn-tls-certificate"
              label={t("fields.certificate")}
              value={form.tls_certificate}
              names={pki.unlockedCertificates}
              onChange={(tls_certificate) => update({ tls_certificate })}
              noneLabel={tc("none")}
              disabled={disabled}
            />
            {shows.dhParams && (
              <SelectField
                id="openvpn-tls-dh"
                label={t("fields.dhParameters")}
                value={form.tls_dh_params}
                names={pki.dh}
                onChange={(tls_dh_params) => update({ tls_dh_params })}
                noneLabel={tc("none")}
                disabled={disabled}
              />
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <SelectField
              id="openvpn-tls-key-mode"
              label={t("fields.tlsKeyMode")}
              value={form.tls_key_mode}
              names={TLS_KEY_MODES}
              labels={keyModeLabels}
              onChange={(mode) => update(mode ? { tls_key_mode: mode as OpenvpnTlsKeyMode } : { tls_key_mode: "", tls_key: "" })}
              noneLabel={tc("none")}
              disabled={disabled}
            />
            {/* The key sits under the leaf picked beside it: it is editable only once one is picked. */}
            <SelectField
              id="openvpn-tls-key"
              label={t("fields.tlsKey")}
              value={form.tls_key}
              names={pki.sharedSecrets}
              onChange={(tls_key) => update({ tls_key })}
              noneLabel={tc("none")}
              disabled={disabled || !form.tls_key_mode}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            {shows.tlsRole && (
              <SelectField
                id="openvpn-tls-role"
                label={t("fields.tlsRole")}
                value={form.tls_role}
                names={openvpnValues(capabilities, "tls_role")}
                onChange={(tls_role) => update({ tls_role })}
                noneLabel={tc("notSet")}
                disabled={disabled}
              />
            )}
            {!quick && (
              <SelectField
                id="openvpn-tls-version-min"
                label={t("fields.tlsVersionMin")}
                value={form.tls_version_min}
                names={openvpnValues(capabilities, "tls_version_min")}
                onChange={(tls_version_min) => update({ tls_version_min })}
                noneLabel={tc("notSet")}
                disabled={disabled}
              />
            )}
          </div>
          {/* The wizard shows it where the save check can ask for one: site-to-site. */}
          {(!quick || shows.security) && (
            <ChipField
              id="openvpn-tls-fingerprints"
              label={t("fields.peerFingerprints")}
              list="tls_peer_fingerprints"
              form={form}
              update={update}
              disabled={disabled}
            />
          )}
        </>
      )}
    </>
  );
}
