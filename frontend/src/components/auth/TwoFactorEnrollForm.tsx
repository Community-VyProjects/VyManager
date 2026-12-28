"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { QRCodeSVG } from "qrcode.react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { totpSecretFromUri } from "@/lib/two-factor";
import { answeredMessage } from "@/lib/api-error";

export function TwoFactorEnrollForm({
  password: initialPassword,
  onDone,
}: {
  password?: string;
  onDone: () => void | Promise<void>;
}) {
  const t = useTranslations("twoFactor");
  const tc = useTranslations("common");
  const [password, setPassword] = useState(initialPassword ?? "");
  const [code, setCode] = useState("");
  const [totpURI, setTotpURI] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const secret = totpURI ? totpSecretFromUri(totpURI) : null;

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await authClient.twoFactor.enable({
        password,
        method: "totp",
      });
      if (result.error || result.data?.method !== "totp") {
        setError(result.error?.message || t("enroll.startFailed"));
        return;
      }
      setTotpURI(result.data.totpURI);
      setBackupCodes(result.data.backupCodes);
      setCode("");
    } catch (err) {
      setError(answeredMessage(err, t("enroll.startFailed")));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: code.trim() });
      if (result.error) {
        setError(result.error.message || t("enroll.invalidCode"));
        return;
      }
      await onDone();
    } catch (err) {
      setError(answeredMessage(err, t("challenge.verificationFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <FormErrorLine message={error} />
      {!totpURI ? (
        <form onSubmit={start} className="space-y-2">
          {!initialPassword && (
            <>
              <Label htmlFor="enroll-password">{tc("password")}</Label>
              <Input
                id="enroll-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={busy}
              />
            </>
          )}
          <Button type="submit" className="w-full" disabled={busy || !password}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("enroll.setUp")}
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{t("enroll.scanWithBackup")}</p>
          <div className="bg-white p-3 w-fit rounded-md mx-auto">
            <QRCodeSVG value={totpURI} size={192} level="M" />
          </div>
          {secret && (
            <p className="text-xs font-mono break-all text-muted-foreground">{t("enroll.secret", { secret })}</p>
          )}
          {backupCodes.length > 0 && (
            <ul className="grid grid-cols-2 gap-1 font-mono text-xs">
              {backupCodes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <form onSubmit={confirm} className="space-y-2">
            <Label htmlFor="forced-enroll-code">{t("enroll.authenticatorCode")}</Label>
            <Input
              id="forced-enroll-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              disabled={busy}
            />
            <Button type="submit" className="w-full" disabled={busy || !code.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("enroll.confirmContinue")}
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
