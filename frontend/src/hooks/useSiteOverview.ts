"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { overviewAfter, type OverviewEvent, type SiteOverviewState } from "@/lib/site-overview";

/** `failed` when the stream is refused; `reconnecting` when it was cut after it had opened. */
export type OverviewStream = "connecting" | "live" | "reconnecting" | "failed";

const REOPEN_AFTER_MS = 5_000;
/** While it is refused: the backend may be down for an update, with the page left open. */
const REOPEN_REFUSED_AFTER_MS = 30_000;
/** How often "no answer for ... minutes" is worked out again while nothing arrives. */
const CLOCK_EVERY_MS = 15_000;

const seconds = () => Date.now() / 1000;

type Action = { event: OverviewEvent; now: number } | "forget";

const reduce = (state: SiteOverviewState | null, action: Action) =>
  action === "forget" ? null : overviewAfter(state, action.event, action.now);

/** The live state of every router in a site. Mount it per site: it does not start over for another one. */
export function useSiteOverview(siteId: string) {
  const [overview, dispatch] = useReducer(reduce, null);
  const [stream, setStream] = useState<OverviewStream>("connecting");
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(seconds);
  /** Refusals in a row since the stream was last open; the first open counts as refused before. */
  const refusals = useRef(1);

  useEffect(() => {
    const clock = setInterval(() => setNow(seconds()), CLOCK_EVERY_MS);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    let reopen: ReturnType<typeof setTimeout> | null = null;
    const source = new EventSource(`/api/vyos/sites/${encodeURIComponent(siteId)}/overview/stream`);

    const listen = (type: OverviewEvent["type"]) =>
      source.addEventListener(type, (message: MessageEvent) => {
        try {
          const payload = JSON.parse(message.data);
          const now = seconds();
          const event = type === "site"
            ? { type, data: payload, receivedAt: now }
            : { type, id: payload.instance_id, data: payload.data };
          dispatch({ event: event as OverviewEvent, now });
          if (type === "site") {
            refusals.current = 0;
            setStream("live");
          }
        } catch {
          // A malformed event is dropped; the next one replaces it.
        }
      });
    (["site", "state", "system", "interfaces", "vrrp"] as const).forEach(listen);

    source.onerror = () => {
      // Cut, not refused: the browser opens it again by itself.
      if (source.readyState !== EventSource.CLOSED) {
        setStream("reconnecting");
        return;
      }
      refusals.current += 1;
      const refused = refusals.current > 1;
      if (refused) {
        // The login may be over: what was shown is not to stay on screen.
        dispatch("forget");
        setStream("failed");
      } else {
        setStream("reconnecting");
      }
      reopen = setTimeout(() => setAttempt((count) => count + 1), refused ? REOPEN_REFUSED_AFTER_MS : REOPEN_AFTER_MS);
    };

    return () => {
      if (reopen) clearTimeout(reopen);
      source.close();
    };
  }, [siteId, attempt]);

  const retry = () => {
    setStream("connecting");
    setAttempt((count) => count + 1);
  };

  return { overview, stream, now, retry };
}
