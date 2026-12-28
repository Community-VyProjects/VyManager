"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { LanguageSelector } from "@/components/ui/language-selector";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, CheckCircle2, Building2, Server, User } from "lucide-react";
import { signUp, signIn } from "@/lib/auth-client";
import { sessionService } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { postLoginPath } from "@/lib/appliance";
import { BackupRestoreModal } from "@/components/session/BackupRestoreModal";
import { HttpWarning } from "@/components/sites/HttpWarning";
import { PrepareRouterBlock } from "@/components/sites/PrepareRouterBlock";
import { RouterAccessPanel } from "@/components/sites/RouterAccessPanel";
import { accountEmailValid, PASSWORD_BOUNDS } from "@/lib/account-rules";
import {
  NOTHING_CREATED,
  runSetup,
  signUpRefusalKey,
  type SetupProgress,
} from "@/lib/onboarding-setup";
import {
  buildInstanceCreate,
  buildSiteCreate,
  emptyInstanceDraft,
  emptySiteDraft,
  generateApiKey,
  httpConfirmProblem,
  httpConfirmedFor,
  httpConfirmedHostAfter,
  httpConfirmRequired,
  httpWarningShown,
  INSTANCE_RANGES,
  validateNewInstance,
  validateSiteDraft,
  type GeneratedApiKey,
  type InstanceDraft,
  type SiteDraft,
} from "@/components/sites/sites-form";

