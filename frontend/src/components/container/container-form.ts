import type { ContainerSection } from "@/lib/api/container-save-ops";
import type { ContainerNetworkConfig, ContainerRanges } from "@/lib/api/container";
import type { AppField, AppNumberField } from "@/lib/apps-catalog";
import { inRange, wholeText, type NumberRange } from "@/lib/validators/number-range";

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

/** The bounds of an app number field: its own, or the served ones of the container leaf it names. */
export function appNumberRange(field: AppNumberField, ranges: ContainerRanges): NumberRange {
  return field.rangeKey ? ranges[field.rangeKey] : field.range;
}

/** The first number field outside its bounds. */
export function appNumberProblem(
  fields: AppField[], values: Record<string, string>, ranges: ContainerRanges,
): AppNumberField | null {
  const resolved = appFieldValues(fields, values);
  const refused = (field: AppField): field is AppNumberField =>
    field.type === "number" && !inRange(resolved[field.name], appNumberRange(field, ranges));
  return fields.find(refused) ?? null;
}

/**
 * The `containers` modal note under a container's port mappings, when it has at least one.
 * Proven on both labs: on a bridge network the published port answers only while a NAT node or a
 * firewall state policy is configured, and a destination NAT rule to the container address works.
 * A macvlan network forwards no published port whatever is configured. With host networking the
 * commit takes the mapping and publishes nothing: the container answers on its own port.
 */
export function publishedPortsNoteKey(
  hostNetworks: boolean, network: Pick<ContainerNetworkConfig, "network_type"> | undefined, ports: number,
): "modal.publishedPortsNote" | "modal.publishedPortsMacvlanNote" | "modal.publishedPortsHostNote" | null {
  if (ports === 0) return null;
  if (hostNetworks) return "modal.publishedPortsHostNote";
  if (network === undefined) return null;
  return network.network_type === "macvlan" ? "modal.publishedPortsMacvlanNote" : "modal.publishedPortsNote";
}
