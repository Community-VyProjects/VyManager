"use client";

import { AlertCircle } from "lucide-react";

/**
 * A save check or device error, kept with its line breaks and read out by a screen reader when it
 * appears. Renders nothing without a message. A long device error scrolls in the box, so it never
 * pushes a dialog's buttons out of reach.
 */
export function FormErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex max-h-60 shrink-0 items-start gap-2 overflow-y-auto rounded-lg bg-destructive/10 border border-destructive/20 p-3"
    >
      <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
      <p className="min-w-0 text-sm text-destructive whitespace-pre-wrap wrap-anywhere">{message}</p>
    </div>
  );
}
