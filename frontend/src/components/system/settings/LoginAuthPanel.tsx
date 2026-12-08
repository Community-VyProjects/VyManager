"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  radiusGlobalOps,
  radiusGlobalValues,
  systemSettingsService,
  tacacsGlobalOps,
  tacacsGlobalValues,
  type RadiusGlobalValues,
  type RadiusServer,
  type SystemConfig,
  type SystemCapabilities,
  type TacacsServer,
} from "@/lib/api/system-settings";
import { AuthServerModal, type AuthProtocol } from "./AuthServerModal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { EditableCard, ListField, TextField, ValuesField, VrfField, useCardDraft, useSettingsSave } from "./EditableCard";
import { listWithDraft } from "./host-mapping-form";
import { AUTH_TIMEOUT_BOUNDS } from "./login-form";
import { rangeProblem } from "./settings-ranges";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => void;
}

/** What a page-level confirm removes: one server (the section when it is the last one) or the section. */
type Removal = { protocol: AuthProtocol; server: string | null };

/** The RADIUS settings draft: the leaves plus a source address typed but not yet added. */
interface RadiusDraft extends RadiusGlobalValues {
  sourceInput: string;
}

/** A source address typed but not yet added with "+" or Enter still counts. */
function withTyped(draft: RadiusDraft): RadiusGlobalValues {
  return { ...draft, sourceAddresses: listWithDraft(draft.sourceAddresses, draft.sourceInput) };
}