export default function OnboardingPage() {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const ts = useTranslations("sites");
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingAccess, setIsCheckingAccess] = useState(true);
  const [appliance, setAppliance] = useState(false);
  // What an earlier attempt already created: a retry continues from there, and those steps are closed.
  const [created, setCreated] = useState<SetupProgress>(NOTHING_CREATED);
  // The instance the setup created: its router's setup is the last step, before the dashboard.
  const [addedInstanceId, setAddedInstanceId] = useState<string | null>(null);

  // SECURITY: Check if onboarding is actually needed
  // Prevent access to onboarding page if users already exist
  useEffect(() => {
    const checkOnboardingAccess = async () => {
      try {
        const data = await sessionService.getOnboardingStatus();

        if (!data.needs_onboarding) {
          router.push("/login");
          return;
        }
        setAppliance(data.appliance === true);

        // Onboarding is allowed - show the form
        setIsCheckingAccess(false);
      } catch {
        router.push("/login");
      }
    };

    checkOnboardingAccess();
  }, [router]);

  // Step 1: Admin Account
  const [adminData, setAdminData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  // Step 2: Site
  const [siteData, setSiteData] = useState<SiteDraft>(emptySiteDraft);

  // Step 3: Instance, the draft the instance dialog edits
  const [instanceData, setInstanceData] = useState<InstanceDraft>(emptyInstanceDraft);
  // The key "Prepare the router" generated last, and the host the plain-HTTP warning was confirmed for.
  const [generated, setGenerated] = useState<GeneratedApiKey | null>(null);
  const [httpConfirmedHost, setHttpConfirmedHost] = useState<string | null>(null);
  const httpConfirmed = httpConfirmedFor(httpConfirmedHost, instanceData);

  const fillGeneratedKey = (next: GeneratedApiKey) => {
    setGenerated(next);
    setInstanceData((data) => ({ ...data, apiKey: next.key }));
  };

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Validation only - don't create anything yet
    if (adminData.password !== adminData.confirmPassword) {
      setError(t("errors.passwordMismatch"));
      return;
    }

    if (adminData.password.length < PASSWORD_BOUNDS.min) {
      setError(t("errors.passwordTooShort", PASSWORD_BOUNDS));
      return;
    }

    if (adminData.password.length > PASSWORD_BOUNDS.max) {
      setError(t("errors.passwordTooLong", PASSWORD_BOUNDS));
      return;
    }

    if (!adminData.name.trim() || !adminData.email.trim()) {
      setError(t("errors.nameEmailRequired"));
      return;
    }

    if (!accountEmailValid(adminData.email)) {
      setError(t("errors.invalidEmail"));
      return;
    }

    // An appliance has no site or instance step: the account is all there is to create.
    if (appliance) {
      await completeOnboarding(false);
      return;
    }
    // Just move to next step - don't create user yet
    setStep(2);
  };

  const handleStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Validation only - don't create anything yet
    const siteIssue = validateSiteDraft(siteData);
    if (siteIssue) {
      setError(ts(`validation.${siteIssue.problem}`, siteIssue.params));
      return;
    }

    // Just move to next step - don't create site yet. The instance step starts with a generated API key.
    if (!instanceData.apiKey) fillGeneratedKey(generateApiKey());
    setStep(3);
  };

  const handleStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // The site does not exist yet, so the checks are the ones that do not read it.
    const issue = validateNewInstance(instanceData) ?? httpConfirmProblem(instanceData, httpConfirmed);
    if (issue) {
      setError(ts(`validation.${issue.problem}`, issue.params));
      return;
    }

    await completeOnboarding(true);
  };

  const handleSkipInstance = async () => {
    setError("");
    await completeOnboarding(false);
  };

  const openApp = () => {
    router.push(postLoginPath(appliance));
    router.refresh();
  };

  const completeOnboarding = async (withInstance: boolean) => {
    setLoading(true);
    setIsSubmitting(true); // Prevent going back once submission starts
    const added: { instanceId: string | null } = { instanceId: null };

    try {
      const refusal = await runSetup(
        created,
        { site: !appliance, instance: withInstance },
        {
          // SECURITY: Re-check onboarding status before creating the account.
          needsOnboarding: async () => (await sessionService.getOnboardingStatus()).needs_onboarding,
          // The first user is created as ADMIN atomically (Better Auth user.create.before hook).
          signUp: async () => {
            const result = await signUp.email({
              email: adminData.email,
              password: adminData.password,
              name: adminData.name.trim(),
            });
            return result.error ? signUpRefusalKey(result.error) : null;
          },
          signIn: async () => {
            const result = await signIn.email({ email: adminData.email, password: adminData.password });
            if (result.error) return false;
            // Wait a moment for session cookie to be fully set
            await new Promise((resolve) => setTimeout(resolve, 500));
            return true;
          },
          createSite: async () => (await sessionService.createSite(buildSiteCreate(siteData))).id,
          createInstance: async (siteId) => {
            added.instanceId = (await sessionService.createInstance(buildInstanceCreate(instanceData, siteId))).id;
          },
        },
        setCreated,
      );

      if (refusal) {
        setError(t(`errors.${refusal.key}`, PASSWORD_BOUNDS));
        setIsSubmitting(false);
        if (refusal.key === "alreadyCompleted") setTimeout(() => router.push("/login"), 2000);
        return;
      }

      if (appliance) {
        try {
          await sessionService.connectLocal();
        } catch {
          // Connect 503 still lands on the dashboard.
        }
      }

      if (added.instanceId !== null) {
        setAddedInstanceId(added.instanceId);
        setStep(4);
        return;
      }
      openApp();
    } catch (err) {
      setError(answeredMessage(err, t("errors.setupFailed")));
      setIsSubmitting(false); // Allow user to go back and fix issues
    } finally {
      setLoading(false);
    }
  };

  // Show loading state while checking if onboarding is allowed
  if (isCheckingAccess) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">{t("verifyingAccess")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-gradient-to-br from-background via-background to-muted/20 flex items-center justify-center p-4">
      <div className="absolute top-4 right-4">
        <LanguageSelector compact />
      </div>
      <Card className="w-full max-w-2xl">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="flex h-16 w-16 items-center justify-center">
              <Image
                src="/vy-icon.png"
                alt={tc("logoAlt")}
                width={64}
                height={64}
                className="object-contain"
                loader={({ src }) => src}
              />
            </div>
          </div>
          <CardTitle className="text-3xl">{t("welcome")}</CardTitle>
          <CardDescription>
            {t("intro")}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {!appliance && (
          <div className="flex items-center justify-center mb-8">
            <div className="flex items-center gap-2">
              <div className={`flex items-center justify-center h-10 w-10 rounded-full ${step >= 1 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                {step > 1 ? <CheckCircle2 className="h-5 w-5" /> : <User className="h-5 w-5" />}
              </div>
              <div className={`h-1 w-16 ${step >= 2 ? "bg-primary" : "bg-muted"}`} />
              <div className={`flex items-center justify-center h-10 w-10 rounded-full ${step >= 2 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                {step > 2 ? <CheckCircle2 className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
              </div>
              <div className={`h-1 w-16 ${step >= 3 ? "bg-primary" : "bg-muted"}`} />
              <div className={`flex items-center justify-center h-10 w-10 rounded-full ${step >= 3 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                {/* The router's setup that follows belongs to the instance step: it shows as done meanwhile. */}
                {step > 3 ? <CheckCircle2 className="h-5 w-5" /> : <Server className="h-5 w-5" />}
              </div>
            </div>
          </div>
          )}

          {error && (
            <div className="mb-6">
              <FormErrorLine message={error} />
            </div>
          )}

          {/* Step 1: Create Admin Account */}
          {step === 1 && (
            <form onSubmit={handleStep1} className="space-y-4">
              <div className="text-center mb-6">
                <h3 className="text-xl font-semibold mb-2">{t("admin.title")}</h3>
                <p className="text-sm text-muted-foreground">
                  {t("admin.subtitle")}
                </p>
              </div>

              <fieldset disabled={loading || created.account} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">{t("admin.fullName")}</Label>
                <Input
                  id="name"
                  value={adminData.name}
                  onChange={(e) => setAdminData({ ...adminData, name: e.target.value })}
                  placeholder={t("admin.fullNamePlaceholder")}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">{t("admin.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={adminData.email}
                  onChange={(e) => setAdminData({ ...adminData, email: e.target.value })}
                  placeholder="admin@example.com"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">{tc("password")}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  value={adminData.password}
                  onChange={(e) => setAdminData({ ...adminData, password: e.target.value })}
                  placeholder="••••••••"
                  required
                />
                <p className="text-xs text-muted-foreground">
                  {t("admin.passwordHint", PASSWORD_BOUNDS)}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">{t("admin.confirmPassword")}</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  value={adminData.confirmPassword}
                  onChange={(e) => setAdminData({ ...adminData, confirmPassword: e.target.value })}
                  placeholder="••••••••"
                  required
                />
              </div>
              </fieldset>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {t("admin.creating")}
                  </>
                ) : appliance ? (
                  t("finish")
                ) : (
                  t("continue")
                )}
              </Button>

              <div className="pt-2 text-center">
                <p className="text-xs text-muted-foreground">
                  {t("admin.haveBackup")}{" "}
                  <button
                    type="button"
                    onClick={() => setRestoreOpen(true)}
                    className="font-medium text-primary hover:underline"
                  >
                    {t("admin.restoreBackup")}
                  </button>
                </p>
              </div>
            </form>
          )}

          {/* Step 2: Create Site */}
          {step === 2 && (
            <form onSubmit={handleStep2} className="space-y-4">
              <div className="text-center mb-6">
                <h3 className="text-xl font-semibold mb-2">{t("site.title")}</h3>
                <p className="text-sm text-muted-foreground">
                  {t("site.subtitle")}
                </p>
              </div>

              <fieldset disabled={loading || created.siteId !== null} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="siteName">{t("site.name")}</Label>
                <Input
                  id="siteName"
                  value={siteData.name}
                  onChange={(e) => setSiteData({ ...siteData, name: e.target.value })}
                  placeholder={t("site.namePlaceholder")}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="siteDescription">{t("descriptionOptional")}</Label>
                <Textarea
                  id="siteDescription"
                  value={siteData.description}
                  onChange={(e) => setSiteData({ ...siteData, description: e.target.value })}
                  placeholder={t("site.descriptionPlaceholder")}
                  rows={3}
                />
              </div>
              </fieldset>

              <div className="flex gap-3 mt-6">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(1)}
                  className="flex-1"
                  disabled={isSubmitting || created.account}
                >
                  {t("back")}
                </Button>
                <Button type="submit" className="flex-1" disabled={loading || isSubmitting}>
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      {t("site.creating")}
                    </>
                  ) : (
                    t("continue")
                  )}
                </Button>
              </div>
            </form>
          )}

          {/* Step 3: Add Instance */}
          {step === 3 && (
            <form onSubmit={handleStep3} className="space-y-4">
              <div className="text-center mb-6">
                <h3 className="text-xl font-semibold mb-2">{t("instance.title")}</h3>
                <p className="text-sm text-muted-foreground">
                  {t("instance.subtitle")}
                </p>
              </div>

              <fieldset disabled={loading || isSubmitting} className="min-w-0">
              <Tabs defaultValue="basic">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="basic">{t("instance.basicTab")}</TabsTrigger>
                  <TabsTrigger value="connection">{t("instance.connectionTab")}</TabsTrigger>
                </TabsList>

                <TabsContent value="basic" className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="instanceName">{t("instance.name")}</Label>
                    <Input
                      id="instanceName"
                      value={instanceData.name}
                      onChange={(e) => setInstanceData({ ...instanceData, name: e.target.value })}
                      placeholder="vyos-router-01"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="instanceDescription">{t("descriptionOptional")}</Label>
                    <Textarea
                      id="instanceDescription"
                      value={instanceData.description}
                      onChange={(e) => setInstanceData({ ...instanceData, description: e.target.value })}
                      placeholder={t("instance.descriptionPlaceholder")}
                      rows={2}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="vyosVersion">{t("instance.version")}</Label>
                    <Select
                      value={instanceData.vyosVersion}
                      onValueChange={(value) => setInstanceData({ ...instanceData, vyosVersion: value })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1.4">VyOS 1.4</SelectItem>
                        <SelectItem value="1.5">VyOS 1.5</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </TabsContent>

                <TabsContent value="connection" className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="host">{t("instance.host")}</Label>
                    <Input
                      id="host"
                      value={instanceData.host}
                      onChange={(e) => setInstanceData({ ...instanceData, host: e.target.value })}
                      placeholder={t("instance.hostPlaceholder")}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="protocol">{t("instance.protocol")}</Label>
                      <Select
                        value={instanceData.protocol}
                        onValueChange={(value) => setInstanceData({ ...instanceData, protocol: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="https">HTTPS</SelectItem>
                          <SelectItem value="http">HTTP</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <NumberField
                      id="port"
                      label={tc("port")}
                      value={instanceData.port}
                      onChange={(port) => setInstanceData({ ...instanceData, port })}
                      range={INSTANCE_RANGES.port}
                    />
                  </div>

                  {httpWarningShown(instanceData) && (
                    <HttpWarning
                      confirmRequired={httpConfirmRequired(instanceData)}
                      confirmed={httpConfirmed}
                      onConfirmedChange={(ticked) => setHttpConfirmedHost(httpConfirmedHostAfter(ticked, instanceData))}
                      disabled={loading || isSubmitting}
                    />
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="apiKey">{t("instance.apiKey")}</Label>
                    <Input
                      id="apiKey"
                      type="password"
                      autoComplete="new-password"
                      value={instanceData.apiKey}
                      onChange={(e) => setInstanceData({ ...instanceData, apiKey: e.target.value })}
                      placeholder={t("instance.apiKeyPlaceholder")}
                      required
                    />
                  </div>

                  <PrepareRouterBlock
                    vyosVersion={instanceData.vyosVersion}
                    apiKey={instanceData.apiKey}
                    generated={generated}
                    onGenerate={fillGeneratedKey}
                  />
                </TabsContent>
              </Tabs>
              </fieldset>

              <div className="flex gap-3 mt-6">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(2)}
                  className="flex-1"
                  disabled={isSubmitting || created.siteId !== null}
                >
                  {t("back")}
                </Button>
                <Button type="submit" className="flex-1" disabled={loading || isSubmitting}>
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      {t("instance.completing")}
                    </>
                  ) : (
                    t("instance.complete")
                  )}
                </Button>
              </div>

              <div className="text-center mt-4">
                <Button
                  type="button"
                  variant="ghost"
                  className="text-sm text-muted-foreground"
                  onClick={handleSkipInstance}
                  disabled={loading || isSubmitting}
                >
                  {t("instance.skip")}
                </Button>
                <p className="text-xs text-muted-foreground mt-1">
                  {t("instance.skipHint")}
                </p>
              </div>
            </form>
          )}

          {/* Step 4: Set up the added instance's router */}
          {step === 4 && addedInstanceId !== null && (
            <div className="space-y-4">
              <div className="text-center mb-6">
                <h3 className="text-xl font-semibold mb-2">{ts("routerAccess.title")}</h3>
                <p className="text-sm text-muted-foreground">
                  {ts("routerAccess.addedDescription", { name: instanceData.name.trim() })}
                </p>
              </div>
              <RouterAccessPanel
                instanceId={addedInstanceId}
                instanceName={instanceData.name.trim()}
                onClose={openApp}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Disaster recovery: restore a full backup onto this fresh install */}
      <BackupRestoreModal
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        defaultTab="restore"
        onRestored={() => router.push("/login")}
      />
    </div>
  );
}
