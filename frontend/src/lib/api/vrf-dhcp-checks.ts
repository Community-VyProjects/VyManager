import {
  clientClassDeleteProblem,
  clientClassProblem,
  clientClassUser,
  type ClientClassIssue,
} from "./dhcp-client-class";
import { failoverProblem } from "./dhcp-server";
import { CISCO_TFTP_MAX, mappingShapeProblem, namedRangeShapeProblem } from "./dhcpv6-server-save-ops";
import type { SchemaCheck, SchemaCheckIssue, SchemaRaw } from "./vrf-schema-save-ops";
import { saveIssue } from "../save-issue";

// The leaves the 1.5 DHCP and DHCPv6 verify wants together, per dialog of the VRF tabs. A leaf it always
// wants is `required` on its field instead.

export const highAvailabilityCheck: SchemaCheck = (read) => {
  const leaf = (name: string) => read("high-availability", name)[0];
  const found = failoverProblem({
    name: leaf("name"),
    remote: leaf("remote"),
    source_address: leaf("source-address"),
    status: leaf("status"),
    certificate: leaf("certificate"),
    ca_certificate: leaf("ca-certificate"),
  });
  if (!found?.field) return found;
  return { ...found, path: ["high-availability", found.field.replace("_", "-")] };
};

/** A mapping with neither an address nor an identifier commits; Kea takes one identifier at most. */
export const staticMappingCheck: SchemaCheck = (read) => {
  const ids = read("mac").length + read("duid").length;
  return ids > 1 || (ids === 0 && read("ip-address").length > 0) ? saveIssue("mappingIdentity") : null;
};

const isDisabled = (stored: SchemaRaw) => ({ disable: Object.hasOwn(stored ?? {}, "disable") });

function clientClassIssue(found: ClientClassIssue | null): SchemaCheckIssue | null {
  if (!found?.field) return found;
  return { ...found, path: ["relay-agent-information", found.field.replace("_", "-")] };
}

export const clientClassCheck: SchemaCheck = (read, siblings) =>
  clientClassIssue(
    clientClassProblem(
      {
        disable: read("disable").length > 0,
        circuit_id: read("relay-agent-information", "circuit-id")[0],
        remote_id: read("relay-agent-information", "remote-id")[0],
      },
      siblings.map(isDisabled),
    ),
  );

/** The named children of a config node. */
function children(node: SchemaRaw, key: string): [string, SchemaRaw][] {
  const found = node?.[key];
  return found && typeof found === "object" ? Object.entries(found as Record<string, SchemaRaw>) : [];
}

/** Why the commit would refuse a delete of the client class, or null; `server` is the stored `dhcp-server` node. */
export function clientClassDeleteCheck(name: string, server: SchemaRaw): SchemaCheckIssue | null {
  const classes = children(server, "client-class").map(([id, stored]) => ({ name: id, ...isDisabled(stored) }));
  const deleted = classes.find((item) => item.name === name);
  if (!deleted) return null;
  const users = children(server, "shared-network-name").flatMap(([, network]) =>
    children(network, "subnet").flatMap(([subnet, stored]) => [
      ...(stored?.["client-class"] === name ? [clientClassUser(subnet)] : []),
      ...children(stored, "range")
        .filter(([, range]) => range?.["client-class"] === name)
        .map(([id]) => clientClassUser(subnet, id)),
    ]),
  );
  return clientClassIssue(clientClassDeleteProblem(deleted, classes.filter((item) => item !== deleted), users));
}

export const rangeV6Check: SchemaCheck = (read) =>
  namedRangeShapeProblem(read("start")[0] ?? "", read("stop")[0] ?? "", read("prefix")[0] ?? "");

export const staticMappingV6Check: SchemaCheck = (read) =>
  mappingShapeProblem(
    read("mac")[0] ?? "", read("duid")[0] ?? "", read("ipv6-address").length + read("ipv6-prefix").length,
  );

export const excludedPrefixCheck: SchemaCheck = (read) =>
  read("excluded-prefix").length > 0 && read("excluded-prefix-length").length === 0 ? saveIssue("excludedPair") : null;

const CISCO_TFTP = ["option", "vendor-option", "cisco", "tftp-server"];

export const subnetTftpCheck: SchemaCheck = (read) =>
  read(...CISCO_TFTP).length > CISCO_TFTP_MAX
    ? { ...saveIssue("tftpMax", { max: CISCO_TFTP_MAX }), path: CISCO_TFTP }
    : null;
