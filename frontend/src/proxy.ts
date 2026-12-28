import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAuth, userMustEnrollTwoFactor } from "./lib/auth";
import { isPublicRoute } from "./lib/public-routes";

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow static files (images, fonts, etc.)
  const isStaticFile = pathname.match(/\.(ico|png|jpg|jpeg|gif|svg|webp|woff|woff2|ttf|eot)$/i);

  if (isPublicRoute(pathname) || isStaticFile) {
    return NextResponse.next();
  }

  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session) {
    // Bare /login. ?from=<deep-link> after idle timeout skips reconnect
    // (/ or /sites) and sign-in on that URL fails; /login without the
    // query works.
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const enrolled = Boolean(
    (session.user as { twoFactorEnabled?: boolean }).twoFactorEnabled,
  );
  if (!enrolled && (await userMustEnrollTwoFactor(enrolled, request.headers.get("cookie"), session.user.id))) {
    // The login page and the auth routes are public and were let through above.
    const allowedWhileEnrolling =
      pathname === "/api/session/two-factor-policy" ||
      pathname === "/api/session/logout-auth";
    if (!allowedWhileEnrolling) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
