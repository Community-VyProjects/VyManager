"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { VrfSelect } from "@/components/ui/vrf-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { Edit2, Plus, Trash2 } from "lucide-react";
import {
  leafText,
  systemSettingsService,
  type RadiusConfig,
  type RadiusGlobalValues,
  type RadiusServer,
  type SystemConfig,
  type SystemCapabilities,
  type TacacsConfig,
  type TacacsGlobalValues,
  type TacacsServer,
} from "@/lib/api/system-settings";
import { thrownMessage } from "@/lib/api-error";
import { useToast } from "@/hooks/useToast";
import { beginSave } from "@/lib/pending-signal";
import { AuthServerModal, type AuthProtocol } from "./AuthServerModal";
import { SettingsConfirmDialog } from "./SettingsConfirmDialog";
import { failedSaveMessage } from "./save-results";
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

function radiusGlobal(radius: RadiusConfig | null): RadiusGlobalValues {
  return {
    securityMode: radius?.security_mode ?? "",
    sourceAddresses: radius?.source_addresses ?? [],
    vrf: radius?.vrf ?? "",
  };
}

function tacacsGlobal(tacacs: TacacsConfig | null): TacacsGlobalValues {
  return {
    securityMode: tacacs?.security_mode ?? "",
    sourceAddress: tacacs?.source_address ?? "",
    timeout: leafText(tacacs?.timeout),
    vrf: tacacs?.vrf ?? "",
  };
}

