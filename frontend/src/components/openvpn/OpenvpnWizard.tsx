"use client";

import { useState, type ComponentType, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { ArrowLeftRight, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Lock, Server, Users } from "lucide-react";
import { openvpnService, type OpenvpnCapabilities } from "@/lib/api/openvpn";
import {
  MODE_CLIENT,
  MODE_SERVER,
  MODE_SITE_TO_SITE,
  OPENVPN_PROBLEM_TAB,
  applyOpenvpnPatch,
  openvpnForm,
  openvpnProblems,
  openvpnSecurityKind,
  openvpnShows,
  openvpnValues,
  type OpenvpnForm,
  type OpenvpnPatch,
  type OpenvpnProblem,
  type OpenvpnTab,
} from "@/lib/api/openvpn-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";
import { withPendingValue } from "@/lib/multi-value-pending";
import { cn } from "@/lib/utils";
import { OpenvpnBasicFields } from "./OpenvpnBasicFields";
import { CheckField } from "@/components/network/EthernetSubInterfaceFields";
import { openvpnModeKey, useOpenvpnModeLabel, useOpenvpnProblemText } from "./OpenvpnFieldControls";
import { OpenvpnAuthFields, OpenvpnNetworkFields } from "./OpenvpnNetworkFields";
import { OpenvpnEncryptionFields, OpenvpnTlsFields } from "./OpenvpnSecurityFields";
import { OpenvpnServerFields } from "./OpenvpnServerFields";

const PICKS = ["pki"] as const;

const STEPS = ["mode", "basics", "network", "encryption", "authentication", "review"] as const;
const LAST_STEP = STEPS.length - 1;

/** The step holding the fields of each dialog tab; the wizard has no IP or mirror step. */
const TAB_STEP: Record<OpenvpnTab, number> = {
  basic: 1,
  network: 2,
  server: 2,
  encryption: 3,
  tls: 3,
  auth: 4,
  ip: LAST_STEP,
  mirror: LAST_STEP,
};

/** The step holding the field a save problem names. */
function problemStep(problem: OpenvpnProblem): number {
  if (problem.key === "modeRequired" || problem.key === "capabilitiesMissing") return 0;
  return TAB_STEP[OPENVPN_PROBLEM_TAB[problem.key]];
}

/** Of the form's save problems, the one on the earliest step up to `upTo`, or null when none is that early. */
function wizardStepProblem(problems: OpenvpnProblem[], upTo: number): { step: number; problem: OpenvpnProblem } | null {
  let found: { step: number; problem: OpenvpnProblem } | null = null;
  for (const problem of problems) {
    const step = problemStep(problem);
    if (step <= upTo && (!found || step < found.step)) found = { step, problem };
  }
  return found;
}

const MODE_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  [MODE_SERVER]: Server,
  [MODE_CLIENT]: Users,
  [MODE_SITE_TO_SITE]: ArrowLeftRight,
};

interface OpenvpnWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: OpenvpnCapabilities | null;
  /** Names of the configured OpenVPN interfaces. */
  existingNames: string[];
}

