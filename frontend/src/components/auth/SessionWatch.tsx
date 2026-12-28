"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authClient, useSession } from "@/lib/auth-client";
import { onLoginQuestioned } from "@/lib/login-signal";
import { askLogin, type LoginSeen, SESSION_CHECK_MS, SIGNED_OUT_LOGIN, watchSession } from "@/lib/session-ready";

// A check must not push the session's expiry forward: an open page would then never expire.
const CHECK = { query: { disableRefresh: true } };

/**
 * Sends an open page to the login page once its login is gone: expired, signed out here or
 * in another tab, or revoked. The one place that does so; a page or a sign-out button does
 * not navigate there itself.
 */
export function SessionWatch() {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isPending, refetch } = useSession();
  const seen = useRef<LoginSeen>("never");
  const live = Boolean(data?.user);

  useEffect(() => {
    const step = watchSession(seen.current, { data, error, isPending }, pathname);
    seen.current = step.seen;
    if (step.then === "leave") router.replace(SIGNED_OUT_LOGIN);
    if (step.then !== "ask") return;
    let current = true;
    void askLogin(() => authClient.getSession(CHECK)).then((login) => {
      if (!current || login !== "out") return;
      seen.current = "left";
      router.replace(SIGNED_OUT_LOGIN);
    });
    return () => {
      current = false;
    };
  }, [data, error, isPending, pathname, router]);

  // Only a signed-in page checks. The check is not activity, so the inactivity timeout runs on.
  useEffect(() => {
    if (!live) return;
    const check = () => void refetch(CHECK);
    const timer = setInterval(check, SESSION_CHECK_MS);
    const stop = onLoginQuestioned(check);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [live, refetch]);

  return null;
}
