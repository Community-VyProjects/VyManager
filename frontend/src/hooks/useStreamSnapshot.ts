"use client";

import { useState } from "react";

/** The newest payload of a card's channel while it is live; the last one it showed while paused. */
export function useStreamSnapshot<T>(payload: T | null, live: boolean): T | null {
  const [shown, setShown] = useState(payload);
  if (live && payload !== null && payload !== shown) setShown(payload);
  return shown;
}
