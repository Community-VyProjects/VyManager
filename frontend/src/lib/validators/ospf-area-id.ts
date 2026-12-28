import { isIPv4Address } from "./ipv4-address";
import { ANY_WHOLE, inRange, type NumberRange } from "./number-range";

/** An OSPF or OSPFv3 area ID as both labs take it: a decimal in the served range or an IPv4 address. A blank passes. */
export function isOspfAreaId(value: string, range: NumberRange | null): boolean {
  // A dotted address is never a whole number and a whole number never an address.
  return inRange(value, range ?? ANY_WHOLE) || isIPv4Address(value);
}
