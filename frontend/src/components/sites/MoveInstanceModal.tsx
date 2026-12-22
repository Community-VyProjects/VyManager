"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MoveRight, Loader2 } from "lucide-react";
import { sessionService, Site, Instance } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";

interface MoveInstanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  instance: Instance | null;
  currentSite: Site | null;
  allSites: Site[];
}

/** Move an instance to another site. It starts with no destination: the page mounts a new one per open. */
export function MoveInstanceModal({
  open,
  onOpenChange,
  onSuccess,
  instance,
  currentSite,
  allSites,
}: MoveInstanceModalProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  const [destinationSiteId, setDestinationSiteId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A move in flight keeps the dialog open, so a failed move still shows its error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !instance || !destinationSiteId) return;

    setLoading(true);
    setError(null);

    try {
      await sessionService.updateInstance(instance.id, {
        site_id: destinationSiteId,
      });
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(answeredMessage(err, t("moveInstanceModal.failed")));
    } finally {
      setLoading(false);
    }
  };

  if (!instance || !currentSite) return null;

  // Only sites where the user is ADMIN, without the one the instance is in.
  const availableSites = allSites.filter(
    (site) =>
      site.id !== currentSite.id &&
      site.role === "ADMIN"
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{t("moveInstanceModal.title")}</DialogTitle>
          <DialogDescription>
            {t("moveInstanceModal.description", { name: instance.name })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleMove} className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("moveInstanceModal.currentSite")}</p>
            <div className="rounded-lg border border-border bg-muted/50 p-3">
              <p className="font-medium text-sm">{currentSite.name}</p>
              {currentSite.description && (
                <p className="text-xs text-muted-foreground mt-1">
                  {currentSite.description}
                </p>
              )}
            </div>
          </div>

          {availableSites.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("moveInstanceModal.noOtherSites")}
            </p>
          ) : (
            <fieldset disabled={loading} className="space-y-2">
              <Label htmlFor="move-instance-destination" className="required">
                {t("moveInstanceModal.destinationSite")}
              </Label>
              <Select
                value={destinationSiteId}
                onValueChange={setDestinationSiteId}
                disabled={loading}
              >
                <SelectTrigger id="move-instance-destination">
                  <SelectValue placeholder={t("moveInstanceModal.selectPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {availableSites.map((site) => (
                    <SelectItem key={site.id} value={site.id}>
                      <div>
                        <p className="font-medium">{site.name}</p>
                        {site.description && (
                          <p className="text-xs text-muted-foreground">
                            {site.description}
                          </p>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </fieldset>
          )}

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={loading}
            >
              {tc("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={loading || !destinationSiteId || availableSites.length === 0}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("moveInstanceModal.moving")}
                </>
              ) : (
                <>
                  <MoveRight className="mr-2 h-4 w-4" />
                  {t("moveInstanceModal.moveButton")}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
