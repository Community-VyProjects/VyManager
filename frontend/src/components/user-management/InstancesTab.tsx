"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Search,
  Loader2,
  RefreshCw,
  Server,
  Building2,
  Eye,
} from "lucide-react";
import { sessionService, type Instance, type Site } from "@/lib/api/session";
import { answeredMessage } from "@/lib/api-error";
import { hostPortText } from "@/components/sites/sites-form";
import { cn } from "@/lib/utils";
import { ViewInstanceAccessModal } from "./ViewInstanceAccessModal";

/** The instances of one site. */
interface SiteInstances {
  site: Site;
  instances: Instance[];
}

/** The answer of one read of every site's instances, with the request it answers. */
interface InstancesLoad {
  reload: number;
  sites: SiteInstances[];
  error: string | null;
}

/** The instance the access sheet was opened for. */
interface ViewedInstance {
  id: string;
  name: string;
  siteName: string;
}

const NO_SITES: SiteInstances[] = [];

/** Every site with its instances. One unreadable site fails the read: a part list would hide instances. */
async function readSiteInstances(): Promise<SiteInstances[]> {
  const sites = await sessionService.listSites();
  const lists = await Promise.all(sites.map((site) => sessionService.listInstances(site.id)));
  return sites.map((site, index) => ({ site, instances: lists[index] }));
}

export function InstancesTab() {
  const t = useTranslations("userManagement");
  const tc = useTranslations("common");

  // The sites and instances are read once, and again whenever `reload` is bumped.
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<InstancesLoad | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let stale = false;
    readSiteInstances()
      .then((sites) => {
        if (!stale) setLoad({ reload, sites, error: null });
      })
      .catch((err: unknown) => {
        if (!stale) setLoad({ reload, sites: NO_SITES, error: answeredMessage(err, t("instances.loadFailed")) });
      });
    return () => {
      stale = true;
    };
  }, [reload, t]);

  const sites = load?.sites ?? NO_SITES;
  const error = load?.error ?? null;
  const refreshing = load?.reload !== reload;
  const reloadInstances = () => setReload((count) => count + 1);

  // The access sheet is mounted anew per open (`key`) for the instance it opened for.
  const [viewer, setViewer] = useState<{ key: number; instance: ViewedInstance | null }>({ key: 0, instance: null });
  const [viewerOpen, setViewerOpen] = useState(false);

  const openViewer = (instance: ViewedInstance) => {
    setViewer((previous) => ({ key: previous.key + 1, instance }));
    setViewerOpen(true);
  };

  const query = searchQuery.trim().toLowerCase();
  const instanceCount = sites.reduce((count, group) => count + group.instances.length, 0);
  // Instances grouped by site, each group reduced to the rows the search matches.
  const shown = sites
    .map(({ site, instances }) => ({
      site,
      instances: query
        ? instances.filter(
            (instance) =>
              instance.name.toLowerCase().includes(query) ||
              site.name.toLowerCase().includes(query) ||
              instance.description?.toLowerCase().includes(query) ||
              instance.host.toLowerCase().includes(query),
          )
        : instances,
    }))
    .filter((group) => group.instances.length > 0);

  return (
    <>
      <div className="space-y-4">
        {/* Header with actions */}
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-foreground">{t("instances.overviewTitle")}</h3>
            {load !== null && !error && (
              <p className="text-sm text-muted-foreground">
                {t("instances.summary", { instances: instanceCount, sites: sites.length })}
              </p>
            )}
          </div>
          <Button onClick={reloadInstances} variant="outline" size="sm" disabled={refreshing}>
            <RefreshCw className={cn("h-4 w-4 mr-2", refreshing && "animate-spin")} />
            {tc("refresh")}
          </Button>
        </div>

        {error ? (
          // Kept while the retry runs, so the tab does not flash back to the spinner.
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <FormErrorLine message={error} />
            </div>
            <Button variant="ghost" size="sm" onClick={reloadInstances} disabled={refreshing}>
              <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              {tc("retry")}
            </Button>
          </div>
        ) : load === null ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label={t("instances.searchPlaceholder")}
                placeholder={t("instances.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            {/* Instances grouped by site */}
            {shown.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-border rounded-lg">
                <Server className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">
                  {query ? t("instances.noMatches") : t("instances.empty")}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {shown.map(({ site, instances }) => (
                  <div key={site.id} className="space-y-2">
                    {/* Site header */}
                    <div className="flex items-center gap-2 px-2">
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <h4 className="text-sm font-semibold text-foreground">{site.name}</h4>
                      <span className="text-xs text-muted-foreground">
                        ({tc("instanceCount", { count: instances.length })})
                      </span>
                    </div>

                    {/* Instances table */}
                    <div className="border border-border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("instances.colInstance")}</TableHead>
                            <TableHead>{t("instances.colHost")}</TableHead>
                            <TableHead>{t("instances.colVersion")}</TableHead>
                            <TableHead className="text-center">{tc("status")}</TableHead>
                            <TableHead className="w-[120px]">
                              <span className="sr-only">{tc("actions")}</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {instances.map((instance) => (
                            <TableRow key={instance.id}>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center">
                                    <Server className="h-4 w-4 text-primary" />
                                  </div>
                                  <div>
                                    <div className="font-medium text-sm text-foreground">
                                      {instance.name}
                                    </div>
                                    {instance.description && (
                                      <div className="text-xs text-muted-foreground">
                                        {instance.description}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell>
                                <span className="text-sm text-muted-foreground font-mono">
                                  {hostPortText(instance.host, instance.port)}
                                </span>
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent text-accent-foreground text-xs font-medium">
                                  VyOS {instance.vyos_version || t("instances.unknownVersion")}
                                </span>
                              </TableCell>
                              <TableCell className="text-center">
                                {instance.is_active ? (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-green-500/10 text-green-600 text-xs font-medium">
                                    <span className="h-1.5 w-1.5 rounded-full bg-green-600" />
                                    {t("instances.active")}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                                    <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                                    {t("instances.inactive")}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openViewer({ id: instance.id, name: instance.name, siteName: site.name })}
                                  disabled={refreshing}
                                >
                                  <Eye className="h-4 w-4 mr-1.5" />
                                  {t("instances.viewAccess")}
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {viewer.instance && (
        <ViewInstanceAccessModal
          key={`access-${viewer.key}`}
          open={viewerOpen}
          onOpenChange={setViewerOpen}
          instance={viewer.instance}
        />
      )}
    </>
  );
}
