"use client";

export const dynamic = 'force-dynamic';

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  Eraser,
  Eye,
  FileText,
  Key,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CAModal,
  CertificateModal,
  DHModal,
  KeyPairModal,
  OpenSSHModal,
  OpenVPNSecretModal,
  PKIDetailSheet,
  X509DefaultsModal,
  type PKIViewingItem,
} from "@/components/pki";
import { usePermissions } from "@/hooks/usePermissions";
import {
  pkiService,
  type PKICA,
  type PKICapabilities,
  type PKICertificate,
  type PKIConfigResponse,
  type PKIDH,
  type PKIKeyPair,
  type PKIOpenSSH,
  type PKIOpenVPNSharedSecret,
} from "@/lib/api/pki";
import {
  pkiConfirmSubjectPresent,
  pkiItemNames,
  x509DefaultsPresent,
  type PKIConfirmSubject,
} from "@/lib/api/pki-save-ops";
import { FeatureGroup } from "@/lib/api/user-management";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import { pkiTabFromSearch, type PkiTab } from "@/lib/query-tabs";
import { Loads } from "@/lib/refused-reads";
import { cn } from "@/lib/utils";

/** The open dialog and what it edits (null for Add); kept after close so its text does not flip while it animates out. */
type ModalState =
  | { kind: "ca"; entry: PKICA | null }
  | { kind: "certificate"; entry: PKICertificate | null }
  | { kind: "dh"; entry: PKIDH | null }
  | { kind: "key_pair"; entry: PKIKeyPair | null }
  | { kind: "openssh"; entry: PKIOpenSSH | null }
  | { kind: "openvpn"; entry: PKIOpenVPNSharedSecret | null }
  | { kind: "x509" };

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