export function LoginAuthPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemLogin");
  const tc = useTranslations("common");
  const { toast } = useToast();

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
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);

  // Global settings drafts
  const [editingRadiusGlobal, setEditingRadiusGlobal] = useState(false);
  const [radiusDraft, setRadiusDraft] = useState<RadiusGlobalValues>(() => radiusGlobal(radius));
  const [radiusSrcInput, setRadiusSrcInput] = useState("");
  const [radiusSaving, setRadiusSaving] = useState(false);
  const [radiusError, setRadiusError] = useState<string | null>(null);

  const [editingTacacsGlobal, setEditingTacacsGlobal] = useState(false);
  const [tacacsDraft, setTacacsDraft] = useState<TacacsGlobalValues>(() => tacacsGlobal(tacacs));
  const [tacacsSaving, setTacacsSaving] = useState(false);
  const [tacacsError, setTacacsError] = useState<string | null>(null);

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

  /** Removing the last server removes the section: the lab refuses settings without a server. */
  const removesSection = (r: Removal | null) =>
    !!r && (r.server === null || (r.protocol === "radius" ? radiusServers : tacacsServers).length <= 1);

  const handleRemove = async () => {
    const staged = beginSave();
    if (!removal) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      const isRadius = removal.protocol === "radius";
      const result = removesSection(removal)
        ? isRadius
          ? await systemSettingsService.deleteRadius()
          : await systemSettingsService.deleteTacacs()
        : isRadius
          ? await systemSettingsService.deleteRadiusServer(removal.server ?? "")
          : await systemSettingsService.deleteTacacsServer(removal.server ?? "");
      const refused = failedSaveMessage(result, t("auth.deleteServerFailed"));
      if (refused) {
        setRemovalError(refused);
        return;
      }
      if (staged()) toast.staged(isRadius ? t("auth.radiusRemoved") : t("auth.tacacsRemoved"));
      setRemovalOpen(false);
      onRefresh();
    } catch (err) {
      setRemovalError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setRemoving(false);
    }
  };

  const handleSaveRadiusGlobal = async () => {
    const staged = beginSave();
    if (!radius) return;
    setRadiusError(null);
    // An address typed but not yet added with "+" or Enter still counts.
    const after = { ...radiusDraft, sourceAddresses: listWithDraft(radiusDraft.sourceAddresses, radiusSrcInput) };
    setRadiusDraft(after);
    setRadiusSrcInput("");
    setRadiusSaving(true);
    try {
      const result = await systemSettingsService.saveRadiusGlobal(radius, after);
      const refused = failedSaveMessage(result, t("auth.saveFailed"));
      if (refused) {
        setRadiusError(refused);
        return;
      }
      if (staged()) toast.staged(t("auth.radiusSaved"));
      setEditingRadiusGlobal(false);
      onRefresh();
    } catch (err) {
      setRadiusError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setRadiusSaving(false);
    }
  };

  const handleSaveTacacsGlobal = async () => {
    const staged = beginSave();
    if (!tacacs) return;
    setTacacsError(null);
    const out = rangeProblem([[tc("timeoutSeconds"), tacacsDraft.timeout, AUTH_TIMEOUT_BOUNDS]]);
    if (out) {
      setTacacsError(tc("rangeError", { field: out.field, min: out.min, max: out.max }));
      return;
    }
    setTacacsSaving(true);
    try {
      const result = await systemSettingsService.saveTacacsGlobal(tacacs, tacacsDraft);
      const refused = failedSaveMessage(result, t("auth.saveFailed"));
      if (refused) {
        setTacacsError(refused);
        return;
      }
      if (staged()) toast.staged(t("auth.tacacsSaved"));
      setEditingTacacsGlobal(false);
      onRefresh();
    } catch (err) {
      setTacacsError(thrownMessage(err, tc("unexpectedError")));
    } finally {
      setTacacsSaving(false);
    }
  };

  const notConfigured = <span className="text-muted-foreground">{tc("notConfigured")}</span>;
  const shownValue = (value: string | number | null | undefined): ReactNode =>
    value == null || value === "" ? notConfigured : <span className="font-mono">{value}</span>;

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
      <div className="flex gap-2">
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
      </div>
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

  const globalHeader = (editing: boolean, canEdit: boolean, onEdit: () => void, onCancel: () => void, onSave: () => void, saving: boolean) => (
    <div className="flex items-center justify-between mb-2">
      <span className="text-sm font-medium">{t("auth.globalSettings")}</span>
      {!isReadOnly && !editing && canEdit && (
        <Button variant="ghost" size="sm" onClick={onEdit}>
          <Edit2 className="h-3 w-3 mr-1" />
          {tc("edit")}
        </Button>
      )}
      {editing && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onCancel} disabled={saving}>{tc("cancel")}</Button>
          <Button size="sm" onClick={onSave} disabled={saving}>{saving ? tc("saving") : tc("save")}</Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* RADIUS */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("auth.radiusTitle")}</CardTitle>
              <CardDescription>{t("auth.radiusDescription")}</CardDescription>
            </div>
            {sectionActions("radius", radius !== null, tacacs !== null)}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {radiusServers.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("auth.noRadius")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc("server")}</TableHead>
                  <TableHead>{tc("port")}</TableHead>
                  <TableHead>{t("auth.priority")}</TableHead>
                  <TableHead>{t("auth.timeout")}</TableHead>
                  <TableHead>{tc("status")}</TableHead>
                  {!isReadOnly && <TableHead className="text-right">{tc("actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {radiusServers.map((s) => (
                  <TableRow key={s.server}>
                    <TableCell className="font-mono">{s.server}</TableCell>
                    <TableCell>{s.port ?? <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                    <TableCell>{s.priority ?? <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                    <TableCell>{s.timeout != null ? `${s.timeout}s` : <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                    <TableCell>{statusBadge(s.disable)}</TableCell>
                    {rowActions("radius", s)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {radius && (
            <div className="pt-2 border-t">
              {globalHeader(
                editingRadiusGlobal,
                radiusServers.length > 0,
                () => {
                  setRadiusDraft(radiusGlobal(radius));
                  setRadiusSrcInput("");
                  setRadiusError(null);
                  setEditingRadiusGlobal(true);
                },
                () => { setEditingRadiusGlobal(false); setRadiusError(null); },
                handleSaveRadiusGlobal,
                radiusSaving,
              )}
              {editingRadiusGlobal ? (
                <div className="space-y-3">
                  <FormErrorLine message={radiusError} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="radius-security-mode">{t("auth.securityMode")}</Label>
                      <NamedListSelect
                        id="radius-security-mode"
                        value={radiusDraft.securityMode}
                        names={securityModes}
                        onValueChange={(securityMode) => setRadiusDraft({ ...radiusDraft, securityMode })}
                        noneLabel={tc("default")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="radius-vrf">{tc("vrf")}</Label>
                      <VrfSelect
                        id="radius-vrf"
                        value={radiusDraft.vrf}
                        onValueChange={(vrf) => setRadiusDraft({ ...radiusDraft, vrf })}
                        noneLabel={tc("default")}
                      />
                    </div>
                  </div>
                  <MultiValueInput
                    id="radius-source-addresses"
                    label={tc("sourceAddress")}
                    values={radiusDraft.sourceAddresses}
                    onChange={(sourceAddresses) => setRadiusDraft({ ...radiusDraft, sourceAddresses })}
                    draft={radiusSrcInput}
                    onDraftChange={setRadiusSrcInput}
                    placeholder="192.0.2.1"
                    addLabel={tc("addValue", { label: tc("sourceAddress") })}
                    removeLabel={(value) => tc("removeValue", { value })}
                    disabled={radiusSaving}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <span className="text-muted-foreground">{t("auth.securityMode")}: </span>
                    {shownValue(radius.security_mode)}
                  </div>
                  <div>
                    <span className="text-muted-foreground">{tc("vrf")}: </span>
                    {shownValue(radius.vrf)}
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("auth.sourceAddressLabel")}</span>
                    {radius.source_addresses.length > 0 ? (
                      <span className="font-mono">{radius.source_addresses.join(", ")}</span>
                    ) : notConfigured}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* TACACS+ */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t("auth.tacacsTitle")}</CardTitle>
              <CardDescription>{t("auth.tacacsDescription")}</CardDescription>
            </div>
            {sectionActions("tacacs", tacacs !== null, radius !== null)}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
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
                    <TableCell>{s.port ?? <span className="text-muted-foreground">{tc("default")}</span>}</TableCell>
                    <TableCell>{statusBadge(s.disable)}</TableCell>
                    {rowActions("tacacs", s)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {tacacs && (
            <div className="pt-2 border-t">
              {globalHeader(
                editingTacacsGlobal,
                tacacsServers.length > 0,
                () => {
                  setTacacsDraft(tacacsGlobal(tacacs));
                  setTacacsError(null);
                  setEditingTacacsGlobal(true);
                },
                () => { setEditingTacacsGlobal(false); setTacacsError(null); },
                handleSaveTacacsGlobal,
                tacacsSaving,
              )}
              {editingTacacsGlobal ? (
                <div className="space-y-3">
                  <FormErrorLine message={tacacsError} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="tacacs-security-mode">{t("auth.securityMode")}</Label>
                      <NamedListSelect
                        id="tacacs-security-mode"
                        value={tacacsDraft.securityMode}
                        names={securityModes}
                        onValueChange={(securityMode) => setTacacsDraft({ ...tacacsDraft, securityMode })}
                        noneLabel={tc("default")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tacacs-vrf">{tc("vrf")}</Label>
                      <VrfSelect
                        id="tacacs-vrf"
                        value={tacacsDraft.vrf}
                        onValueChange={(vrf) => setTacacsDraft({ ...tacacsDraft, vrf })}
                        noneLabel={tc("default")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tacacs-source-address">{tc("sourceAddress")}</Label>
                      <Input
                        id="tacacs-source-address"
                        value={tacacsDraft.sourceAddress}
                        onChange={(e) => setTacacsDraft({ ...tacacsDraft, sourceAddress: e.target.value })}
                        placeholder="192.0.2.1"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tacacs-timeout">{tc("timeoutSeconds")}</Label>
                      <Input
                        id="tacacs-timeout"
                        inputMode="numeric"
                        value={tacacsDraft.timeout}
                        onChange={(e) => setTacacsDraft({ ...tacacsDraft, timeout: e.target.value })}
                        placeholder={`${AUTH_TIMEOUT_BOUNDS.min}-${AUTH_TIMEOUT_BOUNDS.max}`}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                  <div>
                    <span className="text-muted-foreground">{t("auth.securityMode")}: </span>
                    {shownValue(tacacs.security_mode)}
                  </div>
                  <div>
                    <span className="text-muted-foreground">{tc("vrf")}: </span>
                    {shownValue(tacacs.vrf)}
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("auth.sourceAddressLabel")}</span>
                    {shownValue(tacacs.source_address)}
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("auth.timeoutLabel")}</span>
                    {tacacs.timeout != null ? `${tacacs.timeout}s` : <span className="text-muted-foreground">{tc("default")}</span>}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <AuthServerModal
        key={`auth-${modalKey}`}
        protocol={modalProtocol}
        open={modalOpen}
        onOpenChange={setModalOpen}
        server={modalServer}
        servers={modalProtocol === "radius" ? radiusServers : tacacsServers}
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
        onConfirm={handleRemove}
      />
    </div>
  );
}
