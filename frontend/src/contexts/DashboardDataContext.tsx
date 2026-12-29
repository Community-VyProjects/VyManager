"use client";

import React, { createContext, useContext } from "react";
import { useDashboardSSE, DashboardSSEState } from "@/hooks/useDashboardSSE";

// ============================================================================
// Context
// ============================================================================

const DashboardDataContext = createContext<DashboardSSEState | null>(null);

// ============================================================================
// Provider
// ============================================================================

export function DashboardDataProvider({
  children,
  interests,
  enabled,
}: {
  children: React.ReactNode;
  interests?: string[];
  /** False holds the stream back (default: open), until the page knows which channels its cards need. */
  enabled?: boolean;
}) {
  const sseState = useDashboardSSE({ interests, enabled });

  return (
    <DashboardDataContext.Provider value={sseState}>
      {children}
    </DashboardDataContext.Provider>
  );
}

// ============================================================================
// Consumer hook
// ============================================================================

export function useDashboardData(): DashboardSSEState {
  const ctx = useContext(DashboardDataContext);
  if (ctx === null) {
    throw new Error("useDashboardData must be used within a DashboardDataProvider");
  }
  return ctx;
}
