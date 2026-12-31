"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Check, Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalAddress } from "@/lib/validators/ip-address";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { LineLoading } from "@/components/ui/part-loading";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { OwnCertificateOffer } from "@/components/sites/OwnCertificateOffer";
import { configService } from "@/lib/api/config";
import {
  routerSetupService,
  type RouterSetupOffer,
  type RouterSetupFailure,
  type RouterSetupPreview,
  type RouterSetupRequest,
  type RouterSetupResult,
  type WanMode,
} from "@/lib/api/router-setup";
import { answeredMessage } from "@/lib/api-error";
import { useSession } from "@/lib/auth-client";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isSystemAdministrator } from "@/components/sites/sites-form";
import { useSessionStore } from "@/store/session-store";
import { useNavTitle } from "@/i18n/nav-title";
import {
  initialDraft,
  isSectionId,
  lanAddressOf,
  lanPortFor,
  sectionPages,
  SETUP_STEPS,
  setupFailureText,
  setupRequest,
  stepProblem,
  suggestedLan,
  wanDefaults,
  type SetupDraft,
  type SetupProblem,
} from "./router-setup";
import { isFieldRange } from "@/lib/save-issue";

interface RouterSetupWizardProps {
  instanceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offer: RouterSetupOffer;
}

const WAN_MODES: readonly WanMode[] = ["dhcp", "static", "pppoe"];

