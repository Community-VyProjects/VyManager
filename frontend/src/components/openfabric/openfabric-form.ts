import type { OpenfabricFormProblemKey } from "@/lib/api/openfabric-save-ops";

export type DomainTab = "general" | "options" | "auth";
export type InterfaceTab = "general" | "timers" | "auth";

const AUTH_KEYS: OpenfabricFormProblemKey[] = ["passwordRequired", "secretIsMask", "secretContainsMask", "domainPasswordRemove"];

/** The domain form tab that holds the field a save check named. */
export function domainProblemTab(key: OpenfabricFormProblemKey): DomainTab {
  if (AUTH_KEYS.includes(key)) return "auth";
  if (["lspGenIntervalRange", "lspRefreshIntervalRange", "maxLspLifetimeRange", "spfIntervalRange"].includes(key)) {
    return "options";
  }
  return "general";
}

/** The interface form tab that holds the field a save check named. */
export function interfaceProblemTab(key: OpenfabricFormProblemKey): InterfaceTab {
  if (AUTH_KEYS.includes(key)) return "auth";
  if (["csnpIntervalRange", "helloIntervalRange", "helloMultiplierRange", "psnpIntervalRange"].includes(key)) {
    return "timers";
  }
  return "general";
}
