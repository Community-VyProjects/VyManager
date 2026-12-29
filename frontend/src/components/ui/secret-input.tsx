import * as React from "react";

import { Input } from "@/components/ui/input";
import { isSecretMask } from "@/lib/save-ops";

/**
 * The input of a secret the router stores. The browser does not fill in a saved login, and focus selects a
 * loaded mask whole, so typing or pasting replaces it. `type` is "text" only while the user shows the value.
 */
export function SecretInput({ type = "password", onFocus, ...props }: React.ComponentProps<"input">) {
  return (
    <Input
      autoComplete="new-password"
      {...props}
      type={type}
      onFocus={(e) => {
        if (isSecretMask(e.target.value)) e.target.select();
        onFocus?.(e);
      }}
    />
  );
}
