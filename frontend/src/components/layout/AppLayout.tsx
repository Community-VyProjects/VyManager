"use client";

import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ScreenLoading } from "./PageStates";
import { Sidebar } from "./Sidebar";
import { SplitPage, SplitPageContent } from "./SplitPage";
import { UnsavedChangesBanner } from "../config/UnsavedChangesBanner";
import { PendingChangesBanner } from "../config/PendingChangesBanner";
import { CommitNotices } from "../config/CommitNotices";
import { PowerActionBanner } from "../system/PowerActionBanner";
import { Toaster } from "../ui/toaster";
import { useSessionStore } from "@/store/session-store";
import { usePermissionsStore } from "@/store/permissions-store";
import { useSession } from "@/lib/auth-client";
import { isPublicRoute } from "@/lib/public-routes";
import { shouldRedirectToSites } from "@/lib/appliance";
import { useTranslations } from "next-intl";
import { UnifiedView } from "../ui/unified-view";
import { useUnifiedView } from "@/contexts/UnifiedViewContext";
import { useBannerEvents } from "@/hooks/useBannerEvents";
import { ErrorBoundary } from "../error/ErrorBoundary";
import { installGlobalErrorCapture } from "@/lib/error-capture";


interface AppLayoutProps {
  children: React.ReactNode;
  /**
   * Render the layout even when no VyOS instance session is active instead of
   * redirecting to the site manager. Used by pages that provide their own
   * disconnected state (currently the dashboard's zero-instance panel).
   */
  allowWithoutInstance?: boolean;
}

const AppLayoutContext = createContext(false);

/** Pages drawn without the app frame: the ones that need no login, and the site manager. */
function hasNoAppFrame(pathname: string) {
  return isPublicRoute(pathname) || pathname === "/sites";
}

function AppLayoutInner({ children, allowWithoutInstance = false }: AppLayoutProps) {
  const router = useRouter();
  const t = useTranslations("sharedUi");
  const pathname = usePathname();
  const { activeSession, isLoading, loadSession, appliance } = useSessionStore();
  const readPermissions = usePermissionsStore((state) => state.read);
  const resetPermissions = usePermissionsStore((state) => state.reset);
  const instanceKey = activeSession?.instance_id ?? "";
  // A session made again for the same router (the appliance reconnecting) is a new one to ask for.
  const sessionSince = activeSession?.connected_at ?? "";
  const userId = useSession().data?.user?.id ?? "";
  const [isChecking, setIsChecking] = useState(true);
  const { unifiedViewData, closeUnifiedView } = useUnifiedView();
  // Names the router session the banners are about: what they show and ask ends with it.
  const bannerSession = `${instanceKey} ${sessionSince}`;
  const bannerEvents = useBannerEvents(isChecking ? null : bannerSession);

  // Start capturing uncaught errors/rejections so the bug reporter can attach them.
  useEffect(() => {
    installGlobalErrorCapture();
  }, []);

  useEffect(() => {
    const checkSession = async () => {
      // Load the current session
      await loadSession();
      setIsChecking(false);
    };

    checkSession();
  }, [loadSession]);

  // The one permission read for the sidebar, the banners and the page: once the session is known,
  // when the active router, its session or the login changes, and again for each page opened, so a
  // changed grant shows without a reload. The last answer for this router and user stays on
  // screen while it is asked again.
  useEffect(() => {
    if (!isChecking) void readPermissions(instanceKey, userId);
  }, [isChecking, instanceKey, sessionSince, userId, pathname, readPermissions]);

  // The frame goes with the login (and on the site manager): the next one starts without an answer.
  useEffect(() => resetPermissions, [resetPermissions]);

  // Redirect to sites if no active instance (VPS), once a running read has said so. Appliance stays put.
  useEffect(() => {
    if (
      !isChecking &&
      !isLoading &&
      !allowWithoutInstance &&
      shouldRedirectToSites(appliance, !!activeSession)
    ) {
      router.push("/sites");
    }
  }, [isChecking, isLoading, activeSession, allowWithoutInstance, appliance, router]);

  // Show loading while checking session
  if (isChecking) {
    return <ScreenLoading />;
  }

  // Show nothing while redirecting (when no active session on VPS)
  if (!activeSession && !allowWithoutInstance && shouldRedirectToSites(appliance, false)) {
    return <ScreenLoading message={isLoading ? undefined : t("appLayout.redirecting")} />;
  }

  // Render the layout only if user has an active session
  return (
    <SplitPage className="h-screen overflow-y-hidden bg-background">
      <Sidebar />
      <SplitPageContent className="flex flex-col overflow-hidden">
        {/* Main Content */}
        <main className="flex-1 flex flex-col overflow-hidden relative">
          <Fragment key={bannerSession}>
            <PowerActionBanner powerStatus={bannerEvents.data.powerStatus} />
            <UnsavedChangesBanner configDiff={bannerEvents.data.configDiff} commitConfirm={bannerEvents.data.commitConfirm} onConfirmed={bannerEvents.setCommitConfirm} />
            <PendingChangesBanner commitConfirm={bannerEvents.data.commitConfirm} />
          </Fragment>
          <CommitNotices />
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ErrorBoundary>{children}</ErrorBoundary>
          </div>
        </main>
      </SplitPageContent>
      <Toaster />

      {/* Unified View Dialog */}
      {unifiedViewData && (
        <UnifiedView
          key={unifiedViewData.opening}
          isOpen={!!unifiedViewData}
          onClose={closeUnifiedView}
          type={unifiedViewData.type}
          data={unifiedViewData.data}
        />
      )}
    </SplitPage>
  );
}

export function AppLayout({ children, allowWithoutInstance }: AppLayoutProps) {
  const pathname = usePathname();
  const isNestedLayout = useContext(AppLayoutContext);

  if (isNestedLayout || hasNoAppFrame(pathname)) {
    return <>{children}</>;
  }

  return (
    <AppLayoutContext.Provider value>
      <AppLayoutInner
        allowWithoutInstance={
          allowWithoutInstance ?? (pathname === "/" || pathname === "/administration")
        }
      >
        {children}
      </AppLayoutInner>
    </AppLayoutContext.Provider>
  );
}