export function LoginAuthPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");

  const radius = config.login_radius;
  const tacacs = config.login_tacacs;
  const radiusServers = radius?.servers ?? [];
  const tacacsServers = tacacs?.servers ?? [];

  // Server modal (fresh key per open)
  const [modalKey, setModalKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalProtocol, setModalProtocol] = useState<AuthProtocol>("radius");
  const [modalServer, setModalServer] = useState<RadiusServer | TacacsServer | null>(null);

  // Page-level removal confirm
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removalOpen, setRemovalOpen] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);
  const { busy: removing, run } = useSettingsSave(onRefresh);

  // Global settings drafts (the lab refuses them without a server)
  const radiusCard = useCardDraft<RadiusDraft>({
    loaded: { ...radiusGlobalValues(radius), sourceInput: "" },
    opsOf: (before, after) => radiusGlobalOps(before, withTyped(after)),
    save: (before, after) => systemSettingsService.saveRadiusGlobal(before, withTyped(after)),
    check: () => null,
    savedToast: t("auth.radiusSaved"),
    onRefresh,
  });
  const tacacsCard = useCardDraft({
    loaded: tacacsGlobalValues(tacacs),
    opsOf: tacacsGlobalOps,
    save: (before, after) => systemSettingsService.saveTacacsGlobal(before, after),
    check: (draft) => {
      const range = rangeProblem([[tc("timeoutSeconds"), draft.timeout, AUTH_TIMEOUT_BOUNDS]]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("auth.tacacsSaved"),
    onRefresh,
  });

  const securityModes = capabilities.values.security_modes;

  const openServerModal = (protocol: AuthProtocol, server: RadiusServer | TacacsServer | null) => {
    setModalProtocol(protocol);
    setModalServer(server);
    setModalKey((k) => k + 1);
    setModalOpen(true);
  };

  const askRemoval = (next: Removal) => {
    setRemoval(next);
    setRemovalError(null);
    setRemovalOpen(true);
  };

  const serversOf = (protocol: AuthProtocol): (RadiusServer | TacacsServer)[] =>
    protocol === "radius" ? radiusServers : tacacsServers;

  /** Removing the last server removes the section: the lab refuses settings without a server. */
  const removesSection = (r: Removal | null) => !!r && (r.server === null || serversOf(r.protocol).length <= 1);

  const handleRemove = async () => {
    if (!removal) return;
    const { protocol, server } = removal;
    const isRadius = protocol === "radius";
    const section = removesSection(removal);
    // The lab refuses a config whose servers are all disabled.
    const others = serversOf(protocol).filter((entry) => entry.server !== server);
    if (!section && !serversOf(protocol).find((entry) => entry.server === server)?.disable && others.every((entry) => entry.disable)) {
      setRemovalError(t("auth.lastEnabledServer"));
      return;
    }
    const send = () =>
      section
        ? isRadius
          ? systemSettingsService.deleteRadius()
          : systemSettingsService.deleteTacacs()
        : isRadius
          ? systemSettingsService.deleteRadiusServer(server ?? "")
          : systemSettingsService.deleteTacacsServer(server ?? "");
    const done = section
      ? isRadius
        ? t("auth.radiusSectionRemoved")
        : t("auth.tacacsSectionRemoved")
      : isRadius
        ? t("auth.radiusRemoved")
        : t("auth.tacacsRemoved");
    if (await run(send, done, setRemovalError, tc("deleteFailed"))) setRemovalOpen(false);
  };

  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const removalIsRadius = removal?.protocol === "radius";
  const removalTitle = removal?.server
    ? removalIsRadius ? t("auth.removeRadiusTitle") : t("auth.removeTacacsTitle")
    : removalIsRadius ? t("auth.removeRadiusSectionTitle") : t("auth.removeTacacsSectionTitle");
  const removalDescription = removal?.server
    ? removesSection(removal)
      ? t.rich(removalIsRadius ? "auth.removeLastRadiusConfirm" : "auth.removeLastTacacsConfirm", { name: removal.server, strong })
      : t.rich(removalIsRadius ? "auth.removeRadiusConfirm" : "auth.removeTacacsConfirm", { name: removal.server, strong })
    : removalIsRadius ? t("auth.removeRadiusSectionConfirm") : t("auth.removeTacacsSectionConfirm");

  const sectionActions = (protocol: AuthProtocol, configured: boolean, otherConfigured: boolean) =>
    !isReadOnly && (
      <>
        {configured && (
          <Button
            size="sm"
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={() => askRemoval({ protocol, server: null })}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {protocol === "radius" ? t("auth.removeRadiusSectionTitle") : t("auth.removeTacacsSectionTitle")}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => openServerModal(protocol, null)}
          disabled={otherConfigured}
          title={otherConfigured ? (protocol === "radius" ? t("auth.tacacsInUse") : t("auth.radiusInUse")) : undefined}
        >
          <Plus className="h-4 w-4 mr-2" />
          {tc("addServer")}
        </Button>
      </>
    );

  const rowActions = (protocol: AuthProtocol, server: RadiusServer | TacacsServer) =>
    !isReadOnly && (
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => openServerModal(protocol, server)} aria-label={tc("edit")}>
            <Edit2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => askRemoval({ protocol, server: server.server })}
            aria-label={tc("delete")}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </TableCell>
    );

  const statusBadge = (disabled: boolean) =>
    disabled ? <Badge variant="outline">{tc("disabled")}</Badge> : <Badge variant="secondary">{tc("enabled")}</Badge>;
  const unset = (value: number | null) => value ?? <span className="text-muted-foreground">{tc("default")}</span>;
  const globalHeading = <p className="text-sm font-medium pt-2 border-t">{t("auth.globalSettings")}</p>;

  return (
    <div className="space-y-6">
      {/* RADIUS */}
      <EditableCard
        title={t("auth.radiusTitle")}
        description={t("auth.radiusDescription")}
        card={radiusCard}
        canEdit={!isReadOnly && radiusServers.length > 0}
        actions={sectionActions("radius", radius !== null, tacacs !== null)}
      >
        {radiusServers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("auth.noRadius")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("server")}</TableHead>
                <TableHead>{tc("port")}</TableHead>
                <TableHead>{t("auth.priority")}</TableHead>
                <TableHead>{tc("timeoutSeconds")}</TableHead>
                <TableHead>{tc("status")}</TableHead>
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {radiusServers.map((s) => (
                <TableRow key={s.server}>
                  <TableCell className="font-mono">{s.server}</TableCell>
                  <TableCell>{unset(s.port)}</TableCell>
                  <TableCell>{unset(s.priority)}</TableCell>
                  <TableCell>{unset(s.timeout)}</TableCell>
                  <TableCell>{statusBadge(s.disable)}</TableCell>
                  {rowActions("radius", s)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {radius && (
          <>
            {globalHeading}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <ListField
                id="radius-security-mode"
                label={t("auth.securityMode")}
                value={radiusCard.shown.securityMode}
                names={securityModes}
                editing={radiusCard.editing}
                onChange={(securityMode) => radiusCard.update({ securityMode })}
              />
              <VrfField
                id="radius-vrf"
                label={tc("vrf")}
                value={radiusCard.shown.vrf}
                editing={radiusCard.editing}
                onChange={(vrf) => radiusCard.update({ vrf })}
              />
              <ValuesField
                id="radius-source-addresses"
                label={tc("sourceAddress")}
                values={radiusCard.shown.sourceAddresses}
                pending={radiusCard.shown.sourceInput}
                editing={radiusCard.editing}
                placeholder="192.0.2.1"
                onChange={(sourceAddresses) => radiusCard.update({ sourceAddresses })}
                onPendingChange={(sourceInput) => radiusCard.update({ sourceInput })}
              />
            </div>
          </>
        )}
      </EditableCard>

      {/* TACACS+ */}
      <EditableCard
        title={t("auth.tacacsTitle")}
        description={t("auth.tacacsDescription")}
        card={tacacsCard}
        canEdit={!isReadOnly && tacacsServers.length > 0}
        actions={sectionActions("tacacs", tacacs !== null, radius !== null)}
      >
        {tacacsServers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("auth.noTacacs")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc("server")}</TableHead>
                <TableHead>{tc("port")}</TableHead>
                <TableHead>{tc("status")}</TableHead>
                {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tacacsServers.map((s) => (
                <TableRow key={s.server}>
                  <TableCell className="font-mono">{s.server}</TableCell>
                  <TableCell>{unset(s.port)}</TableCell>
                  <TableCell>{statusBadge(s.disable)}</TableCell>
                  {rowActions("tacacs", s)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {tacacs && (
          <>
            {globalHeading}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <ListField
                id="tacacs-security-mode"
                label={t("auth.securityMode")}
                value={tacacsCard.shown.securityMode}
                names={securityModes}
                editing={tacacsCard.editing}
                onChange={(securityMode) => tacacsCard.update({ securityMode })}
              />
              <VrfField
                id="tacacs-vrf"
                label={tc("vrf")}
                value={tacacsCard.shown.vrf}
                editing={tacacsCard.editing}
                onChange={(vrf) => tacacsCard.update({ vrf })}
              />
              <TextField
                id="tacacs-source-address"
                label={tc("sourceAddress")}
                value={tacacsCard.shown.sourceAddress}
                editing={tacacsCard.editing}
                placeholder="192.0.2.1"
                onChange={(sourceAddress) => tacacsCard.update({ sourceAddress })}
              />
              <TextField
                id="tacacs-timeout"
                label={tc("timeoutSeconds")}
                value={tacacsCard.shown.timeout}
                editing={tacacsCard.editing}
                bounds={AUTH_TIMEOUT_BOUNDS}
                onChange={(timeout) => tacacsCard.update({ timeout })}
              />
            </div>
          </>
        )}
      </EditableCard>

      <AuthServerModal
        key={`auth-${modalKey}`}
        protocol={modalProtocol}
        open={modalOpen}
        onOpenChange={setModalOpen}
        server={modalServer}
        servers={serversOf(modalProtocol)}
        onSuccess={onRefresh}
      />

      <SettingsConfirmDialog
        open={removalOpen}
        title={removalTitle}
        description={removalDescription}
        actionLabel={tc("remove")}
        busyLabel={tc("removing")}
        busy={removing}
        error={removalError}
        onCancel={() => setRemovalOpen(false)}
        onConfirm={() => void handleRemove()}
      />
    </div>
  );
}
