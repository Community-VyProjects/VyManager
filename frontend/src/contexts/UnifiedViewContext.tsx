"use client";

import React, { createContext, useContext, useState } from "react";

interface UnifiedViewData {
  /** Counts the openings: the view of another entry is mounted anew, with nothing read for the last one. */
  opening: number;
  type: string;
  data: unknown;
}

interface UnifiedViewContextType {
  openUnifiedView: (type: string, data: unknown) => void;
  closeUnifiedView: () => void;
  unifiedViewData: UnifiedViewData | null;
}

const UnifiedViewContext = createContext<UnifiedViewContextType | undefined>(undefined);

export function UnifiedViewProvider({ children }: { children: React.ReactNode }) {
  const [unifiedViewData, setUnifiedViewData] = useState<UnifiedViewData | null>(null);

  const openUnifiedView = (type: string, data: unknown) => {
    setUnifiedViewData((last) => ({ opening: (last?.opening ?? 0) + 1, type, data }));
  };

  const closeUnifiedView = () => {
    setUnifiedViewData(null);
  };

  return (
    <UnifiedViewContext.Provider value={{
      openUnifiedView,
      closeUnifiedView,
      unifiedViewData,
    }}>
      {children}
    </UnifiedViewContext.Provider>
  );
}

export function useUnifiedView() {
  const context = useContext(UnifiedViewContext);
  if (!context) {
    throw new Error("useUnifiedView must be used within UnifiedViewProvider");
  }
  return context;
}