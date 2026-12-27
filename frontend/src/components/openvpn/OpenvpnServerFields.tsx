"use client";

/** The Server tab of the OpenVPN dialog, and the server part of the wizard's network step (`quick`). */

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2 } from "lucide-react";
import { CheckField, TextField } from "@/components/network/EthernetSubInterfaceFields";
import { SelectField } from "@/components/network/ValueFieldControls";
import {
  NEW_CLIENT,
  NEW_PUSH_ROUTE,
  openvpnRowAdd,
  openvpnRowPatch,
  openvpnRowRemove,
  openvpnShows,
  openvpnValues,
  type OpenvpnClientForm,
  type OpenvpnPushRouteForm,
} from "@/lib/api/openvpn-save-ops";
import { ChipField, useOpenvpnTexts, type OpenvpnFieldsProps } from "./OpenvpnFieldControls";

const EXAMPLE_SUBNET = "10.8.0.0/24";

/** A titled group of controls; `action` sits beside the title. */
function Section({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id} className="space-y-3">
      <div className="flex items-center justify-between">
        <p id={id} className="text-sm font-medium leading-none">
          {title}
        </p>
        {action}
      </div>
      {children}
    </div>
  );
}

export function OpenvpnServerFields({ form, update, capabilities, disabled, quick }: OpenvpnFieldsProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  const { range, defaultText, defaultItem } = useOpenvpnTexts(capabilities);
  const metricRange = range("server_push_route_metric");
  const shows = openvpnShows(form, capabilities);
  if (!shows.server) return null;

  const updateRoute = (index: number, patch: Partial<OpenvpnPushRouteForm>) =>
    update(openvpnRowPatch("server_push_routes", index, patch));
  const updateClient = (index: number, patch: Partial<OpenvpnClientForm>) =>
    update(openvpnRowPatch("server_clients", index, patch));
  /** A client's list is named after the client, or after its row while it has no name yet. */
  const clientName = (row: OpenvpnClientForm, index: number) => row.name.trim() || t("server.clientRow", { row: index + 1 });

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <ChipField
          id="openvpn-server-subnets"
          label={t("server.subnets")}
          list="server_subnets"
          form={form}
          update={update}
          placeholder={t("fields.examplePlaceholder", { value: EXAMPLE_SUBNET })}
          disabled={disabled}
        />
        <SelectField
          id="openvpn-server-topology"
          label={t("server.topology")}
          value={form.server_topology}
          names={openvpnValues(capabilities, "server_topology")}
          onChange={(server_topology) => update({ server_topology })}
          noneLabel={defaultItem("server_topology")}
          disabled={disabled}
        />
      </div>

      {!quick && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <TextField
              id="openvpn-server-domain"
              label={t("server.domainName")}
              value={form.server_domain_name}
              onChange={(server_domain_name) => update({ server_domain_name })}
              disabled={disabled}
            />
            <TextField
              id="openvpn-server-max-connections"
              label={t("server.maxConnections")}
              value={form.server_max_connections}
              onChange={(server_max_connections) => update({ server_max_connections })}
              range={range("server_max_connections")}
              disabled={disabled}
            />
          </div>
          <ChipField
            id="openvpn-server-name-servers"
            label={t("server.nameServers")}
            list="server_name_servers"
            form={form}
            update={update}
            disabled={disabled}
          />
          <CheckField
            id="openvpn-server-reject-unconfigured"
            label={t("server.rejectUnconfigured")}
            checked={form.server_reject_unconfigured_clients}
            onChange={(server_reject_unconfigured_clients) => update({ server_reject_unconfigured_clients })}
            disabled={disabled}
          />
        </>
      )}

      <Section
        id="openvpn-push-routes-label"
        title={t("server.pushRoutes")}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => update(openvpnRowAdd("server_push_routes", NEW_PUSH_ROUTE))}
          >
            <Plus className="h-3 w-3 mr-1" /> {t("server.addPushRoute")}
          </Button>
        }
      >
        {form.server_push_routes.map((row, index) => (
          <div
            key={index}
            role="group"
            aria-label={t("server.pushRouteRow", { row: index + 1 })}
            className="grid grid-cols-[2fr_1fr_auto] gap-2 items-end"
          >
            <div className="space-y-2">
              <Label htmlFor={`openvpn-push-route-${index}`} className="text-xs">
                {t("server.route")}
              </Label>
              <Input
                id={`openvpn-push-route-${index}`}
                value={row.route}
                onChange={(e) => updateRoute(index, { route: e.target.value })}
                disabled={disabled}
                className="font-mono"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`openvpn-push-route-metric-${index}`} className="text-xs">
                {t("server.metric")}
              </Label>
              <Input
                id={`openvpn-push-route-metric-${index}`}
                value={row.metric}
                onChange={(e) => updateRoute(index, { metric: e.target.value })}
                placeholder={
                  defaultText("server_push_route_metric") ??
                  (metricRange ? tc("rangePlaceholder", { min: metricRange.min, max: metricRange.max }) : undefined)
                }
                inputMode="numeric"
                disabled={disabled}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              onClick={() => update(openvpnRowRemove("server_push_routes", index))}
              aria-label={t("server.removePushRoute", { row: index + 1 })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </Section>

      {!quick && (
        <>
          {shows.bridge && (
            <>
              <Separator />
              <Section id="openvpn-bridge-label" title={t("server.bridge")}>
                <div className="grid grid-cols-2 gap-4">
                  <TextField id="openvpn-bridge-start" label={t("server.rangeStart")} value={form.bridge_start}
                    onChange={(bridge_start) => update({ bridge_start })} disabled={disabled} mono />
                  <TextField id="openvpn-bridge-stop" label={t("server.rangeStop")} value={form.bridge_stop}
                    onChange={(bridge_stop) => update({ bridge_stop })} disabled={disabled} mono />
                  <TextField id="openvpn-bridge-gateway" label={t("server.gateway")} value={form.bridge_gateway}
                    onChange={(bridge_gateway) => update({ bridge_gateway })} disabled={disabled} mono />
                  <TextField id="openvpn-bridge-mask" label={t("fields.subnetMask")} value={form.bridge_subnet_mask}
                    onChange={(bridge_subnet_mask) => update({ bridge_subnet_mask })} disabled={disabled} mono />
                </div>
                <CheckField id="openvpn-bridge-disable" label={t("server.disableBridge")} checked={form.bridge_disable}
                  onChange={(bridge_disable) => update({ bridge_disable })} disabled={disabled} />
              </Section>
            </>
          )}

          <Separator />
          <Section id="openvpn-pool-label" title={t("server.clientIpPool")}>
            <div className="grid grid-cols-3 gap-4">
              <TextField id="openvpn-pool-start" label={t("server.rangeStart")} value={form.pool_start}
                onChange={(pool_start) => update({ pool_start })} disabled={disabled} mono />
              <TextField id="openvpn-pool-stop" label={t("server.rangeStop")} value={form.pool_stop}
                onChange={(pool_stop) => update({ pool_stop })} disabled={disabled} mono />
              <TextField id="openvpn-pool-mask" label={t("fields.subnetMask")} value={form.pool_subnet_mask}
                onChange={(pool_subnet_mask) => update({ pool_subnet_mask })} disabled={disabled} mono />
            </div>
            <CheckField id="openvpn-pool-disable" label={t("server.disableIpPool")} checked={form.pool_disable}
              onChange={(pool_disable) => update({ pool_disable })} disabled={disabled} />
          </Section>

          <Section id="openvpn-pool6-label" title={t("server.clientIpv6Pool")}>
            <TextField id="openvpn-pool6-base" label={t("server.poolBase")} value={form.pool6_base}
              onChange={(pool6_base) => update({ pool6_base })} disabled={disabled} mono />
            <CheckField id="openvpn-pool6-disable" label={t("server.disableIpv6Pool")} checked={form.pool6_disable}
              onChange={(pool6_disable) => update({ pool6_disable })} disabled={disabled} />
          </Section>

          <Separator />
          <Section id="openvpn-mfa-label" title={t("server.mfa")}>
            <CheckField id="openvpn-mfa-totp" label={t("server.mfaTotp")} checked={form.mfa_totp}
              onChange={(mfa_totp) => update({ mfa_totp })} disabled={disabled} />
            {/* The leaves sit under the node: they are editable only while it is on. */}
            <div className="grid grid-cols-5 gap-3">
              <SelectField
                id="openvpn-mfa-challenge"
                label={t("server.mfaChallenge")}
                value={form.mfa_challenge}
                names={openvpnValues(capabilities, "mfa_totp_challenge")}
                onChange={(mfa_challenge) => update({ mfa_challenge })}
                noneLabel={defaultItem("server_mfa_totp_challenge")}
                disabled={disabled || !form.mfa_totp}
              />
              <TextField id="openvpn-mfa-digits" label={t("server.mfaDigits")} value={form.mfa_digits}
                onChange={(mfa_digits) => update({ mfa_digits })}
                range={range("server_mfa_totp_digits")} placeholder={defaultText("server_mfa_totp_digits")}
                disabled={disabled || !form.mfa_totp} />
              <TextField id="openvpn-mfa-drift" label={t("server.mfaDrift")} value={form.mfa_drift}
                onChange={(mfa_drift) => update({ mfa_drift })}
                range={range("server_mfa_totp_drift")} placeholder={defaultText("server_mfa_totp_drift")}
                disabled={disabled || !form.mfa_totp} />
              <TextField id="openvpn-mfa-slop" label={t("server.mfaSlop")} value={form.mfa_slop}
                onChange={(mfa_slop) => update({ mfa_slop })}
                range={range("server_mfa_totp_slop")} placeholder={defaultText("server_mfa_totp_slop")}
                disabled={disabled || !form.mfa_totp} />
              <TextField id="openvpn-mfa-step" label={t("server.mfaStep")} value={form.mfa_step}
                onChange={(mfa_step) => update({ mfa_step })}
                range={range("server_mfa_totp_step")} placeholder={defaultText("server_mfa_totp_step")}
                disabled={disabled || !form.mfa_totp} />
            </div>
          </Section>

          <Separator />
          <Section
            id="openvpn-clients-label"
            title={t("server.clients")}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => update(openvpnRowAdd("server_clients", NEW_CLIENT))}
              >
                <Plus className="h-3 w-3 mr-1" /> {t("server.addClient")}
              </Button>
            }
          >
            {form.server_clients.map((row, index) => {
              const subnetsLabel = t("server.clientSubnets", { name: clientName(row, index) });
              const routesLabel = t("server.clientPushRoutes", { name: clientName(row, index) });
              return (
                <div
                  key={index}
                  role="group"
                  aria-label={clientName(row, index)}
                  className="rounded-lg border p-3 space-y-3 bg-muted/20"
                >
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                    <TextField id={`openvpn-client-${index}-name`} label={t("server.clientName")} value={row.name}
                      onChange={(name) => updateClient(index, { name })} disabled={disabled} />
                    <TextField id={`openvpn-client-${index}-ip`} label={t("server.clientIp")} value={row.ip}
                      onChange={(ip) => updateClient(index, { ip })} disabled={disabled} mono />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={disabled}
                      onClick={() => update(openvpnRowRemove("server_clients", index))}
                      aria-label={t("server.removeClient", { row: index + 1 })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MultiValueInput
                      id={`openvpn-client-${index}-subnets`}
                      label={subnetsLabel}
                      values={row.subnet}
                      onChange={(subnet) => updateClient(index, { subnet })}
                      draft={row.subnet_draft}
                      onDraftChange={(subnet_draft) => updateClient(index, { subnet_draft })}
                      compareKey={canonicalPrefix}
                      addLabel={tc("addValue", { label: subnetsLabel })}
                      removeLabel={(value) => tc("removeValue", { value })}
                      disabled={disabled}
                    />
                    <MultiValueInput
                      id={`openvpn-client-${index}-push-routes`}
                      label={routesLabel}
                      values={row.push_route}
                      onChange={(push_route) => updateClient(index, { push_route })}
                      draft={row.push_route_draft}
                      onDraftChange={(push_route_draft) => updateClient(index, { push_route_draft })}
                      compareKey={canonicalPrefix}
                      addLabel={tc("addValue", { label: routesLabel })}
                      removeLabel={(value) => tc("removeValue", { value })}
                      disabled={disabled}
                    />
                  </div>
                  <CheckField id={`openvpn-client-${index}-disable`} label={t("server.disableClient")} checked={row.disable}
                    onChange={(disable) => updateClient(index, { disable })} disabled={disabled} />
                </div>
              );
            })}
          </Section>
        </>
      )}
    </>
  );
}
