"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authClient, useSession } from "@/lib/auth-client";
import { onLoginQuestioned, pageHeld } from "@/lib/login-signal";
import { isPublicRoute } from "@/lib/public-routes";
import {
  askLogin, hookLogin, type LoginSeen, SESSION_CHECK_MS, SIGNED_OUT_LOGIN, watchSession,
} from "@/lib/session-ready";

// A check must not move the session's own expiry (expiresAt), or an open page would keep renewing it.
const CHECK = { query: { disableRefresh: true } };

/**
 * Sends an open page to the login page once its login is gone: expired, signed out here or
 * in another tab, or revoked. The one place that does so; a page or a sign-out button does
 * not navigate there itself.
 */
export function SessionWatch() {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isPending } = useSession();
  const login = hookLogin({ data, error, isPending });
  const seen = useRef<LoginSeen>("never");
  const asking = useRef(false);
  const needsLogin = !isPublicRoute(pathname);

  const leave = useCallback(() => {
    // The page may have moved on since the question was asked.
    if (isPublicRoute(window.location.pathname) || pageHeld()) return;
    seen.current = "left";
    router.replace(SIGNED_OUT_LOGIN);
  }, [router]);

  // Asks the server itself, not through the hook: the hook's answer is a new object each
  // time, and every page that reads it would load again.
  const ask = useCallback(() => {
    if (asking.current) return;
    asking.current = true;
    void askLogin(() => authClient.getSession(CHECK)).then((answer) => {
      asking.current = false;
      if (answer === "out") leave();
    });
  }, [leave]);

  // The hook hears of a sign-out in this tab or another, and reads again on return to the tab.
  useEffect(() => {
    const step = watchSession(seen.current, login, pathname);
    seen.current = step.seen;
    if (step.then === "leave") leave();
    if (step.then === "ask") ask();
  }, [login, pathname, leave, ask]);

  // Every page that needs a login asks, whatever the hook holds. Asking is not activity, so the inactivity timeout runs on.
  useEffect(() => {
    if (!needsLogin) return;
    const timer = setInterval(ask, SESSION_CHECK_MS);
    const stop = onLoginQuestioned(ask);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [needsLogin, ask]);

  return null;
}
