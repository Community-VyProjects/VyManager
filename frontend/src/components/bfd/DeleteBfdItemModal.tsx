"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { thrownMessage } from "@/lib/api-error";

/** A `protocols bfd peer` or `protocols bfd profile` node. */
export type BfdDeleteKind = "peer" | "profile";

interface DeleteBfdItemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: BfdDeleteKind;
  /** Peer address or profile name. */
  name: string;
  /** Peers that still name the profile; the delete is refused while any do. */
  users: string[];
  /** Commits the delete and closes the dialog; a rejection keeps it open with the device error. */
  onConfirm: () => Promise<void>;
}

export function DeleteBfdItemModal({ open, onOpenChange, kind, name, users, onConfirm }: DeleteBfdItemModalProps) {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const section = kind === "peer" ? "deletePeer" : "deleteProfile";
  const blocked = users.length > 0;

  const handleConfirm = async (event: React.MouseEvent) => {
    // AlertDialogAction closes on click; close only after the commit succeeds.
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(thrownMessage(err, tc("deleteFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${section}.title`)}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich(`${section}.description`, {
              name,
              mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine
          message={blocked ? t("deleteProfile.inUse", { name, peers: users.join(", ") }) : error}
        />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={loading || blocked}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("deleting")}
              </>
            ) : (
              t(`${section}.confirm`)
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
