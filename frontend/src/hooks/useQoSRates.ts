"use client";

import { useEffect, useRef, useState } from "react";
import { QoSStatsResponse } from "@/lib/api/qos";
import type { Sampled } from "@/hooks/useDashboardSSE";
import { useStreamSnapshot } from "@/hooks/useStreamSnapshot";

/** Stable key for a shaper class's sample/rate, scoped to its interface. */
export const qosSampleKey = (iface: string, cls: string) => `${iface}::${cls}`;

/** Rate key for a CAKE interface's aggregate bandwidth. */
export const qosCakeKey = (iface: string) => `cake::${iface}`;

/** Format a bits-per-second value, e.g. 1_500_000 -> "1.5 Mbps"; a dash for one not measured yet. */
export function formatBitrate(bps: number | undefined): string {
  if (bps === undefined) return "—";
  if (!isFinite(bps) || bps <= 0) return "0 bps";
  const units = ["bps", "Kbps", "Mbps", "Gbps", "Tbps"];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/**
 * Derive live per-class / per-interface bandwidth from successive QoS snapshots
 * delivered over the dashboard SSE stream. Computes bits/s from byte deltas
 * between consecutive snapshots — the same math the interface counters use.
 *
 * `active` gates updates: when false, the last snapshot and rates are frozen
 * (a "pause"), so the card can stop moving without tearing down the stream.
 * Returns the snapshot it last accepted so paused views stay consistent. A key
 * has no rate until its second sample.
 */
export function useQoSRates(live: Sampled<QoSStatsResponse> | null, active: boolean) {
  const stats = useStreamSnapshot(live, active);
  const [rates, setRates] = useState<Record<string, number>>({});
  const prevRef = useRef<Record<string, { bytes: number; ts: number }>>({});

  useEffect(() => {
    if (!stats) return;
    const now = stats.receivedAt;
    const nextSamples: Record<string, { bytes: number; ts: number }> = {};
    const nextRates: Record<string, number> = {};

    const sample = (key: string, bytes: number) => {
      const prev = prevRef.current[key];
      if (prev && now > prev.ts) {
        const deltaBytes = bytes - prev.bytes;
        // Negative delta = counter reset (policy reapplied); treat as 0.
        nextRates[key] = deltaBytes > 0 ? (deltaBytes * 8) / ((now - prev.ts) / 1000) : 0;
      }
      nextSamples[key] = { bytes, ts: now };
    };

    for (const iface of stats.interfaces) {
      for (const c of iface.classes) sample(qosSampleKey(iface.interface, c.class_name), c.bytes);
    }
    for (const ck of stats.cake ?? []) sample(qosCakeKey(ck.interface), ck.bytes);

    prevRef.current = nextSamples;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- recompute rates when a new live sample arrives
    setRates(nextRates);
  }, [stats]);

  return { stats, rates };
}