/** Seeded from the offer on mount; the caller remounts it (a new `key`) on every open. */
export function RouterSetupWizard({ instanceId, open, onOpenChange, offer }: RouterSetupWizardProps) {
  const t = useTranslations("routerSetup");
  const tc = useTranslations("common");
  const tp = useTranslations("pppoe");
  const rangeLabels = {
    vlan: "VLAN",
    prefixLength: t("prefixLength"),
    lanPrefix: t("lanPrefixLength"),
  };
  const navTitle = useNavTitle();
  const locale = useLocale();
  const ts = useTranslations("sites");
  const { data: session } = useSession();
  const instanceName = useSessionStore((state) => state.activeSession?.instance_name) ?? "";
  const [draft, setDraft] = useState<SetupDraft>(() =>
    initialDraft(offer, Intl.DateTimeFormat().resolvedOptions().timeZone),
  );
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The commands on screen and the choice they are of: that choice is what gets applied.
  const [review, setReview] = useState<{ request: RouterSetupRequest; sections: RouterSetupPreview["sections"] } | null>(null);
  const [result, setResult] = useState<RouterSetupResult | null>(null);
  const [kept, setKept] = useState(false);
  const [hardware, setHardware] = useState<{ ports: string; available: boolean } | null>(null);

  const step = SETUP_STEPS[index];
  const update = (patch: Partial<SetupDraft>) => setDraft((present) => ({ ...present, ...patch }));
  const portPair = `${draft.wanPort} ${draft.lanPort}`;
  const hardwareAvailable = hardware?.ports === portPair && hardware.available;
  const suggestion = suggestedLan(offer, draft);

  useEffect(() => {
    if (!open || step !== "router") return;
    let stale = false;
    routerSetupService
      .getHardwareOffload(portPair.split(" "))
      .then(({ available }) => {
        if (!stale) setHardware({ ports: portPair, available });
      })
      // Not known is not available: the option stays away and software is used.
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [open, step, portPair]);

  const problemText = (issue: SetupProblem): string => {
    if ("account" in issue) {
      const { problem, params } = issue.account;
      return isSecretMaskProblem(problem) ? tc(problem, { field: tc("password") }) : tp(`modal.errors.${problem}`, params);
    }
    const { problem, params } = issue;
    return isFieldRange(rangeLabels, problem)
      ? tc("rangeError", { field: rangeLabels[problem], ...params })
      : t(`problems.${problem}`, params);
  };

  /** Run a call with the buttons held; its error stays on screen. */
  const run = async (failed: string, call: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await call();
    } catch (err) {
      setError(answeredMessage(err, failed));
    } finally {
      setBusy(false);
    }
  };

  const failure = (answer: RouterSetupFailure) =>
    setupFailureText(answer, {
      own: (key) => t(`reasons.${key}`),
      shared: (key) => ts(`routerAccess.reasons.${key}`),
    });

  const goOn = async () => {
    const problem = stepProblem(step, offer, draft);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    if (step === "router") {
      const request = setupRequest(offer, draft, hardwareAvailable);
      await run(t("previewFailed"), async () => {
        const answer = await routerSetupService.preview(request);
        if (answer.reason !== null) {
          setError(failure(answer));
          return;
        }
        setReview({ request, sections: answer.sections });
        setIndex(index + 1);
      });
    } else if (step === "review") {
      if (!review) return;
      // A request with no answer may have been carried out all the same.
      await run(t("reasons.outcomeUnknown"), async () => {
        const answer = await routerSetupService.apply(review.request);
        if (answer.success) setResult(answer);
        else setError(failure(answer));
      });
    } else {
      setError(null);
      setIndex(index + 1);
    }
  };

  const keep = () =>
    run(ts("routerAccess.reasons.confirmFailed"), async () => {
      await configService.confirmCommit();
      setKept(true);
    });

  // A close while a call runs would drop its error.
  const handleOpenChange = (next: boolean) => {
    if (next || !busy) onOpenChange(next);
  };

  const pickWan = (name: string) => {
    const lanPort = lanPortFor(offer, name, draft.lanPort);
    // A typed LAN address was for the port it was typed on.
    update({ ...wanDefaults(offer, name), lanPort, lanAddress: lanPort === draft.lanPort ? draft.lanAddress : null });
  };

  const interfaces = offer.ports.map(({ name, description, addresses }) => ({
    name,
    type: "ethernet",
    description: [description, ...addresses].filter(Boolean).join(" · ") || null,
  }));
  const waits = result !== null && result.confirm_until !== null && !kept;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-primary" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{result ? t("steps.done") : t(`steps.${step}`)}</DialogDescription>
        </DialogHeader>

        <Progress value={result ? 100 : (index / SETUP_STEPS.length) * 100} className="h-1" />

        {/* The div scrolls: Chrome does not scroll a fieldset that gives way. Each step starts at its top. */}
        <div key={result ? "done" : step} className="flex-1 min-h-0 overflow-y-auto pr-4">
          {/* Nothing is edited while a call runs: what it answers is shown for what was sent. */}
          <fieldset disabled={busy} className="min-w-0 space-y-4 py-2">
            {!result && step === "wan" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="setup-wan-port">{t("wanPort")}</Label>
                  <InterfaceSelect
                    id="setup-wan-port"
                    className="w-full"
                    value={draft.wanPort}
                    onValueChange={pickWan}
                    interfaces={interfaces.filter((port) => port.name !== offer.published_on)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("wanMode")}</Label>
                  <RadioGroup
                    value={draft.mode}
                    onValueChange={(mode) => update({ mode: mode as WanMode })}
                    className="flex flex-wrap gap-6"
                  >
                    {WAN_MODES.map((mode) => (
                      <div key={mode} className="flex items-center gap-2">
                        <RadioGroupItem id={`setup-mode-${mode}`} value={mode} />
                        <Label htmlFor={`setup-mode-${mode}`} className="font-normal">
                          {t(`modes.${mode}`)}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>
                {draft.mode === "static" && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="setup-wan-address">{t("wanAddress")}</Label>
                        <Input
                          id="setup-wan-address"
                          className="font-mono"
                          value={draft.wanAddress}
                          placeholder="203.0.113.2/24"
                          onChange={(e) => update({ wanAddress: e.target.value })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="setup-gateway">{t("gateway")}</Label>
                        <Input
                          id="setup-gateway"
                          className="font-mono"
                          value={draft.gateway}
                          placeholder="203.0.113.1"
                          onChange={(e) => update({ gateway: e.target.value })}
                        />
                      </div>
                    </div>
                    <MultiValueInput
                      id="setup-name-servers"
                      label={t("nameServers")}
                      values={draft.nameServers}
                      onChange={(nameServers) => update({ nameServers })}
                      draft={draft.nameServerDraft}
                      onDraftChange={(nameServerDraft) => update({ nameServerDraft })}
                      compareKey={canonicalAddress}
                      placeholder="9.9.9.9"
                    />
                  </>
                )}
                {draft.mode === "pppoe" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="setup-username">{tc("username")}</Label>
                      <Input
                        id="setup-username"
                        autoComplete="off"
                        value={draft.username}
                        onChange={(e) => update({ username: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="setup-password">{tc("password")}</Label>
                      <SecretInput
                        id="setup-password"
                        value={draft.password}
                        onChange={(e) => update({ password: e.target.value })}
                      />
                    </div>
                  </div>
                )}
                <NumberField
                  id="setup-vlan"
                  label={t("vlan")}
                  optional
                  value={draft.vlan}
                  onChange={(vlan) => update({ vlan })}
                  range={offer.ranges.vlan}
                />
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="setup-ipv6"
                    checked={draft.ipv6}
                    onCheckedChange={(checked) => update({ ipv6: checked === true })}
                  />
                  <Label htmlFor="setup-ipv6">{t("ipv6")}</Label>
                </div>
                {draft.ipv6 && (
                  <NumberField
                    id="setup-prefix-length"
                    label={t("prefixLength")}
                    value={draft.prefixLength}
                    onChange={(prefixLength) => update({ prefixLength })}
                    range={offer.ranges.prefix_length}
                  />
                )}
              </>
            )}

            {!result && step === "lan" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="setup-lan-port">{t("lanPort")}</Label>
                  <InterfaceSelect
                    id="setup-lan-port"
                    className="w-full"
                    value={draft.lanPort}
                    onValueChange={(lanPort) => update({ lanPort, lanAddress: null })}
                    interfaces={interfaces.filter((port) => port.name !== draft.wanPort)}
                    disabled={offer.published_on !== null}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="setup-lan-address">{t("lanAddress")}</Label>
                  <Input
                    id="setup-lan-address"
                    className="font-mono"
                    value={draft.lanAddress ?? suggestion.address}
                    onChange={(e) => update({ lanAddress: e.target.value })}
                  />
                </div>
                {draft.lanAddress === null && suggestion.instead !== null && (
                  <p className="text-sm text-muted-foreground">{t("lanMoved", { address: suggestion.instead })}</p>
                )}
              </>
            )}

            {!result && step === "router" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="setup-host-name">{t("hostName")}</Label>
                    <Input
                      id="setup-host-name"
                      value={draft.hostName}
                      onChange={(e) => update({ hostName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="setup-time-zone">{tc("timezone")}</Label>
                    <NamedListSelect
                      id="setup-time-zone"
                      value={draft.timeZone}
                      names={offer.time_zones}
                      onValueChange={(timeZone) => update({ timeZone })}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>{t("firewall")}</Label>
                  <RadioGroup
                    value={draft.zones ? "zones" : "simple"}
                    onValueChange={(style) => update({ zones: style === "zones" })}
                  >
                    {(["simple", "zones"] as const).map((style) => (
                      <div key={style} className="flex items-start gap-3 rounded-lg border p-3">
                        <RadioGroupItem id={`setup-firewall-${style}`} value={style} className="mt-0.5" />
                        <Label htmlFor={`setup-firewall-${style}`} className="flex-col items-start gap-1">
                          <span>{t(`styles.${style}`)}</span>
                          <span className="text-xs font-normal text-muted-foreground">{t(`styles.${style}Text`)}</span>
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                  <p className="text-sm text-muted-foreground">{t("styleIsHardToChange")}</p>
                </div>
                {hardwareAvailable && (
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="setup-hardware"
                      checked={draft.hardwareOffload}
                      onCheckedChange={(checked) => update({ hardwareOffload: checked === true })}
                    />
                    <Label htmlFor="setup-hardware">{t("hardwareOffload")}</Label>
                  </div>
                )}
              </>
            )}

            {!result &&
              step === "review" &&
              review?.sections.map(({ id, commands }) => (
                <div key={id} className="space-y-1">
                  {isSectionId(id) && (
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-medium">{t(`sections.${id}`)}</h3>
                      <span className="text-xs text-muted-foreground">
                        {t("editOn", {
                          pages: sectionPages(id, commands)
                            .map((page) => page.map(navTitle).join(" › "))
                            .join(", "),
                        })}
                      </span>
                    </div>
                  )}
                  <pre className="rounded bg-muted p-2 text-xs font-mono whitespace-pre-wrap break-all">
                    {commands.join("\n")}
                  </pre>
                </div>
              ))}
            {!result && step === "review" && busy && <LineLoading message={t("applying")} />}

            {result && (
              <div className="space-y-3">
                <p className="flex items-center gap-2 font-medium">
                  <Check className="h-5 w-5 text-green-600" />
                  {t("doneTitle", { address: lanAddressOf(offer, draft) })}
                </p>
                {waits && result.confirm_until && (
                  <p className="text-sm">
                    {t("keepBefore", { time: new Date(result.confirm_until).toLocaleTimeString(locale) })}
                  </p>
                )}
                {!waits && <p className="text-sm text-muted-foreground">{t("saveNotice")}</p>}
                {/* Its route is a System Administrator's, and refuses while the rollback timer runs. */}
                {!waits && isSystemAdministrator(session?.user) && (
                  <OwnCertificateOffer instanceId={instanceId} instanceName={instanceName} readAtOnce />
                )}
              </div>
            )}
          </fieldset>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          {result ? (
            <>
              {waits && (
                <Button onClick={keep} disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("keep")}
                </Button>
              )}
              <Button variant={waits ? "outline" : "default"} onClick={() => handleOpenChange(false)} disabled={busy}>
                {tc("close")}
              </Button>
            </>
          ) : (
            <>
              {index === 0 ? (
                <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={busy}>
                  {t("skip")}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => {
                    setError(null);
                    setIndex(index - 1);
                  }}
                  disabled={busy}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  {t("back")}
                </Button>
              )}
              <Button onClick={goOn} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {step === "review" ? tc("apply") : t("next")}
                {!busy && step !== "review" && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
