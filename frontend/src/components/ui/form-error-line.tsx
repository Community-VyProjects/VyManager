"use client";

import { AlertCircle } from "lucide-react";

/** A save check or device error under a form, kept with its line breaks. Renders nothing without a message. */
export function FormErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
      <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
      <p className="text-sm text-destructive whitespace-pre-wrap">{message}</p>
    </div>
  );
}
