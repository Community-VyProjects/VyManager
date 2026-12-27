"use client";

/** The Capabilities tab of the wireless dialog: the HT, VHT and HE sections of the radio. */

import { useTranslations } from "next-intl";
import type { WirelessCapabilities } from "@/lib/api/wireless";
import {
  HT_FLAGS,
  VHT_FLAGS,
  stbcRxDigits,
  wirelessValues,
  type HeForm,
  type HtForm,
  type RadioCapabilitiesForm,
  type VhtForm,
} from "@/lib/api/wireless-save-ops";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField, ValueChecks } from "@/components/network/ValueFieldControls";

interface Props {
  value: RadioCapabilitiesForm;
  onChange: (value: RadioCapabilitiesForm) => void;
  capabilities: WirelessCapabilities | null;
  disabled: boolean;
}

/** One section: its enable checkbox (the section's node) and its leaves. */
function Section({
  id,
  title,
  enabled,
  onEnabledChange,
  disabled,
  children,
}: {
  id: string;
  title: string;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={title} className="space-y-3 rounded-md border p-3">
      <CheckField id={id} label={title} checked={enabled} onChange={onEnabledChange} disabled={disabled} />
      {children}
    </div>
  );
}

export function WirelessCapabilityFields({ value, onChange, capabilities, disabled }: Props) {
  const t = useTranslations("wireless");
  const tc = useTranslations("common");
  const { ht, vht, he } = value;
  const setHt = (patch: Partial<HtForm>) => onChange({ ...value, ht: { ...ht, ...patch } });
  const setVht = (patch: Partial<VhtForm>) => onChange({ ...value, vht: { ...vht, ...patch } });
  const setHe = (patch: Partial<HeForm>) => onChange({ ...value, he: { ...he, ...patch } });
  const none = tc("none");
  const ranges = capabilities?.ranges;
  // The leaves of a section that is off are not sent, so they cannot be edited.
  const htOff = disabled || !ht.enabled;
  const vhtOff = disabled || !vht.enabled;
  const heOff = disabled || !he.enabled;
  const htFlagLabels: Record<(typeof HT_FLAGS)[number], string> = {
    mhz_incapable_40: t("capabilities.fortyMhzIncapable"),
    auto_powersave: t("capabilities.autoPowersave"),
    delayed_block_ack: t("capabilities.delayedBlockAck"),
    dsss_cck_40: "DSSS/CCK-40",
    greenfield: t("capabilities.greenfield"),
    ldpc: "LDPC",
    lsig_protection: t("capabilities.lsigProtection"),
  };
  const vhtFlagLabels: Record<(typeof VHT_FLAGS)[number], string> = {
    antenna_pattern_fixed: t("capabilities.antennaPatternFixed"),
    ldpc: "LDPC",
    tx_powersave: t("capabilities.txPowersave"),
    vht_cf: "VHT-CF",
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <CheckField
          id="wireless-require-ht"
          label={t("capabilities.requireHt")}
          checked={value.require_ht}
          onChange={(require_ht) => onChange({ ...value, require_ht })}
          disabled={disabled}
        />
        <CheckField
          id="wireless-require-vht"
          label={t("capabilities.requireVht")}
          checked={value.require_vht}
          onChange={(require_vht) => onChange({ ...value, require_vht })}
          disabled={disabled}
        />
        <CheckField
          id="wireless-require-he"
          label={t("capabilities.requireHe")}
          checked={value.require_he}
          onChange={(require_he) => onChange({ ...value, require_he })}
          disabled={disabled}
        />
      </div>

      <Section
        id="wireless-ht"
        title={t("capabilities.htTitle")}
        enabled={ht.enabled}
        onEnabledChange={(enabled) => setHt({ enabled })}
        disabled={disabled}
      >
        <ValueChecks
          id="wireless-ht-channel-set-width"
          label={t("capabilities.channelSetWidth")}
          values={wirelessValues(capabilities, "ht_channel_set_width")}
          selected={ht.channel_set_width}
          onChange={(channel_set_width) => setHt({ channel_set_width })}
          disabled={htOff}
        />
        <ValueChecks
          id="wireless-ht-short-gi"
          label={t("capabilities.shortGi")}
          values={wirelessValues(capabilities, "ht_short_gi")}
          selected={ht.short_gi}
          onChange={(short_gi) => setHt({ short_gi })}
          disabled={htOff}
        />
        <div className="grid grid-cols-3 gap-4">
          <SelectField
            id="wireless-ht-smps"
            label="SMPS"
            value={ht.smps}
            names={wirelessValues(capabilities, "ht_smps")}
            onChange={(smps) => setHt({ smps })}
            noneLabel={none}
            disabled={htOff}
          />
          <SelectField
            id="wireless-ht-max-amsdu"
            label={t("capabilities.maxAmsdu")}
            value={ht.max_amsdu}
            names={wirelessValues(capabilities, "ht_max_amsdu")}
            onChange={(max_amsdu) => setHt({ max_amsdu })}
            noneLabel={none}
            disabled={htOff}
          />
          <TextField
            id="wireless-ht-stbc-rx"
            label={t("capabilities.stbcRx")}
            value={ht.stbc_rx}
            onChange={(stbc_rx) => setHt({ stbc_rx })}
            placeholder={stbcRxDigits(capabilities?.patterns.ht_stbc_rx).join("")}
            disabled={htOff}
            mono
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {HT_FLAGS.map((k) => (
            <CheckField
              key={k}
              id={`wireless-ht-${k}`}
              label={htFlagLabels[k]}
              checked={ht[k]}
              onChange={(v) => setHt({ [k]: v })}
              disabled={htOff}
            />
          ))}
          <CheckField
            id="wireless-ht-stbc-tx"
            label="STBC TX"
            checked={ht.stbc_tx}
            onChange={(stbc_tx) => setHt({ stbc_tx })}
            disabled={htOff}
          />
        </div>
      </Section>

      <Section
        id="wireless-vht"
        title={t("capabilities.vhtTitle")}
        enabled={vht.enabled}
        onEnabledChange={(enabled) => setVht({ enabled })}
        disabled={disabled}
      >
        <ValueChecks
          id="wireless-vht-short-gi"
          label={t("capabilities.shortGi")}
          values={wirelessValues(capabilities, "vht_short_gi")}
          selected={vht.short_gi}
          onChange={(short_gi) => setVht({ short_gi })}
          disabled={vhtOff}
        />
        <ValueChecks
          id="wireless-vht-beamform"
          label={t("capabilities.beamform")}
          values={wirelessValues(capabilities, "vht_beamform")}
          selected={vht.beamform}
          onChange={(beamform) => setVht({ beamform })}
          disabled={vhtOff}
        />
        <div className="grid grid-cols-3 gap-4">
          <SelectField
            id="wireless-vht-channel-set-width"
            label={t("capabilities.channelSetWidth")}
            value={vht.channel_set_width}
            names={wirelessValues(capabilities, "vht_channel_set_width")}
            onChange={(channel_set_width) => setVht({ channel_set_width })}
            noneLabel={none}
            disabled={vhtOff}
          />
          <SelectField
            id="wireless-vht-link-adaptation"
            label={t("capabilities.linkAdaptation")}
            value={vht.link_adaptation}
            names={wirelessValues(capabilities, "vht_link_adaptation")}
            onChange={(link_adaptation) => setVht({ link_adaptation })}
            noneLabel={none}
            disabled={vhtOff}
          />
          <SelectField
            id="wireless-vht-max-mpdu"
            label={t("capabilities.maxMpdu")}
            value={vht.max_mpdu}
            names={wirelessValues(capabilities, "vht_max_mpdu")}
            onChange={(max_mpdu) => setVht({ max_mpdu })}
            noneLabel={none}
            disabled={vhtOff}
          />
          <TextField
            id="wireless-vht-max-mpdu-exp"
            label={t("capabilities.maxMpduExponent")}
            value={vht.max_mpdu_exp}
            onChange={(max_mpdu_exp) => setVht({ max_mpdu_exp })}
            range={ranges?.vht_max_mpdu_exp}
            disabled={vhtOff}
          />
          <TextField
            id="wireless-vht-antenna-count"
            label={t("capabilities.antennaCount")}
            value={vht.antenna_count}
            onChange={(antenna_count) => setVht({ antenna_count })}
            range={ranges?.vht_antenna_count}
            disabled={vhtOff}
          />
          <TextField
            id="wireless-vht-stbc-rx"
            label={t("capabilities.stbcRx")}
            value={vht.stbc_rx}
            onChange={(stbc_rx) => setVht({ stbc_rx })}
            placeholder={stbcRxDigits(capabilities?.patterns.vht_stbc_rx).join("")}
            disabled={vhtOff}
            mono
          />
          <TextField
            id="wireless-vht-center-freq-1"
            label={t("capabilities.centerFreq1")}
            value={vht.center_channel_freq_1}
            onChange={(center_channel_freq_1) => setVht({ center_channel_freq_1 })}
            range={ranges?.vht_center_channel_freq}
            disabled={vhtOff}
          />
          <TextField
            id="wireless-vht-center-freq-2"
            label={t("capabilities.centerFreq2")}
            value={vht.center_channel_freq_2}
            onChange={(center_channel_freq_2) => setVht({ center_channel_freq_2 })}
            range={ranges?.vht_center_channel_freq}
            disabled={vhtOff}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {VHT_FLAGS.map((k) => (
            <CheckField
              key={k}
              id={`wireless-vht-${k}`}
              label={vhtFlagLabels[k]}
              checked={vht[k]}
              onChange={(v) => setVht({ [k]: v })}
              disabled={vhtOff}
            />
          ))}
          <CheckField
            id="wireless-vht-stbc-tx"
            label="STBC TX"
            checked={vht.stbc_tx}
            onChange={(stbc_tx) => setVht({ stbc_tx })}
            disabled={vhtOff}
          />
        </div>
      </Section>

      <Section
        id="wireless-he"
        title={t("capabilities.heTitle")}
        enabled={he.enabled}
        onEnabledChange={(enabled) => setHe({ enabled })}
        disabled={disabled}
      >
        <ValueChecks
          id="wireless-he-beamform"
          label={t("capabilities.beamform")}
          values={wirelessValues(capabilities, "he_beamform")}
          selected={he.beamform}
          onChange={(beamform) => setHe({ beamform })}
          disabled={heOff}
        />
        <div className="grid grid-cols-3 gap-4">
          <SelectField
            id="wireless-he-channel-set-width"
            label={t("capabilities.channelSetWidth")}
            value={he.channel_set_width}
            names={wirelessValues(capabilities, "he_channel_set_width")}
            onChange={(channel_set_width) => setHe({ channel_set_width })}
            noneLabel={none}
            disabled={heOff}
          />
          <SelectField
            id="wireless-he-coding-scheme"
            label={t("capabilities.codingScheme")}
            value={he.coding_scheme}
            names={wirelessValues(capabilities, "he_coding_scheme")}
            onChange={(coding_scheme) => setHe({ coding_scheme })}
            noneLabel={none}
            disabled={heOff}
          />
          <TextField
            id="wireless-he-bss-color"
            label={t("capabilities.bssColor")}
            value={he.bss_color}
            onChange={(bss_color) => setHe({ bss_color })}
            range={ranges?.he_bss_color}
            disabled={heOff}
          />
          <TextField
            id="wireless-he-center-freq-1"
            label={t("capabilities.centerFreq1")}
            value={he.center_channel_freq_1}
            onChange={(center_channel_freq_1) => setHe({ center_channel_freq_1 })}
            range={ranges?.he_center_channel_freq}
            disabled={heOff}
          />
          <TextField
            id="wireless-he-center-freq-2"
            label={t("capabilities.centerFreq2")}
            value={he.center_channel_freq_2}
            onChange={(center_channel_freq_2) => setHe({ center_channel_freq_2 })}
            range={ranges?.he_center_channel_freq}
            disabled={heOff}
          />
        </div>
        <CheckField
          id="wireless-he-antenna-pattern-fixed"
          label={t("capabilities.antennaPatternFixed")}
          checked={he.antenna_pattern_fixed}
          onChange={(antenna_pattern_fixed) => setHe({ antenna_pattern_fixed })}
          disabled={heOff}
        />
      </Section>
    </div>
  );
}
