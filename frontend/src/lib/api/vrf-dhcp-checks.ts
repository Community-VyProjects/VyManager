import { failoverProblem } from "./dhcp-server";
import { CISCO_TFTP_MAX, mappingShapeProblem, namedRangeShapeProblem, type DHCPv6Problem } from "./dhcpv6-server-save-ops";
import type { SchemaCheck, SchemaCheckIssue, SchemaProblemKey } from "./vrf-schema-save-ops";
import { saveIssue } from "../save-issue";

// The leaves the 1.5 DHCP and DHCPv6 verify wants together, per dialog of the VRF tabs. A leaf it always
// wants is `required` on its field instead.

const shapeIssue = (found: DHCPv6Problem<Exclude<SchemaProblemKey, "certificatePair">> | null): SchemaCheckIssue | null =>
  found && saveIssue(found.key, found.values);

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

export const rangeV6Check: SchemaCheck = (read) =>
  shapeIssue(namedRangeShapeProblem(read("start")[0] ?? "", read("stop")[0] ?? "", read("prefix")[0] ?? ""));

export const staticMappingV6Check: SchemaCheck = (read) =>
  shapeIssue(mappingShapeProblem(
    read("mac")[0] ?? "", read("duid")[0] ?? "", read("ipv6-address").length + read("ipv6-prefix").length,
  ));

export const excludedPrefixCheck: SchemaCheck = (read) =>
  read("excluded-prefix").length > 0 && read("excluded-prefix-length").length === 0 ? saveIssue("excludedPair") : null;

const CISCO_TFTP = ["option", "vendor-option", "cisco", "tftp-server"];

export const subnetTftpCheck: SchemaCheck = (read) =>
  read(...CISCO_TFTP).length > CISCO_TFTP_MAX
    ? { ...saveIssue("tftpMax", { max: CISCO_TFTP_MAX }), path: CISCO_TFTP }
    : null;
