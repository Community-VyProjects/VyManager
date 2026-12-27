/** useSession can be empty for a tick after sign-in. Confirm before bouncing to login. */
export async function confirmLoggedIn(
  session: { user?: unknown } | null | undefined,
  getSession: () => Promise<{ data?: { user?: unknown } | null }>,
): Promise<boolean> {
  if (session?.user) return true;
  try {
    const result = await getSession();
    return Boolean(result?.data?.user);
  } catch {
    return false;
  }
}

/**
 * One answer of useSession on an open page: whether a session has been seen since the last
 * redirect, and whether to go to the login page now because it is gone. The hook keeps its
 * session through a failed request, so an unreachable server is not a sign-out.
 */
export function watchSession(
  signedIn: boolean,
  session: { user?: unknown } | null | undefined,
  isPending: boolean,
  pathname: string,
): { signedIn: boolean; leave: boolean } {
  if (session?.user) return { signedIn: true, leave: false };
  if (isPending || !signedIn) return { signedIn, leave: false };
  // A running shell or capture outlives the login session, and leaving would end it.
  if (pathname === "/console" || pathname === "/monitoring") return { signedIn, leave: false };
  return { signedIn: false, leave: pathname !== "/login" && !pathname.startsWith("/onboarding") };
}
