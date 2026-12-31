import type { RouterAdvertProblemKey } from "@/lib/api/router-advert-save-ops";

/** The modal's tabs, in the order it shows them. */
export type RouterAdvertTab = "general" | "prefixes" | "dns" | "routes";

/** The modal tab holding the field a save problem names, so a blocked submit can show it. */
export function problemTab(key: RouterAdvertProblemKey): RouterAdvertTab {
  if (key.startsWith("nameServer") || key.startsWith("dnssl")) return "dns";
  if (key.startsWith("prefix") || key.startsWith("baseInterface")) return "prefixes";
  if (key.startsWith("route") || key.startsWith("nat64")) return "routes";
  return "general";
}
