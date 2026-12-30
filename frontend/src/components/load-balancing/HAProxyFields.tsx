"use client";

/** What the HAProxy dialogs and pages share: the issue texts, the header and logging editors, and the timeouts. */

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SelectField } from "@/components/network/ValueFieldControls";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { RowList } from "@/components/ui/row-list";
import { Shield } from "lucide-react";
import type { LBCapabilities, LBHeaders, LBLogging, LBReverseProxy } from "@/lib/api/load-balancing";
import {
  HAPROXY_TIMEOUTS, type HaproxyField, type HaproxyHeaderDraft, type HaproxyIssue, type HaproxyLoggingDraft,
} from "@/lib/api/load-balancing-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";

export type HaproxyTimeout = (typeof HAPROXY_TIMEOUTS)[number];

/** Translates a save-check issue; a row's issue starts with the row it is in. */
export function useHaproxyIssueText(): (issue: HaproxyIssue) => string {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");

  const labels: Record<HaproxyField, string> = {
    port: tc("port"),
    check_port: t("checkPort"),
    expect_status: t("backendModal.expectStatus"),
    max_connections: t("globals.maxConnections"),
    timeout_check: t("timeouts.check"),
    timeout_client: t("timeouts.client"),
    timeout_connect: t("timeouts.connect"),
    timeout_server: t("timeouts.server"),
    timeout_tunnel: t("timeouts.tunnel"),
    inspect_delay: t("serviceModal.inspectDelay"),
    rule_id: t("ruleNumber"),
  };

  const plain = (issue: HaproxyIssue): string => {
    if ("field" in issue) return tc("rangeError", { field: labels[issue.field], ...issue.params });
    const { problem, params } = issue;
    if (problem === "alreadyConfigured" || problem === "duplicateName" || isDescriptionProblem(problem)) return tc(problem, params);
    return t(`issues.${problem}`, { ...params, names: (issue.names ?? []).join(t("listSeparator")) });
  };

  return (issue) => {
    if (!issue.row) return plain(issue);
    const { kind, n, name } = issue.row;
    return tc("rowError", { name: name || t(`rows.${kind}`, { n }), error: plain(issue) });
  };
}

/** One of the timeouts. A backend or service without its own takes the `inherited` one, then the router's default. */
export function TimeoutField({ id, timeout, value, onChange, capabilities, inherited, disabled }: {
  id: string;
  timeout: HaproxyTimeout;
  value: string;
  onChange: (value: string) => void;
  capabilities: LBCapabilities;
  inherited?: LBReverseProxy["timeout"];
  disabled?: boolean;
}) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const preset = inherited?.[timeout] ?? capabilities.defaults[`rp_timeout_${timeout}`];
  return (
    <NumberField
      id={id}
      label={t(`timeouts.${timeout}`)}
      value={value}
      onChange={onChange}
      range={timeout === "tunnel" ? capabilities.ranges.rp_timeout_tunnel : capabilities.ranges.rp_timeout}
      placeholder={preset ? tc("defaultPlaceholder", { value: preset }) : undefined}
      disabled={disabled}
    />
  );
}