/** The page passes a `key` that changes per open, so every open starts from a new form. */
export function OpenvpnWizard({ open, onOpenChange, onSuccess, capabilities, existingNames }: OpenvpnWizardProps) {
  const t = useTranslations("openvpn");
  const tc = useTranslations("common");
  // The words every interface dialog shares.
  const te = useTranslations("ethernet");
  const modeLabel = useOpenvpnModeLabel();
  const problemText = useOpenvpnProblemText();

  const [form, setForm] = useState<OpenvpnForm>(() => ({ ...openvpnForm(null, existingNames), persistent_tunnel: true }));
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lists: { pki }, error: pkiError } = usePickLists(PICKS, open);
  const shows = openvpnShows(form, capabilities);

  const update = (patch: OpenvpnPatch) => {
    setError(null);
    setForm((f) => applyOpenvpnPatch(f, patch));
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // Next checks this step and the ones before it; a later step reports its own when it is reached.
    const issue = wizardStepProblem(openvpnProblems(null, form, capabilities, { existingNames }), step);
    if (issue) {
      setStep(issue.step);
      setError(problemText(issue.problem));
      return;
    }
    if (step < LAST_STEP) {
      setError(null);
      setStep(step + 1);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws, so the wizard stays open with the device error.
      await openvpnService.createInterface(form, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("errors.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  const stepTitles: Record<(typeof STEPS)[number], string> = {
    mode: t("mode"),
    basics: t("wizard.steps.basics"),
    network: t("tabs.network"),
    encryption: t("tabs.encryption"),
    authentication: t("wizard.steps.authentication"),
    review: t("wizard.steps.review"),
  };
  const securityKinds = { psk: t("fields.securityPsk"), tls: t("tabs.tls") };
  const fields = { form, update, capabilities, pki, disabled: loading, quick: true };
  const joined = (values: string[], typed = "") => withPendingValue(values, typed).join(t("shared.listSeparator"));
  const review: [string, string][] = [
    [t("mode"), modeLabel(form.mode)],
    [te("modal.interfaceName"), form.name.trim()],
    [tc("description"), form.description.trim()],
    [t("fields.deviceType"), form.device_type],
    [t("fields.protocol"), form.protocol],
    [t("fields.localHost"), shows.localEndpoint ? form.local_host.trim() : ""],
    [t("fields.localPort"), shows.localEndpoint ? form.local_port.trim() : ""],
    [t("fields.remoteHosts"), shows.remoteEndpoint ? joined(form.remote_host, form.drafts.remote_host) : ""],
    [t("fields.remotePort"), shows.remoteEndpoint ? form.remote_port.trim() : ""],
    [
      t("fields.localAddresses"),
      shows.tunnelAddresses ? joined(form.local_addresses.map((row) => row.address.trim()).filter(Boolean)) : "",
    ],
    [t("fields.remoteAddresses"), shows.tunnelAddresses ? joined(form.remote_address, form.drafts.remote_address) : ""],
    [t("server.subnets"), shows.server ? joined(form.server_subnets, form.drafts.server_subnets) : ""],
    [t("server.topology"), shows.server ? form.server_topology : ""],
    [
      t("server.pushRoutes"),
      shows.server ? joined(form.server_push_routes.map((row) => row.route.trim()).filter(Boolean)) : "",
    ],
    [t("fields.security"), shows.security ? securityKinds[openvpnSecurityKind(form)] : ""],
    [t("fields.sharedSecretKey"), shows.sharedSecret ? form.shared_secret_key : ""],
    [t("fields.caCertificates"), shows.tls ? joined(form.tls_ca_certificates) : ""],
    [t("fields.certificate"), shows.tls ? form.tls_certificate : ""],
    [t("fields.dhParameters"), shows.dhParams ? form.tls_dh_params : ""],
    [t("fields.tlsKey"), shows.tls && form.tls_key_mode ? form.tls_key : ""],
    [t("fields.tlsRole"), shows.tlsRole ? form.tls_role : ""],
    [
      t("fields.peerFingerprints"),
      shows.tls && shows.security ? joined(form.tls_peer_fingerprints, form.drafts.tls_peer_fingerprints) : "",
    ],
    [t("fields.cipher"), shows.cipher ? form.cipher : ""],
    [t("fields.ncpCiphers"), shows.ncpCiphers ? joined(form.ncp_ciphers) : ""],
    [t("fields.dataCiphers"), shows.dataCiphers ? joined(form.data_ciphers) : ""],
    [t("fields.dataCiphersFallback"), shows.dataCiphersFallback ? form.data_ciphers_fallback : ""],
    [t("fields.hash"), form.hash],
    [tc("username"), shows.authentication ? form.username.trim() : ""],
    [t("fields.persistentTunnel"), form.persistent_tunnel ? tc("enabled") : ""],
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("wizard.title")}</DialogTitle>
            <DialogDescription>
              {t("wizard.stepOf", { current: step + 1, total: STEPS.length, title: stepTitles[STEPS[step]] })}
            </DialogDescription>
          </DialogHeader>

          <Progress value={((step + 1) / STEPS.length) * 100} className="h-1" />

          <FormErrorLine message={pkiError} />

          <div className="min-h-[320px] space-y-4">
            {step === 0 && (
              <div role="radiogroup" aria-label={t("mode")} className="grid grid-cols-1 gap-3">
                {openvpnValues(capabilities, "mode").map((mode) => {
                  const Icon = Object.hasOwn(MODE_ICONS, mode) ? MODE_ICONS[mode] : Lock;
                  const selected = form.mode === mode;
                  const modeKey = openvpnModeKey(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={loading}
                      onClick={() => update({ mode })}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border p-4 text-left transition-colors",
                        selected ? "border-primary bg-primary/5" : "hover:bg-muted/50 border-border",
                      )}
                    >
                      <span className={cn("p-2 rounded-md", selected ? "bg-primary/10 text-primary" : "bg-muted")}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <span>
                        <span className="block font-semibold">{modeLabel(mode)}</span>
                        {modeKey && <span className="block text-xs text-muted-foreground">{t(`wizard.modeDesc.${modeKey}`)}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {step === 1 && <OpenvpnBasicFields {...fields} name={{ value: form.name, disabled: false }} />}

            {step === 2 && (
              <>
                <OpenvpnNetworkFields {...fields} />
                <OpenvpnServerFields {...fields} />
              </>
            )}

            {step === 3 && (
              <>
                <OpenvpnTlsFields {...fields} />
                <Separator />
                <OpenvpnEncryptionFields {...fields} />
              </>
            )}

            {step === 4 && (
              <>
                <OpenvpnAuthFields {...fields} />
                <CheckField
                  id="openvpn-wizard-persistent-tunnel"
                  label={t("fields.persistentTunnel")}
                  checked={form.persistent_tunnel}
                  onChange={(persistent_tunnel) => update({ persistent_tunnel })}
                  disabled={loading}
                />
              </>
            )}

            {step === LAST_STEP && (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  <span className="font-semibold">{t("wizard.reviewTitle")}</span>
                </div>
                <dl className="rounded-md border bg-muted/30 p-3 space-y-1 font-mono text-xs">
                  {review
                    .filter(([, value]) => value !== "")
                    .map(([label, value], index) => (
                      <div key={index} className="grid grid-cols-[160px_1fr] gap-2">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="break-all">{value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            )}
          </div>

          <FormErrorLine message={error} />
          <DialogFooter className="flex-row justify-between sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep(Math.max(step - 1, 0));
              }}
              disabled={step === 0 || loading}
            >
              <ChevronLeft className="h-4 w-4 mr-1" /> {t("shared.back")}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={loading}>
                {step < LAST_STEP ? (
                  <>
                    {t("wizard.next")} <ChevronRight className="h-4 w-4 ml-1" />
                  </>
                ) : loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {tc("creating")}
                  </>
                ) : (
                  te("modal.createInterface")
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
