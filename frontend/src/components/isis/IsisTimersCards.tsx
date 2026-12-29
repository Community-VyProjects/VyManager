"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { SectionCard, type ScreenBusy } from "@/components/ui/section-editor";
import { useTranslations } from "next-intl";
import type { IsisCapabilities, IsisGlobalConfig, IsisWriteService, IsisSpfDelayIetf } from "@/lib/api/isis";
import {
  ISIS_SPF_DELAY_FIELDS,
  isisSpfDelayForm,
  isisSpfDelayProblem,
  isisTimersForm,
  isisTimersProblem,
  type IsisProblem,
  type IsisSpfDelayForm,
  type IsisTimersForm,
} from "@/lib/api/isis-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import { isisLdpSyncSupported } from "@/lib/isis-feature-flags";
import { useIsisSection } from "./useIsisSection";

interface CardProps {
  /** Sends the save: the global service, or one VRF's. */
  service: IsisWriteService;
  canEdit: boolean;
  /** Blocks the save (IS-IS not configured yet); the page also passes canEdit false then. */
  setupProblem: IsisProblem | null;
  /** The page's one busy state. */
  screen: ScreenBusy;
  onSaved: () => Promise<void>;
}

export function IsisTimersCard({
  global,
  capabilities,
  service,
  canEdit,
  setupProblem,
  screen,
  onSaved,
}: CardProps & { global: IsisGlobalConfig; capabilities: IsisCapabilities }) {
  const t = useTranslations("isis");
  const tc = useTranslations("common");
  const section = useIsisSection<IsisTimersForm>(t("page.saveTimersFailed"), screen);
  const shown = section.form ?? isisTimersForm(global);
  const off = !section.editing || section.saving;
  const ldpSync = isisLdpSyncSupported(capabilities.features);
  const defaults = capabilities.lsp_timer_defaults;
  const defaultText = (value: number) => tc("defaultPlaceholder", { value: String(value) });

  type TimerKey = "lsp_mtu" | "lsp_gen_interval" | "lsp_refresh_interval" | "max_lsp_lifetime" | "spf_interval";
  const fields: { key: TimerKey; label: string; range: NumberRange; placeholder: string }[] = [
    { key: "lsp_mtu", label: t("advanced.lspMtu"), range: capabilities.ranges.lsp_mtu, placeholder: defaultText(1497) },
    { key: "lsp_gen_interval", label: t("advanced.lspGenInterval"), range: capabilities.ranges.lsp_gen_interval,
      placeholder: defaultText(defaults.lsp_gen_interval) },
    { key: "lsp_refresh_interval", label: t("advanced.lspRefreshInterval"), range: capabilities.ranges.lsp_refresh_interval,
      placeholder: defaultText(defaults.lsp_refresh_interval) },
    { key: "max_lsp_lifetime", label: t("advanced.maxLspLifetime"), range: capabilities.ranges.max_lsp_lifetime,
      placeholder: defaultText(defaults.max_lsp_lifetime) },
    { key: "spf_interval", label: t("advanced.spfInterval"), range: capabilities.ranges.spf_interval, placeholder: tc("default") },
  ];

  return (
    <SectionCard
      title={t("advanced.lspTimers")}
      canEdit={canEdit}
      editing={section.editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(isisTimersForm(global))}
      onCancel={section.cancel}
      onSave={() => {
        if (!section.form) return;
        const form = section.form;
        const problem = setupProblem ?? isisTimersProblem(form, capabilities);
        void section.save(problem, async () => {
          await service.updateTimers(global, form);
          await onSaved();
        });
      }}
    >
      <div className="space-y-4">
        {fields.map(({ key, label, range, placeholder }) => (
          <NumberField
            key={key}
            id={`isis-timer-${key}`}
            label={label}
            value={shown[key]}
            onChange={(v) => section.update({ [key]: v })}
            range={range}
            placeholder={placeholder}
            disabled={off}
            className="space-y-1"
            labelClassName="text-sm"
          />
        ))}
        {ldpSync && (
          <>
            <div className="flex items-center gap-2">
              <Checkbox
                id="isis-ldp-sync"
                checked={shown.ldp_sync}
                disabled={off}
                onCheckedChange={(c) => section.update({ ldp_sync: c === true })}
              />
              <Label htmlFor="isis-ldp-sync" className="text-sm">{t("advanced.ldpSync")}</Label>
            </div>
            <NumberField
              id="isis-timer-ldp_sync_holddown"
              label={t("fields.ldpSyncHolddown")}
              value={shown.ldp_sync_holddown}
              onChange={(v) => section.update({ ldp_sync_holddown: v })}
              range={capabilities.ranges.ldp_sync_holddown}
              placeholder={tc("notSet")}
              disabled={off || !shown.ldp_sync}
              className="space-y-1"
              labelClassName="text-sm"
            />
          </>
        )}
      </div>
    </SectionCard>
  );
}

export function IsisSpfDelayCard({
  spfDelay,
  capabilities,
  service,
  canEdit,
  setupProblem,
  screen,
  onSaved,
}: CardProps & { spfDelay: IsisSpfDelayIetf; capabilities: IsisCapabilities }) {
  const t = useTranslations("isis");
  const tc = useTranslations("common");
  const section = useIsisSection<IsisSpfDelayForm>(t("page.saveSpfDelayFailed"), screen);
  const shown = section.form ?? isisSpfDelayForm(spfDelay);
  const off = !section.editing || section.saving;

  return (
    <SectionCard
      title={t("advanced.spfDelayIetf")}
      canEdit={canEdit}
      editing={section.editing}
      saving={section.saving}
      busy={section.busy}
      error={section.error}
      onEdit={() => section.start(isisSpfDelayForm(spfDelay))}
      onCancel={section.cancel}
      onSave={() => {
        if (!section.form) return;
        const form = section.form;
        void section.save(setupProblem ?? isisSpfDelayProblem(form, capabilities.ranges), async () => {
          await service.updateSpfDelay(spfDelay, form);
          await onSaved();
        });
      }}
    >
      <div className="space-y-3">
        {ISIS_SPF_DELAY_FIELDS.map(([key, label]) => (
          <NumberField
            key={key}
            id={`isis-spf-${key}`}
            label={t(`advanced.${label}`)}
            value={shown[key]}
            onChange={(v) => section.update({ [key]: v })}
            range={capabilities.ranges.spf_delay}
            placeholder={tc("notSet")}
            disabled={off}
            className="space-y-1"
            labelClassName="text-xs text-muted-foreground"
            inputClassName="h-8 text-sm"
          />
        ))}
      </div>
    </SectionCard>
  );
}
