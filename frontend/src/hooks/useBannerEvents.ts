"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BannerFeed, NO_BANNERS, type BannerEvent, type BannerState } from "@/lib/banner-feed";
import { configService, type CommitConfirmStatus } from "@/lib/api/config";
import { powerService } from "@/lib/api/power";
import { notifyPendingChanged, signalsPending } from "@/lib/pending-signal";
import { hearEvent } from "@/lib/commit-signal";
import { apiClient } from "@/lib/api/client";
import { FeatureGroup } from "@/lib/api/user-management";
import { usePermissions } from "./usePermissions";

// ============================================================================
// Types
// ============================================================================

export type BannerSSEStatus = "disconnected" | "connecting" | "connected" | "error";

export interface BannerSSEState {
  status: BannerSSEStatus;
  data: BannerState;
  /** The timer's state after the user's own confirm: reads begun before it are older. */
  setCommitConfirm: (status: CommitConfirmStatus) => void;
}

// ============================================================================
// Hook
// ============================================================================

const RECONNECT_DELAY_MS = 3000;

export function useBannerEvents(): BannerSSEState {
  const { canRead, retry: readPermissions } = usePermissions();
  // The backend refuses the stream without this permission, which nobody has without a router.
  const mayStream = canRead(FeatureGroup.CONFIGURATION);
  const [status, setStatus] = useState<BannerSSEStatus>("disconnected");
  const [data, setData] = useState<BannerState>(NO_BANNERS);
  const [feed] = useState(() => new BannerFeed(
    {
      configDiff: () => apiClient.background(() => configService.getDiff()),
      commitConfirm: () => apiClient.background(() => configService.getCommitConfirmStatus()),
      powerStatus: () => apiClient.background(() => powerService.getStatus()),
    },
    (parts) => setData((prev) => ({ ...prev, ...parts })),
  ));
  const esRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!mayStream) return;
    let disposed = false;
    const connect = () => {
      if (disposed) return;

      setStatus("connecting");

      const es = new EventSource("/api/vyos/events/banners");
      esRef.current = es;

      es.onopen = () => {
        if (!disposed) {
          setStatus("connected");
        }
      };

      es.onmessage = (event: MessageEvent) => {
        if (disposed) return;

        try {
          const parsed = JSON.parse(event.data) as BannerEvent;

          // Someone staged, removed or committed changes on this router, or the stream
          // (re)connected: the pending-changes banner fetches its list again.
          if (signalsPending(parsed.type)) {
            notifyPendingChanged();
          }

          // An entry reached the router's history (a commit, or a removal of pending changes):
          // whoever shows them asks for that entry.
          hearEvent(parsed.type, parsed.data);

          feed.hear(parsed);
        } catch {
          // Ignore malformed payloads
        }
      };

      es.onerror = () => {
        if (disposed) return;

        setStatus("error");
        es.close();
        esRef.current = null;

        // Reconnect after delay
        reconnectTimerRef.current = setTimeout(reconnect, RECONNECT_DELAY_MS);
      };
    };

    // The stream does not say why it failed. If the permission is gone, this read ends the effect.
    const reconnect = async () => {
      await readPermissions();
      connect();
    };

    connect();

    return () => {
      disposed = true;
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      setStatus("disconnected");
    };
  }, [feed, mayStream, readPermissions]);

  const setCommitConfirm = useCallback((commitConfirm: CommitConfirmStatus) => feed.push({ commitConfirm }), [feed]);

  return { status, data, setCommitConfirm };
}
