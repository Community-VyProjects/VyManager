import type { ContainerSection } from "@/lib/api/container-save-ops";
import type { AppField } from "@/lib/apps-catalog";
import { ANY_WHOLE, inRange, wholeText } from "@/lib/validators/number-range";

/** The `containers` modal heading that names each row list in a per-row error. */
export const SECTION_LABEL_KEYS = {
  devices: "modal.deviceMappings",
  environments: "modal.environmentVariables",
  labels: "modal.labels",
  ports: "modal.portMappings",
  sysctl: "modal.sysctlParameters",
  tmpfs: "modal.tmpfsMounts",
  volumes: "modal.volumeMounts",
} as const satisfies Record<ContainerSection, string>;

/** The app wizard's field values as its check and the deploy read them: a number field without padding. */
export function appFieldValues(fields: AppField[], values: Record<string, string>): Record<string, string> {
  const numeric = fields.filter((field) => field.type === "number").map((field) => [field.name, wholeText(values[field.name])]);
  return { ...values, ...Object.fromEntries(numeric) };
}

/** The first number field that does not hold a whole number. The catalog gives a field no bounds. */
export function appNumberProblem(fields: AppField[], values: Record<string, string>): AppField | null {
  const resolved = appFieldValues(fields, values);
  return fields.find((field) => field.type === "number" && !inRange(resolved[field.name], ANY_WHOLE)) ?? null;
}
