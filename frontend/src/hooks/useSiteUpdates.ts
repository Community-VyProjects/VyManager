"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  InstanceUpdateStatus,
  SiteUpdatesSummary,
  systemUpdatesService,
} from "@/lib/api/system-updates";
import { answeredMessage } from "@/lib/api-error";
import { Loads } from "@/lib/overlapping-reads";

/** The last answer about one site; a failed re-check keeps the summary of that site. */
export interface SiteAnswer {
  siteId: string;
  summary: SiteUpdatesSummary | null;
  // Backend message as-is, or `{ key }` for the built-in fallback translated on render.
  error: string | { key: "checkFailed" } | null;
}

/**
 * What is shown for `siteId`: only an answer about it, and "loading" until there is one or while
 * its re-check (`refreshing`: the site one runs for) is under way. The last answer, a failure too,
 * stays until the re-check ends.
 */
export function siteUpdatesView(answer: SiteAnswer | null, refreshing: string | null, siteId: string | null) {
  const current = siteId !== null && answer?.siteId === siteId ? answer : null;
  const loading = siteId !== null && (current === null || refreshing === siteId);
  return { summary: current?.summary ?? null, loading, error: current?.error ?? null };
}

/**
 * Single source of truth for a site's update/reachability fan-out.
 *
 * Fetches once per site (the backend additionally caches for a short TTL) and
 * exposes the result plus a per-instance lookup, so the rollup panel and the
 * instance cards/table can share one set of results instead of each polling the
 * routers independently.
 */
export function useSiteUpdates(siteId: string | null) {
  const [answer, setAnswer] = useState<SiteAnswer | null>(null);
  // The site a re-check runs for.
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [loads] = useState(() => new Loads());
  const t = useTranslations("miscLib");

  const read = useCallback(
    async (refresh: boolean) => {
      // Begun without a site too: what is still on its way is about a site no longer shown.
      const overtaken = loads.begin();
      if (!siteId) return;
      try {
        const summary = await systemUpdatesService.getSiteUpdates(siteId, refresh);
        if (!overtaken()) setAnswer({ siteId, summary, error: null });
      } catch (e) {
        if (overtaken()) return;
        const error = answeredMessage(e, "") || { key: "checkFailed" as const };
        setAnswer((last) => ({ siteId, summary: last?.siteId === siteId ? last.summary : null, error }));
      } finally {
        if (!overtaken()) setRefreshing(null);
      }
    },
    [siteId, loads]
  );

  useEffect(() => {
    void read(false);
  }, [read]);

  const { summary, loading, error } = siteUpdatesView(answer, refreshing, siteId);

  const statusById = useMemo(() => {
    const map = new Map<string, InstanceUpdateStatus>();
    summary?.instances.forEach((i) => map.set(i.instance_id, i));
    return map;
  }, [summary]);

  const refresh = useCallback(() => {
    setRefreshing(siteId);
    return read(true);
  }, [read, siteId]);

  return {
    summary,
    loading,
    error: error !== null && typeof error === "object" ? t(`siteUpdates.${error.key}`) : error,
    refresh,
    statusById,
  };
}
