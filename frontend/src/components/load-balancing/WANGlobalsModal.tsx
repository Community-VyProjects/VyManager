"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { FormDialog, useFormSave, type FormDialogHandlers } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lbService, type LBCapabilities, type WANConfig } from "@/lib/api/load-balancing";
import { wanGlobalsDraft, wanGlobalsIssue, type WanGlobalsDraft } from "@/lib/api/load-balancing-wan-ops";
import { useWanIssueText } from "./WANFields";

interface Props extends FormDialogHandlers {
  wan: WANConfig;
  capabilities: LBCapabilities;
}

export function WANGlobalsModal({ wan, capabilities, ...dialog }: Props) {
  const t = useTranslations("wanLoadBalancing");
  const tc = useTranslations("common");
  const [form, setForm] = useState<WanGlobalsDraft>(() => wanGlobalsDraft(wan));
  const { saving, error, save } = useFormSave(dialog, useWanIssueText());

  const set = <K extends keyof WanGlobalsDraft>(key: K, value: WanGlobalsDraft[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <FormDialog
      className="sm:max-w-2xl"
      onOpenChange={dialog.onOpenChange}
      title={t("globals.title")}
      description={t("globals.description")}
      submitLabel={tc("saveChanges")}
      saving={saving}
      error={error}
      onSubmit={() => save(wanGlobalsIssue(wan, form), () => lbService.saveWANGlobals(wan, form, capabilities))}
    >
      <div className="space-y-3">
        <CheckField
          id="wan-globals-source-nat"
          label={t("disableSourceNat")}
          checked={form.disable_source_nat}
          onChange={(on) => set("disable_source_nat", on)}
          disabled={saving}
        />
        <CheckField
          id="wan-globals-local-traffic"
          label={t("globals.enableLocalTraffic")}
          checked={form.enable_local_traffic}
          onChange={(on) => set("enable_local_traffic", on)}
          disabled={saving}
        />
        <CheckField
          id="wan-globals-flush"
          label={t("globals.flushConnections")}
          checked={form.flush_connections}
          onChange={(on) => set("flush_connections", on)}
          disabled={saving}
        />
        <CheckField
          id="wan-globals-sticky"
          label={t("globals.stickyInbound")}
          checked={form.sticky_inbound}
          onChange={(on) => set("sticky_inbound", on)}
          disabled={saving}
        />
        {capabilities.features.wan_only_default_route.supported && (
          <CheckField
            id="wan-globals-default-route"
            label={t("onlyDefaultRoute")}
            checked={form.only_default_route}
            onChange={(on) => set("only_default_route", on)}
            disabled={saving}
          />
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="wan-globals-hook">{t("globals.hookScript")}</Label>
        <Input
          id="wan-globals-hook"
          value={form.hook}
          onChange={(e) => set("hook", e.target.value)}
          placeholder="/config/scripts/wan-lb"
          className="font-mono"
        />
      </div>
    </FormDialog>
  );
}
