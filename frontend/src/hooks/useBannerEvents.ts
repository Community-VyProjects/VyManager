"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BannerFeed, NO_BANNERS, type BannerEvent, type BannerState } from "@/lib/banner-feed";
import { configService, type CommitConfirmStatus } from "@/lib/api/config";
import { powerService } from "@/lib/api/power";
import { notifyPendingChanged, signalsPending } from "@/lib/pending-signal";
import { hearEvent } from "@/lib/commit-signal";
import { apiClient } from "@/lib/api/client";

// ============================================================================
// Types
// ============================================================================

export interface BannerSSEState {
  data: BannerState;
  /** The timer's state after the user's own confirm: reads begun before it are older. Dropped once the session is another. */
  setCommitConfirm: (status: CommitConfirmStatus) => void;
}

// ============================================================================
// Hook
// ============================================================================

const RECONNECT_DELAY_MS = 3000;

/**
 * `session` names the router session the stream is about: another one connects again, since a
 * stream stays with the router it was opened for. null: not known yet, nothing is opened.
 */
export function useBannerEvents(session: string | null): BannerSSEState {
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
  const openFor = useRef<string | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    openFor.current = session;
    if (session === null) return;
    let disposed = false;
    const connect = () => {
      if (disposed) return;

      const es = new EventSource("/api/vyos/events/banners");
      esRef.current = es;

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

        es.close();
        esRef.current = null;

        // Reconnect after delay
        reconnectTimerRef.current = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    };

    connect();

    return () => {
      disposed = true;
      openFor.current = null;
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      // What the banners said was about this session's router.
      feed.push(NO_BANNERS);
    };
  }, [feed, session]);

  const setCommitConfirm = useCallback((commitConfirm: CommitConfirmStatus) => {
    // A confirm can be answered after the session turned to another router: it says nothing about that one.
    if (session !== null && openFor.current === session) feed.push({ commitConfirm });
  }, [feed, session]);

  return { data, setCommitConfirm };
}
