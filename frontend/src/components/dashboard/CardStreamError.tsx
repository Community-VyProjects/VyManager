"use client";

import { FormErrorLine } from "@/components/ui/form-error-line";

/** The failed read of a card's channel, between its header and the last readings. Renders nothing without one. */
export function CardStreamError({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <div className="shrink-0 px-6">
      <FormErrorLine message={message} />
    </div>
  );
}
