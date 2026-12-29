"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Trash2 } from "lucide-react";
import type { RipInterface, RipRanges } from "@/lib/api/rip";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NONE_SENTINEL } from "@/lib/named-list-select-options";
import {
  PASSWORD_MAX_LENGTH,
  ripInterfaceProblem,
  ripNextKeyId,
  type RipAuthMode,
  type RipInterfaceDraft,
  type RipMd5Row,
} from "@/lib/api/rip-save-ops";
import { isSecretMaskProblem } from "@/lib/save-ops";

const VERSIONS = ["1", "2"];

/** A key row in the editor; ``uid`` is the React key and never changes while the row lives. */
interface KeyRow extends RipMd5Row {
  uid: number;
}

interface RipInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (config: RipInterface) => Promise<void>;
  existingInterface?: RipInterface | null;
  /** Numeric bounds, from capabilities. */
  ranges: RipRanges;
  /** Interfaces RIP already configures; the Add picker leaves them out. */
  configuredInterfaces: string[];
}

/** Seeded from props on mount; the page remounts it with a new key on every open. */
export function RipInterfaceModal({
  open,
  onOpenChange,
  onSubmit,
  existingInterface,
  ranges,
  configuredInterfaces,
}: RipInterfaceModalProps) {
  const t = useTranslations("rip");
  const tc = useTranslations("common");
  const isEditMode = !!existingInterface;

  const [name, setName] = useState(existingInterface?.name ?? "");
  const [authType, setAuthType] = useState<RipAuthMode>(
    (existingInterface?.authentication_type as RipAuthMode | null | undefined) || "",
  );
  const [md5Keys, setMd5Keys] = useState<KeyRow[]>(
    (existingInterface?.md5_keys ?? []).map((key, uid) => ({ ...key, uid, loadedId: key.password === "" ? null : key.key_id })),
  );
  const [nextUid, setNextUid] = useState(md5Keys.length);
  const [plaintextPassword, setPlaintextPassword] = useState(existingInterface?.plaintext_password ?? "");
  const [sendVersion, setSendVersion] = useState(existingInterface?.send_version ?? "");
  const [receiveVersion, setReceiveVersion] = useState(existingInterface?.receive_version ?? "");
  const [splitHorizon, setSplitHorizon] = useState(existingInterface?.split_horizon ?? "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const addMd5Key = () => {
    const keyId = ripNextKeyId(md5Keys, existingInterface?.md5_keys, ranges.md5_key_id);
    setMd5Keys([...md5Keys, { uid: nextUid, key_id: keyId, password: "", loadedId: null }]);
    setNextUid(nextUid + 1);
  };

  const removeMd5Key = (uid: number) => {
    setMd5Keys(md5Keys.filter((key) => key.uid !== uid));
  };

  const updateMd5Key = (uid: number, field: "key_id" | "password", value: string) => {
    setMd5Keys(md5Keys.map((key) => (key.uid === uid ? { ...key, [field]: value } : key)));
  };

  const handleSubmit = async () => {
    const config: RipInterfaceDraft = {
      name,
      authentication_type: authType || null,
      md5_keys: authType === "md5" ? md5Keys.map(({ key_id, password, loadedId }) => ({ key_id, password, loadedId })) : [],
      plaintext_password: authType === "plaintext" ? plaintextPassword : null,
      send_version: sendVersion || null,
      receive_version: receiveVersion || null,
      split_horizon: splitHorizon || null,
    };

    const issue = ripInterfaceProblem(existingInterface ?? null, config, ranges);
    if (issue) {
      const { problem, params } = issue;
      if (isSecretMaskProblem(problem)) {
        const text = tc(problem, { field: tc("password") });
        const name = params.id === undefined ? null : `${t("interfaceModal.keyId")} ${params.id}`;
        setError(name ? tc("rowError", { name, error: text }) : text);
        return;
      }
      if (problem === "md5KeyIdRange") {
        const keyId = t("interfaceModal.keyId");
        const text = tc("rangeError", { field: keyId, min: params.min, max: params.max });
        setError(tc("rowError", { name: `${keyId} ${params.id}`, error: text }));
        return;
      }
      setError(t(`validation.${problem}`, { max: PASSWORD_MAX_LENGTH }));
      return;
    }

    try {
      setLoading(true);
      setError(null);
      await onSubmit(config);
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? t("interfaceModal.editDescription", { name: existingInterface?.name ?? "" })
              : t("interfaceModal.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Interface */}
          <div className="space-y-2">
            <Label htmlFor="rip-iface-name">{t("interfaces.interface")}</Label>
            <InterfaceSelect
              value={name}
              onValueChange={setName}
              disabled={isEditMode || loading}
              id="rip-iface-name"
              className={isEditMode ? "bg-muted" : ""}
              placeholder={tc("selectInterface")}
              filter={(item) => isEditMode || !configuredInterfaces.includes(item.name)}
            />
          </div>

          {/* Authentication */}
          <div className="space-y-3">
            <Label htmlFor="rip-iface-auth">{t("interfaceModal.authentication")}</Label>
            <Select
              value={authType || NONE_SENTINEL}
              onValueChange={(v) => setAuthType(v === NONE_SENTINEL ? "" : (v as RipAuthMode))}
              disabled={loading}
            >
              <SelectTrigger id="rip-iface-auth">
                <SelectValue placeholder={tc("none")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_SENTINEL}>{tc("none")}</SelectItem>
                <SelectItem value="md5">{t("interfaceModal.md5")}</SelectItem>
                <SelectItem value="plaintext">{t("interfaceModal.plaintext")}</SelectItem>
              </SelectContent>
            </Select>

            {authType === "md5" && (
              <div className="space-y-2 pl-2 border-l-2 border-border">
                {md5Keys.map((key) => (
                  <div key={key.uid} className="flex items-center gap-2">
                    <Input
                      inputMode="numeric"
                      aria-label={t("interfaceModal.keyId")}
                      placeholder={t("interfaceModal.keyId")}
                      value={key.key_id}
                      onChange={(e) => updateMd5Key(key.uid, "key_id", e.target.value)}
                      disabled={loading}
                      className="w-24"
                    />
                    <SecretInput
                      aria-label={tc("password")}
                      placeholder={tc("password")}
                      value={key.password}
                      onChange={(e) => updateMd5Key(key.uid, "password", e.target.value)}
                      disabled={loading}
                      className="flex-1"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      aria-label={tc("delete")}
                      onClick={() => removeMd5Key(key.uid)}
                      disabled={loading}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={addMd5Key} disabled={loading}>
                  <Plus className="h-4 w-4 mr-1" />
                  {t("interfaceModal.addKey")}
                </Button>
              </div>
            )}

            {authType === "plaintext" && (
              <div className="pl-2 border-l-2 border-border">
                <SecretInput
                  aria-label={tc("password")}
                  placeholder={t("interfaceModal.plaintextPlaceholder", { max: PASSWORD_MAX_LENGTH })}
                  value={plaintextPassword}
                  onChange={(e) => setPlaintextPassword(e.target.value)}
                  disabled={loading}
                />
              </div>
            )}
          </div>

          {/* Send / Receive Version */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="rip-iface-send">{t("interfaceModal.sendVersion")}</Label>
              <Select
                value={sendVersion || NONE_SENTINEL}
                onValueChange={(v) => setSendVersion(v === NONE_SENTINEL ? "" : v)}
                disabled={loading}
              >
                <SelectTrigger id="rip-iface-send">
                  <SelectValue placeholder={tc("default")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                  {VERSIONS.map((v) => (
                    <SelectItem key={v} value={v}>{t("versionOption", { value: v })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rip-iface-receive">{t("interfaceModal.receiveVersion")}</Label>
              <Select
                value={receiveVersion || NONE_SENTINEL}
                onValueChange={(v) => setReceiveVersion(v === NONE_SENTINEL ? "" : v)}
                disabled={loading}
              >
                <SelectTrigger id="rip-iface-receive">
                  <SelectValue placeholder={tc("default")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                  {VERSIONS.map((v) => (
                    <SelectItem key={v} value={v}>{t("versionOption", { value: v })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Split Horizon */}
          <div className="space-y-2">
            <Label htmlFor="rip-iface-split-horizon">{t("interfaces.splitHorizon")}</Label>
            <Select
              value={splitHorizon || NONE_SENTINEL}
              onValueChange={(v) => setSplitHorizon(v === NONE_SENTINEL ? "" : v)}
              disabled={loading}
            >
              <SelectTrigger id="rip-iface-split-horizon">
                <SelectValue placeholder={tc("default")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                <SelectItem value="disable">{t("interfaceModal.disable")}</SelectItem>
                <SelectItem value="poison-reverse">{t("interfaceModal.poisonReverse")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditMode ? tc("saving") : t("modal.adding")}
              </>
            ) : isEditMode ? (
              tc("saveChanges")
            ) : (
              tc("addInterface")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
