"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/lib/auth-client";
import { watchSession } from "@/lib/session-ready";

/** Sends an open page to the login page once its session has expired or was signed out elsewhere. */
export function SessionWatch() {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, isPending } = useSession();
  const signedIn = useRef(false);

  useEffect(() => {
    const step = watchSession(signedIn.current, session, isPending, pathname);
    signedIn.current = step.signedIn;
    if (step.leave) router.replace("/login");
  }, [session, isPending, pathname, router]);

  return null;
}
