"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authClient, useSession } from "@/lib/auth-client";
import { onLoginQuestioned, pageHeld } from "@/lib/login-signal";
import { forgetLogin, readOtherLogin } from "@/lib/login-state";
import { isPublicRoute } from "@/lib/public-routes";
import { askLogin, SESSION_CHECK_MS, SIGNED_OUT_LOGIN } from "@/lib/session-ready";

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
  const { data, isPending } = useSession();
  const asking = useRef(false);
  const needsLogin = !isPublicRoute(pathname);
  // The hook hears of a sign-out in this tab or another, and reads again on return to the tab.
  const hookEmpty = !isPending && !data?.user;
  const userId = data?.user?.id ?? "";
  const lastUser = useRef("");

  // What the stores know belongs to a login: it goes when the page to sign in opens, and when a
  // tab that slept through a sign-out finds another user signed in.
  useEffect(() => {
    if (needsLogin) return;
    lastUser.current = "";
    forgetLogin();
  }, [needsLogin]);
  useEffect(() => {
    if (!needsLogin || userId === "") return;
    const other = lastUser.current !== "" && lastUser.current !== userId;
    lastUser.current = userId;
    if (other) readOtherLogin();
  }, [needsLogin, userId]);

  // Asks the server itself, not through the hook: the hook's answer is a new object each
  // time, and every page that reads it would load again. Only the server's "no" leaves: the
  // hook can be empty for a tick after sign-in, and a request that failed is not a sign-out.
  const ask = useCallback(() => {
    if (asking.current) return;
    asking.current = true;
    void askLogin((signal) => authClient.getSession({ ...CHECK, fetchOptions: { signal } })).then((answer) => {
      asking.current = false;
      // The page may have moved on since the question was asked, or must still be read (holdPage).
      if (answer !== "out" || isPublicRoute(window.location.pathname) || pageHeld()) return;
      router.replace(SIGNED_OUT_LOGIN);
    });
  }, [router]);

  // Every page that needs a login asks: each minute, when a request questions the login, and
  // when the hook has no session. Asking is not activity, so the inactivity timeout runs on.
  useEffect(() => {
    if (!needsLogin) return;
    if (hookEmpty) ask();
    const timer = setInterval(ask, SESSION_CHECK_MS);
    const stop = onLoginQuestioned(ask);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [needsLogin, hookEmpty, ask]);

  return null;
}
