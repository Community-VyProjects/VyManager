import { signOut } from "@/lib/auth-client";
import { sessionService } from "@/lib/api/session";
import { notifyLoginQuestioned } from "@/lib/login-signal";

/**
 * Drop the VyOS instance session, delete the login row, then clear the cookie.
 * SessionWatch then sends the page to the login page, as for any login that is gone.
 */
export async function signOutFully(disconnect?: () => Promise<void>): Promise<void> {
  if (disconnect) {
    try {
      await disconnect();
    } catch {
      /* still drop the login session */
    }
  }
  try {
    await sessionService.logoutAuth();
  } catch {
    /* cookie clear still runs */
  }
  try {
    await signOut();
  } finally {
    // A sign-out that failed says nothing to the session hook, and the login row may be gone already.
    notifyLoginQuestioned();
  }
}
