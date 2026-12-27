import type { NumberRange } from "@/lib/validators/number-range";

/**
 * `ipv6 dup-addr-detect-transmits` (0 turns DAD off). The leaf validator takes a u32, but the
 * kernel sysctl is a signed int: 2147483648 and above fail at apply on both labs.
 */
export const DAD_TRANSMITS_RANGE: NumberRange = { min: 0, max: 2147483647 };
