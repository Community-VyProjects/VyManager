import type { useTranslations } from "next-intl";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { throwIfFailed } from "@/lib/api-error";
import { staticRoutesService, type StaticRoute } from "@/lib/api/static-routes";
import type {
  RouteFamily,
  StaticRouteFeatures,
  StaticRouteFields,
  StaticRouteScope,
} from "@/lib/api/static-routes-save-ops";
import { vrfService } from "@/lib/api/vrf";

type StaticRoutesT = ReturnType<typeof useTranslations<"staticRoutes">>;
type CommonT = ReturnType<typeof useTranslations<"common">>;

/** Create (original null) or diff-save a route in its scope. A refused commit throws the device error. */
export async function saveStaticRoute(
  scope: StaticRouteScope,
  family: RouteFamily,
  original: StaticRouteFields | null,
  updated: StaticRouteFields,
  features: StaticRouteFeatures,
): Promise<void> {
  if (scope.kind === "vrf") {
    // The VRF client answers an unchanged form with null and a refused commit with success:false.
    const result = await vrfService.saveStaticRoute(scope.vrf, family, original, updated, features);
    if (result) throwIfFailed(result);
    return;
  }
  const tableId = scope.kind === "table" ? scope.tableId : null;
  await staticRoutesService.saveRoute(tableId, family, original, updated, features);
}

async function deleteStaticRoute(scope: StaticRouteScope, route: StaticRoute): Promise<void> {
  if (scope.kind === "vrf") {
    throwIfFailed(await vrfService.deleteStaticRoute(scope.vrf, route.route_type, route.destination));
    return;
  }
  const tableId = scope.kind === "table" ? scope.tableId : null;
  await staticRoutesService.deleteRoute(tableId, route.route_type, route.destination);
}

/** The page confirm for deleting one route of the global table, a routing table or a VRF. */
export function staticRouteDeleteAction(
  scope: StaticRouteScope,
  route: StaticRoute,
  t: StaticRoutesT,
  tc: CommonT,
): PageConfirmAction {
  return {
    title:
      scope.kind === "table"
        ? t("deleteModal.titleTable", { id: String(scope.tableId) })
        : scope.kind === "vrf"
          ? t("deleteModal.titleVrf", { vrf: scope.vrf })
          : t("deleteModal.title"),
    description: t("deleteModal.description", { destination: route.destination }),
    confirmLabel: tc("delete"),
    failedMessage: t("deleteModal.failed"),
    destructive: true,
    run: () => deleteStaticRoute(scope, route),
  };
}