/** The response headers of a backend or a service. */
export function HeadersEditor({ id, value, onChange, disabled = false }: {
  id: string;
  value: HaproxyHeaderDraft[];
  onChange: (value: HaproxyHeaderDraft[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  return (
    <RowList
      title={t("headers.title")}
      rows={value}
      onChange={onChange}
      newRow={() => ({ name: "", value: "" })}
      addLabel={t("headers.add")}
      removeLabel={(row, index) => tc("removeValue", { value: row.name || t("rows.header", { n: index + 1 }) })}
      disabled={disabled}
    >
      {(row, index, update) => (
        <>
          <div className="space-y-2">
            <Label htmlFor={`${id}-${index}-name`}>{tc("name")} <span className="text-destructive">*</span></Label>
            <Input
              id={`${id}-${index}-name`}
              value={row.name}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={"X-Frame-Options"}
              className="font-mono"
              disabled={disabled}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-${index}-value`}>{t("headers.value")} <span className="text-destructive">*</span></Label>
            <Input
              id={`${id}-${index}-value`}
              value={row.value}
              onChange={(e) => update({ value: e.target.value })}
              placeholder={"SAMEORIGIN"}
              className="font-mono"
              disabled={disabled}
            />
          </div>
        </>
      )}
    </RowList>
  );
}

/** The syslog facilities of a backend, a service or HAProxy itself, each with the level it logs. */
export function LoggingEditor({ id, value, onChange, capabilities, disabled = false }: {
  id: string;
  value: HaproxyLoggingDraft[];
  onChange: (value: HaproxyLoggingDraft[]) => void;
  capabilities: LBCapabilities;
  disabled?: boolean;
}) {
  const t = useTranslations("haproxy");
  const tc = useTranslations("common");
  const { log_facilities, log_levels } = capabilities.values;
  const free = (index: number) =>
    log_facilities.filter((name) => !value.some((row, i) => i !== index && row.facility === name));
  return (
    <RowList
      title={t("logging.title")}
      rows={value}
      onChange={onChange}
      newRow={() => ({ facility: "", level: "" })}
      addLabel={t("logging.add")}
      removeLabel={(row, index) => tc("removeValue", { value: row.facility || t("rows.logging", { n: index + 1 }) })}
      disabled={disabled}
    >
      {(row, index, update) => (
        <>
          <SelectField
            id={`${id}-${index}-facility`}
            label={t("logging.facility")}
            required
            value={row.facility}
            names={free(index)}
            onChange={(facility) => update({ facility })}
            noneLabel={tc("notSet")}
            disabled={disabled}
          />
          <SelectField
            id={`${id}-${index}-level`}
            label={t("logging.level")}
            value={row.level}
            names={log_levels}
            onChange={(level) => update({ level })}
            noneLabel={tc("defaultPlaceholder", { value: capabilities.defaults.rp_log_level })}
            // A stored facility the device does not serve takes no level: it can only be removed.
            disabled={disabled || (row.facility !== "" && !log_facilities.includes(row.facility))}
          />
        </>
      )}
    </RowList>
  );
}

/** Marks a backend or a service that uses SSL. */
export function SslIcon() {
  return <Shield role="img" aria-label="SSL" className="h-3.5 w-3.5 text-green-500" />;
}

/** One configured value on a detail page. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-8">
      <div className="w-36 text-muted-foreground shrink-0">{label}</div>
      <div className="min-w-0 wrap-anywhere">{children}</div>
    </div>
  );
}

/** The timeouts, response headers and logging a backend or a service has of its own, on its detail page. */
export function AdvancedDetails({ timeouts, headers, logging }: {
  timeouts: Partial<Record<HaproxyTimeout, string | null>>;
  headers: LBHeaders;
  logging: LBLogging;
}) {
  const t = useTranslations("haproxy");
  return (
    <>
      {HAPROXY_TIMEOUTS.filter((timeout) => timeouts[timeout]).map((timeout) => (
        <DetailRow key={timeout} label={t(`timeouts.${timeout}`)}>{timeouts[timeout]}</DetailRow>
      ))}
      {Object.keys(headers).length > 0 && (
        <DetailRow label={t("headers.title")}>
          {Object.entries(headers).map(([name, value]) => (
            <p key={name} className="font-mono text-xs">{name}: {value}</p>
          ))}
        </DetailRow>
      )}
      {Object.keys(logging).length > 0 && (
        <DetailRow label={t("logging.title")}>
          {Object.entries(logging).map(([facility, { level }]) => (
            <Badge key={facility} variant="secondary" className="text-xs font-mono mr-1">{level ? `${facility}: ${level}` : facility}</Badge>
          ))}
        </DetailRow>
      )}
    </>
  );
}
