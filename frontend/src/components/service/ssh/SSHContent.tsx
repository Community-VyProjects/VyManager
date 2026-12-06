"use client";

import { useState, useEffect, useCallback, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Terminal,
  RefreshCw,
  Pencil,
  Plug,
  KeyRound,
  Lock,
  ShieldAlert,
  Check,
  X,
  Power,
  Trash2,
  Loader2,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { sshService, type SSHConfig, type SSHCapabilities } from "@/lib/api/ssh";
import { sshRanges, type SSHRanges } from "@/lib/api/ssh-save-ops";
import { pkiService } from "@/lib/api/pki";
import type { ApiError } from "@/lib/types/api";
import { usePermissions } from "@/hooks/usePermissions";
import { FeatureGroup } from "@/lib/api/user-management";
import { SSHConnectionModal } from "./SSHConnectionModal";
import { SSHAuthenticationModal } from "./SSHAuthenticationModal";
import { SSHAlgorithmsModal } from "./SSHAlgorithmsModal";
import { SSHProtectionModal } from "./SSHProtectionModal";

type ModalKey = "connection" | "authentication" | "algorithms" | "protection" | null;
type ServiceAction = "enable" | "remove";

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

export function SSHContent() {
  const t = useTranslations("ssh");
  const tc = useTranslations("common");
  const { canWrite } = usePermissions();
  const hasWrite = canWrite(FeatureGroup.SSH);

  const [config, setConfig] = useState<SSHConfig | null>(null);
  const [capabilities, setCapabilities] = useState<SSHCapabilities | null>(null);
  const [ranges, setRanges] = useState<SSHRanges | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openModal, setOpenModal] = useState<ModalKey>(null);
  const [openSSHKeyNames, setOpenSSHKeyNames] = useState<string[]>([]);

  // The service action the confirm dialog shows, kept after close so its text
  // does not flip during the close animation, and the `configured` state it
  // was opened for: a refresh that changes it closes the dialog.
  const [serviceAction, setServiceAction] = useState<ServiceAction>("enable");
  const [serviceOpenFor, setServiceOpenFor] = useState<boolean | null>(null);
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);

  const loadData = useCallback(
    async (refreshData: boolean) => {
      try {
        const [cfg, caps] = await Promise.all([
          sshService.getConfig(refreshData),
          sshService.getCapabilities(),
        ]);
        const bounds = sshRanges(caps);
        if (!bounds) {
          setError(t("content.loadFailed"));
          return;
        }
        setConfig(cfg);
        setCapabilities(caps);
        setRanges(bounds);
        setError(null);
      } catch (err) {
        setError((err as ApiError).message || t("content.loadFailed"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const refresh = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(false);
  };

  /** The authentication dialog picks `trusted-user-ca` from the `pki openssh` names. */
  const openAuthentication = async () => {
    if (capabilities?.features.trusted_user_ca) {
      try {
        const pki = await pkiService.getConfig();
        setOpenSSHKeyNames(pki.openssh.map((key) => key.name));
      } catch (err) {
        setOpenSSHKeyNames([]);
        // A 403 stays silent: the user may not read PKI.
        if ((err as ApiError).status !== 403) {
          setError((err as ApiError).message || t("content.loadKeysFailed"));
        }
      }
    }
    setOpenModal("authentication");
  };

  const openService = (action: ServiceAction) => {
    if (!config) return;
    setServiceError(null);
    setServiceAction(action);
    setServiceOpenFor(config.configured);
  };

  const handleServiceOpenChange = (next: boolean) => {
    if (!next && serviceSaving) return;
    if (!next) setServiceOpenFor(null);
  };

  const handleService = async (event: MouseEvent) => {
    event.preventDefault();
    if (!hasWrite) return;
    setServiceSaving(true);
    setServiceError(null);
    try {
      await sshService.setService(serviceAction === "enable");
      setServiceOpenFor(null);
      void refresh();
    } catch (err) {
      setServiceError(
        (err as ApiError).message ||
          t(serviceAction === "enable" ? "service.enableFailed" : "service.removeFailed"),
      );
    } finally {
      setServiceSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <LoadingSpinner />
      </div>
    );
  }

  if (!config || !capabilities || !ranges) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-destructive whitespace-pre-wrap">{error ?? t("content.loadFailed")}</p>
        <Button variant="outline" onClick={retry}>
          {tc("retry")}
        </Button>
      </div>
    );
  }

  if (serviceOpenFor !== null && serviceOpenFor !== config.configured && !serviceSaving) {
    setServiceOpenFor(null);
  }
  const serviceOpen = serviceOpenFor !== null && serviceOpenFor === config.configured;

  const defaults = capabilities.defaults;
  const ac = config.access_control;
  const dp = config.dynamic_protection;
  const fidoSupported = capabilities.features.fido;
  const caSupported = capabilities.features.trusted_user_ca;
  const writeBusy = refreshing || serviceSaving;
  const closeModal = (open: boolean) => {
    if (!open) setOpenModal(null);
  };
  const seconds = (value: string | null, fallback: string | undefined) =>
    value
      ? t("content.seconds", { value })
      : t("content.defaultValue", { value: t("content.seconds", { value: fallback ?? "" }) });

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-6 pb-4 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-2 bg-primary/10">
                <Terminal className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground">SSH</h1>
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{t("content.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && !config.configured && (
                <Button variant="outline" size="sm" onClick={() => openService("enable")} disabled={writeBusy}>
                  <Power className="h-4 w-4 mr-2" />
                  {t("service.enable")}
                </Button>
              )}
              {hasWrite && config.configured && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => openService("remove")}
                  disabled={writeBusy}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t("service.remove")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={writeBusy}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3">
              <FormErrorLine message={error} />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 p-6 pt-4 overflow-auto space-y-6">
          <SectionCard
            icon={<Power className="h-4 w-4" />}
            title={t("content.service")}
          >
            <BoolRow
              label={tc("status")}
              enabled={config.configured}
              onText={tc("enabled")}
              offText={tc("disabled")}
            />
          </SectionCard>

          <SectionCard
            icon={<Plug className="h-4 w-4" />}
            title={t("content.connection")}
            onEdit={hasWrite ? () => setOpenModal("connection") : undefined}
            disabled={writeBusy}
          >
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
              <BadgeField
                label={t("content.ports")}
                values={config.ports}
                empty={t("content.defaultValue", { value: defaults.port ?? "" })}
              />
              <BadgeField label={t("content.listenAddresses")} values={config.listen_addresses} empty={t("content.allAddresses")} />
              <BadgeField label={t("content.vrfs")} values={config.vrfs} empty={t("content.defaultVrf")} />
              <Field
                label={t("content.logLevel")}
                value={config.loglevel ?? t("content.defaultValue", { value: defaults.loglevel ?? "" })}
              />
              <Field
                label={t("content.clientKeepalive")}
                value={config.client_keepalive_interval ? t("content.seconds", { value: config.client_keepalive_interval }) : null}
              />
              <Field
                label={t("content.rekeyLimit")}
                value={
                  [
                    config.rekey.data ? t("content.megabytes", { value: config.rekey.data }) : null,
                    config.rekey.time ? t("content.minutes", { value: config.rekey.time }) : null,
                  ]
                    .filter(Boolean)
                    .join(" / ") || null
                }
              />
            </dl>
          </SectionCard>

          <SectionCard
            icon={<KeyRound className="h-4 w-4" />}
            title={t("content.authAccess")}
            onEdit={hasWrite ? () => void openAuthentication() : undefined}
            disabled={writeBusy}
          >
            <div className="space-y-4">
              <BoolRow
                label={t("content.passwordAuth")}
                enabled={!config.disable_password_authentication}
                onText={t("content.allowed")}
                offText={tc("disabled")}
              />
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                <BadgeField label={t("content.allowUsers")} values={ac.allow_users} empty={t("content.any")} />
                <BadgeField label={t("content.allowGroups")} values={ac.allow_groups} empty={t("content.any")} />
                <BadgeField label={t("content.denyUsers")} values={ac.deny_users} empty={tc("none")} />
                <BadgeField label={t("content.denyGroups")} values={ac.deny_groups} empty={tc("none")} />
                {caSupported && <Field label={t("content.trustedUserCa")} value={config.trusted_user_ca} mono />}
              </dl>
              {fidoSupported && (
                <div className="flex flex-wrap gap-6 pt-1">
                  <BoolInline label={t("content.fidoPinRequired")} enabled={config.fido.pin_required} />
                  <BoolInline label={t("content.fidoTouchRequired")} enabled={config.fido.touch_required} />
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard
            icon={<Lock className="h-4 w-4" />}
            title={t("content.cryptoAlgorithms")}
            onEdit={hasWrite ? () => setOpenModal("algorithms") : undefined}
            disabled={writeBusy}
          >
            <div className="space-y-3">
              <BadgeRow label={t("content.ciphers")} values={config.ciphers} />
              <BadgeRow label={t("content.macs")} values={config.macs} />
              <BadgeRow label={t("content.keyExchange")} values={config.key_exchanges} />
              <BadgeRow label={t("content.hostKeyAlgorithms")} values={config.hostkey_algorithms} />
              <BadgeRow label={t("content.pubkeyAlgorithms")} values={config.pubkey_accepted_algorithms} />
            </div>
          </SectionCard>

          <SectionCard
            icon={<ShieldAlert className="h-4 w-4" />}
            title={t("content.protection")}
            onEdit={hasWrite ? () => setOpenModal("protection") : undefined}
            disabled={writeBusy}
          >
            <div className="space-y-4">
              <BoolRow
                label={t("content.hostValidation")}
                enabled={!config.disable_host_validation}
                onText={tc("enabled")}
                offText={tc("disabled")}
              />
              <BoolRow
                label={t("content.dynamicProtection")}
                enabled={dp.enabled}
                onText={tc("enabled")}
                offText={tc("disabled")}
              />
              {dp.enabled && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm pl-1">
                  <Field
                    label={t("content.threshold")}
                    value={dp.threshold ?? t("content.defaultValue", { value: defaults.dynamic_protection_threshold ?? "" })}
                  />
                  <Field label={t("content.blockTime")} value={seconds(dp.block_time, defaults.dynamic_protection_block_time)} />
                  <Field label={t("content.detectTime")} value={seconds(dp.detect_time, defaults.dynamic_protection_detect_time)} />
                  <BadgeField label={t("content.allowFrom")} values={dp.allow_from} empty={tc("none")} />
                </dl>
              )}
            </div>
          </SectionCard>
        </div>
      </div>

      {openModal === "connection" && (
        <SSHConnectionModal
          open
          onOpenChange={closeModal}
          config={config}
          capabilities={capabilities}
          ranges={ranges}
          onSuccess={() => void refresh()}
        />
      )}
      {openModal === "authentication" && (
        <SSHAuthenticationModal
          open
          onOpenChange={closeModal}
          config={config}
          capabilities={capabilities}
          ranges={ranges}
          openSSHKeyNames={openSSHKeyNames}
          onSuccess={() => void refresh()}
        />
      )}
      {openModal === "algorithms" && (
        <SSHAlgorithmsModal
          open
          onOpenChange={closeModal}
          config={config}
          capabilities={capabilities}
          ranges={ranges}
          onSuccess={() => void refresh()}
        />
      )}
      {openModal === "protection" && (
        <SSHProtectionModal
          open
          onOpenChange={closeModal}
          config={config}
          capabilities={capabilities}
          ranges={ranges}
          onSuccess={() => void refresh()}
        />
      )}

      <AlertDialog open={serviceOpen} onOpenChange={handleServiceOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {serviceAction === "enable" ? t("service.enableTitle") : t("service.removeTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {serviceAction === "enable" ? t("service.enableDescription") : t("service.removeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <FormErrorLine message={serviceError} />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={serviceSaving}>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleService}
              disabled={serviceSaving}
              className={
                serviceAction === "remove"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
            >
              {serviceSaving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {serviceAction === "enable" ? t("service.enable") : t("service.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---------------------------------------------------------------- helpers

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`text-sm ${mono ? "font-mono" : ""}`}>{value ? value : <Dash />}</dd>
    </div>
  );
}

function BadgeField({ label, values, empty }: { label: string; values: string[]; empty: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        {values.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {values.map((v) => (
              <Badge key={v} variant="secondary" className="font-mono text-xs">
                {v}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">{empty}</span>
        )}
      </dd>
    </div>
  );
}

function BadgeRow({ label, values }: { label: string; values: string[] }) {
  const t = useTranslations("ssh");
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-1.5">{label}</p>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <Badge key={v} variant="secondary" className="font-mono text-xs">
              {v}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("content.vyosDefaults")}</p>
      )}
    </div>
  );
}

function BoolRow({ label, enabled, onText, offText }: { label: string; enabled: boolean; onText: string; offText: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm">{label}</span>
      <Badge
        variant="secondary"
        className={
          enabled
            ? "bg-green-500/10 text-green-600 dark:text-green-400"
            : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
        }
      >
        {enabled ? onText : offText}
      </Badge>
    </div>
  );
}

function BoolInline({ label, enabled }: { label: string; enabled: boolean }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {enabled ? (
        <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
      ) : (
        <X className="h-4 w-4 text-muted-foreground" />
      )}
      <span className={enabled ? "" : "text-muted-foreground"}>{label}</span>
    </div>
  );
}

interface SectionCardProps {
  icon: React.ReactNode;
  title: string;
  /** Shown only to writers. */
  onEdit?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

function SectionCard({ icon, title, onEdit, disabled, children }: SectionCardProps) {
  const tc = useTranslations("common");
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
            {icon}
            {title}
          </CardTitle>
          {onEdit && (
            <Button size="sm" variant="outline" onClick={onEdit} disabled={disabled}>
              <Pencil className="h-4 w-4 mr-1" />
              {tc("edit")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4">{children}</CardContent>
    </Card>
  );
}
