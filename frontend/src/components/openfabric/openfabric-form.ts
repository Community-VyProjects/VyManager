import type { OpenfabricProblemKey } from "@/lib/api/openfabric-save-ops";

export type DomainTab = "general" | "options" | "auth";
export type InterfaceTab = "general" | "timers" | "auth";

const AUTH_KEYS: OpenfabricProblemKey[] = ["passwordRequired", "passwordMask", "domainPasswordRemove"];

/** The domain form tab that holds the field a save check named. */
export function domainProblemTab(key: OpenfabricProblemKey): DomainTab {
  if (AUTH_KEYS.includes(key)) return "auth";
  if (["lspGenIntervalRange", "lspRefreshIntervalRange", "maxLspLifetimeRange", "spfIntervalRange"].includes(key)) {
    return "options";
  }
  return "general";
}

/** The interface form tab that holds the field a save check named. */
export function interfaceProblemTab(key: OpenfabricProblemKey): InterfaceTab {
  if (AUTH_KEYS.includes(key)) return "auth";
  if (["csnpIntervalRange", "helloIntervalRange", "helloMultiplierRange", "psnpIntervalRange"].includes(key)) {
    return "timers";
  }
  return "general";
}
