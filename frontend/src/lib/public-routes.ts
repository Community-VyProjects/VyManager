/**
 * Paths that answer without a login. The proxy lets them through, and a page under one of
 * them is where a signed-out user belongs (SessionWatch leaves it alone).
 */
export const PUBLIC_ROUTES = [
  "/login",
  "/onboarding",
  "/api/auth",
  "/api/session/onboarding-status",
  // Fresh-install disaster recovery: the backend allows restore when no users
  // exist yet, so it must be reachable before anyone can authenticate.
  "/api/session/restore",
  "/api/internal",
  "/api/oauth-config/public",
];

export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
}