function PKIPageInner() {
  const t = useTranslations("pki");
  const tc = useTranslations("common");
  const searchParams = useSearchParams();
  const { canRead, canWrite, isLoading: permissionsLoading } = usePermissions();
  const hasRead = canRead(FeatureGroup.PKI);
  const hasWrite = canWrite(FeatureGroup.PKI);

  const [config, setConfig] = useState<PKIConfigResponse | null>(null);
  const [capabilities, setCapabilities] = useState<PKICapabilities | null>(null);
  // Capabilities depend only on the device version: fetched once, reused by every reload.
  const capabilitiesRef = useRef<PKICapabilities | null>(null);
  const [loads] = useState(() => new Loads());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nav and search links pick the tab; a new link wins over the tab clicked before it.
  const urlTab = pkiTabFromSearch((key) => searchParams.get(key));
  const [shownUrlTab, setShownUrlTab] = useState(urlTab);
  const [tab, setTab] = useState<PkiTab>(urlTab ?? "certificates");
  if (urlTab !== shownUrlTab) {
    setShownUrlTab(urlTab);
    setTab(urlTab ?? "certificates");
  }

  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  const [viewing, setViewing] = useState<PKIViewingItem | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewKey, setViewKey] = useState(0);

  // The subject stays set after close, so the text does not change while the dialog animates out.
  const [confirmSubject, setConfirmSubject] = useState<PKIConfirmSubject | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadData = useCallback(
    async (refresh: boolean): Promise<void> => {
      const overtaken = loads.begin();
      try {
        const [caps, next] = await Promise.all([
          capabilitiesRef.current ?? pkiService.getCapabilities(),
          pkiService.getConfig(refresh),
        ]);
        if (overtaken()) return;
        capabilitiesRef.current = caps;
        setCapabilities(caps);
        setConfig(next);
        setError(null);
      } catch (err) {
        if (overtaken()) return;
        setError(caughtMessage(err, t("page.failedToLoad")));
      } finally {
        if (!overtaken()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [loads, t],
  );

  useEffect(() => {
    if (permissionsLoading || !hasRead) return;
    void loadData(false);
  }, [loadData, permissionsLoading, hasRead]);

  /** Re-read from the device without swapping the page for the spinner. */
  const reload = () => {
    setRefreshing(true);
    return loadData(true);
  };

  const retry = () => {
    setLoading(true);
    void loadData(true);
  };

  if (!hasRead && !permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-full">
          <div className="text-center space-y-4">
            <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
            <p className="text-lg font-medium">{t("page.accessDenied")}</p>
            <p className="text-sm text-muted-foreground">{t("page.noPermission")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (loading || permissionsLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-full">
          <LoadingSpinner />
        </div>
      </AppLayout>
    );
  }

  if (!config || !capabilities) {
    return (
      <AppLayout>
        <div className="flex flex-col items-center justify-center h-full gap-4">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <FormErrorLine message={error} />
          <Button variant="outline" onClick={retry}>
            <RefreshCw className="h-4 w-4 mr-2" />
            {tc("retry")}
          </Button>
        </div>
      </AppLayout>
    );
  }

  const openModal = (next: ModalState) => {
    if (!hasWrite) return;
    setModal(next);
    setModalKey((key) => key + 1);
    setModalOpen(true);
  };

  const openView = (next: PKIViewingItem) => {
    setViewing(next);
    setViewKey((key) => key + 1);
    setViewOpen(true);
  };

  const openConfirm = (subject: PKIConfirmSubject) => {
    if (!hasWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  const pageConfirm = (subject: PKIConfirmSubject): PageConfirmAction => {
    const shared = { destructive: true, onSuccess: () => void reload() };
    switch (subject.kind) {
      case "all":
        return {
          ...shared,
          title: t("page.deleteAllTitle"),
          description: t("page.deleteAllConfirm"),
          confirmLabel: tc("delete"),
          failedMessage: t("page.deleteAllFailed"),
          run: answeredRun(() => pkiService.deleteAllPKI(), t("page.deleteAllFailed")),
        };
      case "x509":
        return {
          ...shared,
          title: t("page.clearX509Title"),
          description: t("page.clearX509Confirm"),
          confirmLabel: t("page.clearDefaults"),
          failedMessage: t("page.clearX509Failed"),
          run: answeredRun(() => pkiService.clearX509Defaults(), t("page.clearX509Failed")),
        };
      default: {
        const { kind, name } = subject;
        const failed = t("delete.failed", { name });
        return {
          ...shared,
          title: t("delete.title", { type: t(`itemTypes.${kind}`), name }),
          description: t("delete.confirm", { name }),
          confirmLabel: tc("delete"),
          failedMessage: failed,
          run: answeredRun(() => pkiService.deleteItem(kind, name), failed),
        };
      }
    }
  };
  // The page stays mounted across a reload: a subject the reload dropped closes the confirm.
  const subjectPresent = !!confirmSubject && pkiConfirmSubjectPresent(config, confirmSubject);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const presence = (value: string | null | undefined) =>
    value ? (
      <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("shared.present")}</Badge>
    ) : (
      <span className="text-muted-foreground text-sm">{tc("notSet")}</span>
    );

  /** The badges a row has, else a dash. */
  const badges = (...items: (ReactNode | false)[]) =>
    items.some(Boolean) ? <div className="flex gap-1 flex-wrap">{items}</div> : <Dash />;
  const protectedBadge = (item: { password_protected: boolean }) =>
    item.password_protected && <Badge key="protected" variant="outline">{t("shared.protected")}</Badge>;
  const revokedBadge = (item: { revoke: boolean }) =>
    item.revoke && <Badge key="revoked" variant="destructive">{t("shared.revoked")}</Badge>;

  const section = (value: PkiTab, title: string, actions: ReactNode, children: ReactNode) => (
    <TabsContent value={value} className="mt-4">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {hasWrite && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </TabsContent>
  );

  const addButton = (label: string, next: ModalState) => (
    <Button size="sm" onClick={() => openModal(next)} disabled={refreshing}>
      <Plus className="h-4 w-4 mr-2" />
      {label}
    </Button>
  );

  /** One kind's table: its name column, the columns given, and the row actions. */
  const table = <Item extends { name: string }>(
    items: Item[],
    emptyText: string,
    columns: { head: string; cell: (item: Item) => ReactNode }[],
    subject: (item: Item) => PKIViewingItem,
    editModal: (item: Item) => ModalState,
  ) => (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{tc("name")}</TableHead>
            {columns.map(({ head }) => (
              <TableHead key={head}>{head}</TableHead>
            ))}
            <TableHead className="w-[120px]">{tc("actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns.length + 2} className="text-center text-muted-foreground py-8">
                {emptyText}
              </TableCell>
            </TableRow>
          ) : (
            items.map((item) => {
              const { name } = item;
              const labels = {
                view: t("rowActions.view", { name }),
                edit: t("rowActions.edit", { name }),
                delete: t("rowActions.delete", { name }),
              };
              return (
                <TableRow key={name}>
                  <TableCell className="font-medium">{name}</TableCell>
                  {columns.map(({ head, cell }) => (
                    <TableCell key={head}>{cell(item)}</TableCell>
                  ))}
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={labels.view}
                        title={labels.view}
                        onClick={() => openView(subject(item))}
                        disabled={refreshing}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {hasWrite && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={labels.edit}
                            title={labels.edit}
                            onClick={() => openModal(editModal(item))}
                            disabled={refreshing}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={labels.delete}
                            title={labels.delete}
                            onClick={() => openConfirm({ kind: subject(item).type, name })}
                            disabled={refreshing}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </Card>
  );

  const stats = [
    { icon: ShieldCheck, label: t("page.statCAs"), total: config.totals.ca },
    { icon: FileText, label: t("page.certificates"), total: config.totals.certificates },
    { icon: Key, label: t("page.statDHParams"), total: config.totals.dh },
    { icon: Key, label: t("page.keyPairs"), total: config.totals.key_pairs },
    { icon: Terminal, label: "OpenSSH", total: config.totals.openssh },
    { icon: Lock, label: "OpenVPN", total: config.totals.openvpn_shared_secrets },
  ];

  const defaults = config.x509_defaults;
  const defaultLeaves = [
    { label: t("shared.country"), value: defaults.country },
    { label: t("shared.state"), value: defaults.state },
    { label: t("shared.locality"), value: defaults.locality },
    { label: t("shared.organization"), value: defaults.organization },
  ];

  const dialog = { open: modalOpen, onOpenChange: setModalOpen, onSuccess: () => void reload() };

  return (
    <AppLayout>
      <div className="flex flex-col h-full overflow-hidden">
        <div className="p-6 border-b bg-background">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-xl bg-primary/10">
                <ShieldCheck className="h-8 w-8 text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold">{t("page.title")}</h1>
                  {config.configured ? (
                    <Badge variant="secondary" className="bg-green-500/10 text-green-600">{t("page.configured")}</Badge>
                  ) : (
                    <Badge variant="secondary">{t("page.notConfigured")}</Badge>
                  )}
                  {!hasWrite && <Badge variant="secondary">{tc("readOnly")}</Badge>}
                </div>
                <p className="text-muted-foreground">{t("page.subtitle")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {hasWrite && config.configured && (
                <Button variant="outline" size="sm" onClick={() => openConfirm({ kind: "all" })} disabled={refreshing}>
                  <Trash2 className="h-4 w-4 mr-2 text-destructive" />
                  {t("page.deleteAll")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void reload()} disabled={refreshing}>
                <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
                {tc("refresh")}
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3">
              <FormErrorLine message={error} />
            </div>
          )}

          <div className="grid grid-cols-6 gap-3 mt-4">
            {stats.map(({ icon: Icon, label, total }) => (
              <Card key={label} className="p-3">
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{label}</span>
                </div>
                <p className="text-2xl font-bold mt-1">{total}</p>
              </Card>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          <Tabs value={tab} onValueChange={(value) => setTab(value as PkiTab)}>
            <TabsList>
              <TabsTrigger value="certificates">{t("page.certificates")}</TabsTrigger>
              <TabsTrigger value="ca">{t("page.certificateAuthorities")}</TabsTrigger>
              <TabsTrigger value="keypairs">{t("page.keyPairs")}</TabsTrigger>
              <TabsTrigger value="dh">{t("shared.dhParameters")}</TabsTrigger>
              <TabsTrigger value="openssh">OpenSSH</TabsTrigger>
              <TabsTrigger value="openvpn">OpenVPN</TabsTrigger>
              <TabsTrigger value="x509">{t("page.x509Defaults")}</TabsTrigger>
            </TabsList>

            {section(
              "certificates",
              t("page.certificates"),
              addButton(t("page.addCertificate"), { kind: "certificate", entry: null }),
              table(
                config.certificates,
                t("page.noCertificates"),
                [
                  {
                    head: t("page.colType"),
                    cell: (cert) =>
                      cert.acme ? (
                        <Badge variant="secondary" className="bg-blue-500/10 text-blue-600">ACME</Badge>
                      ) : (
                        <Badge variant="secondary">{t("shared.manual")}</Badge>
                      ),
                  },
                  { head: t("shared.certificate"), cell: (cert) => presence(cert.certificate) },
                  { head: t("shared.privateKey"), cell: (cert) => presence(cert.private_key) },
                  { head: tc("description"), cell: (cert) => cert.description || <Dash /> },
                  { head: tc("status"), cell: (cert) => badges(revokedBadge(cert), protectedBadge(cert)) },
                ],
                (item) => ({ type: "certificate", item }),
                (entry) => ({ kind: "certificate", entry }),
              ),
            )}

            {section(
              "ca",
              t("page.certificateAuthorities"),
              addButton(t("page.addCA"), { kind: "ca", entry: null }),
              table(
                config.ca,
                t("page.noCAs"),
                [
                  { head: t("shared.certificate"), cell: (ca) => presence(ca.certificate) },
                  { head: t("shared.privateKey"), cell: (ca) => presence(ca.private_key) },
                  { head: tc("description"), cell: (ca) => ca.description || <Dash /> },
                  {
                    head: tc("status"),
                    cell: (ca) =>
                      badges(
                        revokedBadge(ca),
                        ca.system_install && <Badge key="system" variant="outline">{t("shared.systemInstall")}</Badge>,
                        protectedBadge(ca),
                        ca.crl.length > 0 && (
                          <Badge key="crl" variant="outline">{t("shared.crlCount", { count: ca.crl.length })}</Badge>
                        ),
                      ),
                  },
                ],
                (item) => ({ type: "ca", item }),
                (entry) => ({ kind: "ca", entry }),
              ),
            )}

            {section(
              "keypairs",
              t("page.keyPairs"),
              addButton(t("page.addKeyPair"), { kind: "key_pair", entry: null }),
              table(
                config.key_pairs,
                t("page.noKeyPairs"),
                [
                  { head: t("shared.privateKey"), cell: (pair) => presence(pair.private_key) },
                  { head: t("shared.publicKey"), cell: (pair) => presence(pair.public_key) },
                  { head: tc("status"), cell: (pair) => badges(protectedBadge(pair)) },
                ],
                (item) => ({ type: "key_pair", item }),
                (entry) => ({ kind: "key_pair", entry }),
              ),
            )}

            {section(
              "dh",
              t("shared.dhParameters"),
              addButton(t("page.addDHParameters"), { kind: "dh", entry: null }),
              table(
                config.dh,
                t("page.noDH"),
                [{ head: t("page.colParameters"), cell: (dh) => presence(dh.parameters) }],
                (item) => ({ type: "dh", item }),
                (entry) => ({ kind: "dh", entry }),
              ),
            )}

            {section(
              "openssh",
              t("page.openSSHKeys"),
              addButton(t("page.addOpenSSHKey"), { kind: "openssh", entry: null }),
              table(
                config.openssh,
                t("page.noOpenSSH"),
                [
                  { head: t("shared.privateKey"), cell: (key) => presence(key.private_key) },
                  { head: t("shared.publicKey"), cell: (key) => presence(key.public_key) },
                  { head: t("page.colType"), cell: (key) => key.public_type || <Dash /> },
                  { head: tc("status"), cell: (key) => badges(protectedBadge(key)) },
                ],
                (item) => ({ type: "openssh", item }),
                (entry) => ({ kind: "openssh", entry }),
              ),
            )}

            {section(
              "openvpn",
              t("page.openVPNSecrets"),
              addButton(t("page.addSharedSecret"), { kind: "openvpn", entry: null }),
              table(
                config.openvpn_shared_secrets,
                t("page.noOpenVPN"),
                [
                  { head: t("shared.key"), cell: (secret) => presence(secret.key) },
                  { head: t("shared.version"), cell: (secret) => secret.version || <Dash /> },
                ],
                (item) => ({ type: "openvpn", item }),
                (entry) => ({ kind: "openvpn", entry }),
              ),
            )}

            {section(
              "x509",
              t("page.x509Defaults"),
              <>
                {x509DefaultsPresent(defaults) && (
                  <Button size="sm" variant="outline" onClick={() => openConfirm({ kind: "x509" })} disabled={refreshing}>
                    <Eraser className="h-4 w-4 mr-2" />
                    {t("page.clearDefaults")}
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => openModal({ kind: "x509" })} disabled={refreshing}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {t("page.editDefaults")}
                </Button>
              </>,
              <Card className="p-6">
                <div className="grid grid-cols-2 gap-6">
                  {defaultLeaves.map(({ label, value }) => (
                    <div key={label}>
                      <p className="text-sm font-medium text-muted-foreground">{label}</p>
                      <p className="mt-1">{value || <Dash />}</p>
                    </div>
                  ))}
                </div>
              </Card>,
            )}
          </Tabs>
        </div>
      </div>

      {viewing && (
        <PKIDetailSheet
          key={`view-${viewKey}`}
          open={viewOpen}
          onOpenChange={setViewOpen}
          viewing={viewing}
          canReveal={hasWrite}
        />
      )}

      {modal?.kind === "ca" && (
        <CAModal
          key={`ca-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          x509Defaults={defaults}
          existingNames={pkiItemNames(config, "ca")}
        />
      )}
      {modal?.kind === "certificate" && (
        <CertificateModal
          key={`certificate-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          capabilities={capabilities}
          availableCAs={config.ca}
          x509Defaults={defaults}
          existingNames={pkiItemNames(config, "certificate")}
        />
      )}
      {modal?.kind === "dh" && (
        <DHModal
          key={`dh-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          existingNames={pkiItemNames(config, "dh")}
        />
      )}
      {modal?.kind === "key_pair" && (
        <KeyPairModal
          key={`key-pair-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          existingNames={pkiItemNames(config, "key_pair")}
        />
      )}
      {modal?.kind === "openssh" && (
        <OpenSSHModal
          key={`openssh-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          capabilities={capabilities}
          existingNames={pkiItemNames(config, "openssh")}
        />
      )}
      {modal?.kind === "openvpn" && (
        <OpenVPNSecretModal
          key={`openvpn-${modalKey}`}
          {...dialog}
          existing={modal.entry}
          existingNames={pkiItemNames(config, "openvpn")}
        />
      )}
      {modal?.kind === "x509" && <X509DefaultsModal key={`x509-${modalKey}`} {...dialog} current={defaults} />}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </AppLayout>
  );
}

export default function PKIPage() {
  return (
    <Suspense>
      <PKIPageInner />
    </Suspense>
  );
}
