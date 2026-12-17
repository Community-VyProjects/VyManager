"use client";

import { useEffect, useState } from "react";
import type { SystemInfoData, VrrpStatusData } from "@/hooks/useDashboardSSE";
import { withTotals, type InterfaceTotals, type RouterStatus, type SiteRouter } from "@/lib/site-dashboard";

export type SiteStreamStatus = "connecting" | "connected" | "reconnecting";

const RECONNECT_DELAY_MS = 5000;

interface Tagged<T> {
  instance_id: string;
  data: T;
}

/**
 * Live state for every router in a site, from one SSE stream. The backend
 * multiplexes each router's dashboard pump, so this hook only folds events
 * into per-router state.
 */
export function useSiteDashboard(siteId: string | null) {
  const [routers, setRouters] = useState<SiteRouter[]>([]);
  const [status, setStatus] = useState<SiteStreamStatus>("connecting");

  useEffect(() => {
    if (!siteId) return;
    let disposed = false;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const update = (id: string, fn: (r: SiteRouter) => SiteRouter) =>
      setRouters((prev) => prev.map((r) => (r.instance_id === id ? fn(r) : r)));

    const on = <T,>(source: EventSource, name: string, handle: (payload: T) => void) =>
      source.addEventListener(name, (e) => {
        if (disposed) return;
        try {
          handle(JSON.parse((e as MessageEvent).data) as T);
        } catch {
          // A malformed event is dropped; the next sample replaces it.
        }
      });

    const connect = () => {
      if (disposed) return;
      const source = new EventSource(`/api/vyos/sites/${encodeURIComponent(siteId)}/dashboard/stream`);
      es = source;

      on<{ instances: Omit<SiteRouter, "status">[] }>(source, "site", ({ instances }) => {
        setStatus("connected");
        // Keep what we already know across a reconnect; take the new router list.
        setRouters((prev) =>
          instances.map((i) => ({
            ...(prev.find((p) => p.instance_id === i.instance_id) ?? {}),
            ...i,
            status: "connecting" as RouterStatus,
          })),
        );
      });
      on<{ instance_id: string; status: RouterStatus }>(source, "instance-status", (p) =>
        update(p.instance_id, (r) => ({ ...r, status: p.status })),
      );
      on<Tagged<SystemInfoData>>(source, "system-info", (p) =>
        update(p.instance_id, (r) => ({ ...r, system: p.data })),
      );
      on<Tagged<InterfaceTotals>>(source, "interface-totals", (p) =>
        update(p.instance_id, (r) => withTotals(r, p.data, Date.now())),
      );
      on<Tagged<VrrpStatusData>>(source, "vrrp-status", (p) =>
        update(p.instance_id, (r) => ({ ...r, vrrp: p.data })),
      );

      source.onerror = () => {
        if (disposed) return;
        source.close();
        es = null;
        setStatus("reconnecting");
        retry = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      es?.close();
    };
  }, [siteId]);

  return { routers, status };
}
