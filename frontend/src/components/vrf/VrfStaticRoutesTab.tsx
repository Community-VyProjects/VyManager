"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pencil, Plus, Route, Search, Trash2 } from "lucide-react";
import { PageConfirmDialog, type PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { StaticRouteModal } from "@/components/routing/StaticRouteModal";
import { staticRouteDeleteAction } from "@/components/routing/static-route-actions";
import type { StaticRoute } from "@/lib/api/static-routes";
import type { RouteFamily } from "@/lib/api/static-routes-save-ops";
import { answeredRun } from "@/lib/api-error";
import { VrfInstance, VrfCapabilities, vrfService, vrfStaticRouteFeatures } from "@/lib/api/vrf";

/** A delete the tab confirms, with the VRF it was opened for. */
type ConfirmSubject = { kind: "route"; vrf: string; route: StaticRoute } | { kind: "clear"; vrf: string };

interface VrfStaticRoutesTabProps {
  vrf: VrfInstance;
  capabilities: VrfCapabilities;
  canWrite: boolean;
  onRefresh: () => void;
}

export function VrfStaticRoutesTab({
  vrf,
  capabilities,
  canWrite,
  onRefresh,
}: VrfStaticRoutesTabProps) {
  const t = useTranslations("vrf");
  const ts = useTranslations("staticRoutes");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [family, setFamily] = useState<RouteFamily>("ipv4");
  const [search, setSearch] = useState("");
  // The edited route stays set after close so the title and locked destination do not flip
  // while the dialog animates out; modalKey remounts the dialog on every open.
  const [modalKey, setModalKey] = useState(0);
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editRoute, setEditRoute] = useState<StaticRoute | null>(null);

  const openRoute = (route: StaticRoute | null) => {
    if (!canWrite) return;
    setEditRoute(route);
    setModalKey((k) => k + 1);
    setRouteModalOpen(true);
  };
  // Page confirm. The subject stays set after close so the text does not change while it animates out.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSubject, setConfirmSubject] = useState<ConfirmSubject | null>(null);

  const openConfirm = (subject: ConfirmSubject) => {
    if (!canWrite) return;
    setConfirmSubject(subject);
    setConfirmOpen(true);
  };

  /** The confirm for a route delete or the static routing removal; a refused commit keeps it open. */
  const pageConfirm = (subject: ConfirmSubject): PageConfirmAction => {
    if (subject.kind === "route") {
      return { ...staticRouteDeleteAction({ kind: "vrf", vrf: subject.vrf }, subject.route, ts, tc), onSuccess: onRefresh };
    }
    return {
      title: t("staticRoutes.clear"),
      description: t("staticRoutes.clearConfirm", { name: subject.vrf }),
      confirmLabel: tc("delete"),
      failedMessage: t("staticRoutes.clearFailed"),
      destructive: true,
      run: answeredRun(() => vrfService.deleteStatic(subject.vrf), t("staticRoutes.clearFailed")),
      onSuccess: onRefresh,
    };
  };

  // The tab stays mounted across a reload, so a subject that is gone closes its confirm.
  const subjectPresent =
    !!confirmSubject &&
    (confirmSubject.kind === "clear"
      ? vrf.static !== null
      : (confirmSubject.route.route_type === "ipv4" ? vrf.static?.routes : vrf.static?.routes6)?.some(
          (route) => route.destination === confirmSubject.route.destination,
        ) === true);
  if (confirmOpen && !subjectPresent) setConfirmOpen(false);

  const features = vrfStaticRouteFeatures(capabilities);

  const routes = family === "ipv4"
    ? (vrf.static?.routes ?? [])
    : (vrf.static?.routes6 ?? []);

  const query = search.trim().toLowerCase();
  const filteredRoutes = routes.filter((route) =>
    !query ||
    [
      route.destination,
      route.description,
      ...route.next_hops.map((nh) => nh.address),
      ...route.interfaces.map((iface) => iface.interface),
      ...route.dhcp_interfaces,
    ].some((value) => value?.toLowerCase().includes(query)),
  );

  const getRouteTypeDisplay = (route: StaticRoute): string => {
    const types: string[] = [];
    if (route.next_hops.length > 0) types.push(t("staticRoutes.nextHopCount", { count: route.next_hops.length }));
    if (route.interfaces.length > 0) types.push(t("staticRoutes.interfaceCount", { count: route.interfaces.length }));
    if (route.blackhole) types.push(t("staticRoutes.typeBlackhole"));
    if (route.reject) types.push(tc("shown.reject"));
    if (route.dhcp_interfaces.length > 0) {
      types.push(t("staticRoutes.dhcpInterfaceCount", { count: route.dhcp_interfaces.length }));
    }
    return types.length > 0
      ? new Intl.ListFormat(locale, { type: "conjunction" }).format(types)
      : t("staticRoutes.typeEmpty");
  };

  const getRouteTargets = (route: StaticRoute): string => {
    const targets: string[] = [];
    for (const nh of route.next_hops) {
      const name = nh.interface ? t("staticRoutes.targetVia", { name: nh.address, via: nh.interface }) : nh.address;
      targets.push(nh.vrf ? t("staticRoutes.targetVrf", { name, vrf: nh.vrf }) : name);
    }
    for (const iface of route.interfaces) {
      targets.push(iface.vrf ? t("staticRoutes.targetVrf", { name: iface.interface, vrf: iface.vrf }) : iface.interface);
    }
    targets.push(...route.dhcp_interfaces);
    if (route.blackhole) targets.push(t("staticRoutes.typeBlackhole"));
    if (route.reject) targets.push(tc("shown.reject"));
    return targets.length > 0 ? new Intl.ListFormat(locale, { style: "narrow", type: "conjunction" }).format(targets) : "—";
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Tabs value={family} onValueChange={(v) => setFamily(v as RouteFamily)}>
            <TabsList>
              <TabsTrigger value="ipv4">
                {ts("family.ipv4")}
                {(vrf.static?.routes.length ?? 0) > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {vrf.static?.routes.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="ipv6">
                {ts("family.ipv6")}
                {(vrf.static?.routes6.length ?? 0) > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-[10px] px-1.5 py-0">
                    {vrf.static?.routes6.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("staticRoutes.searchPlaceholder")}
              placeholder={t("staticRoutes.searchPlaceholder")}
              className="pl-9 w-64"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2">
            {vrf.static !== null && (
              <Button size="sm" variant="outline" onClick={() => openConfirm({ kind: "clear", vrf: vrf.name })}>
                <Trash2 className="h-4 w-4 mr-1.5 text-destructive" />
                {t("staticRoutes.clear")}
              </Button>
            )}
            <Button size="sm" onClick={() => openRoute(null)}>
              <Plus className="h-4 w-4 mr-1.5" />
              {t("addRoute")}
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {filteredRoutes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Route className="h-10 w-10 text-muted-foreground mb-3" />
              <p className="text-sm text-muted-foreground">
                {query
                  ? t("staticRoutes.noMatch")
                  : t("staticRoutes.noRoutes", { family: family === "ipv4" ? ts("family.ipv4") : ts("family.ipv6") })}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("destination")}</TableHead>
                  <TableHead>{t("staticRoutes.type")}</TableHead>
                  <TableHead>{t("staticRoutes.targets")}</TableHead>
                  <TableHead>{tc("description")}</TableHead>
                  <TableHead>{tc("status")}</TableHead>
                  {canWrite && <TableHead className="w-[90px] text-right">{tc("actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRoutes.map((route) => {
                  const hasDisabled = route.next_hops.some((nh) => nh.disable) ||
                    route.interfaces.some((i) => i.disable);
                  return (
                    <TableRow key={route.destination}>
                      <TableCell className="font-mono text-sm font-medium">
                        {route.destination}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {getRouteTypeDisplay(route)}
                      </TableCell>
                      <TableCell className="text-sm font-mono max-w-[300px] truncate">
                        {getRouteTargets(route)}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">
                        {route.description || "—"}
                      </TableCell>
                      <TableCell>
                        {hasDisabled ? (
                          <Badge variant="outline" className="text-[10px]">
                            {ts("routes.partial")}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px]">
                            {ts("routes.active")}
                          </Badge>
                        )}
                      </TableCell>
                      {canWrite && (
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tc("edit")}
                              onClick={() => openRoute(route)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={tc("delete")}
                              onClick={() => openConfirm({ kind: "route", vrf: vrf.name, route })}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canWrite && (
        <StaticRouteModal
          key={modalKey}
          open={routeModalOpen}
          onOpenChange={setRouteModalOpen}
          onSuccess={onRefresh}
          scope={{ kind: "vrf", vrf: vrf.name }}
          family={family}
          existing={editRoute}
          features={features}
          vrfKeywords={capabilities.static.values.vrf_keywords}
          ranges={capabilities.static.ranges}
          configured={routes.map((route) => route.destination)}
        />
      )}

      <PageConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        action={confirmSubject && pageConfirm(confirmSubject)}
      />
    </div>
  );
}
