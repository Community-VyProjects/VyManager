/**
 * The lab `parameters ipv6 flowlabel` value regex (both versions, every interface type that has
 * the leaf): optional `0x`, an optional `0`, then one to five hex digits. `inherit` is the
 * regex's other branch. Whether a value also applies is a per-type rule: VXLAN and a tunnel
 * commit every value `isFlowlabel` takes, GENEVE fails at apply on unprefixed hex and `inherit`.
 */
export const FLOWLABEL_RE = /^(0x)?0?[0-9A-Fa-f]{1,5}$/;

/** The largest flow label (20 bits). */
export const FLOWLABEL_MAX = 0xfffff;

/** The hex bounds the save messages and placeholders name. */
export const FLOWLABEL_BOUNDS = { min: "0x0", max: `0x${FLOWLABEL_MAX.toString(16)}` };

/** The flow label keyword: copy the label from the inner packet. */
export const FLOWLABEL_INHERIT = "inherit";

/** A value the lab `flowlabel` validator takes: one of the served keywords, or `FLOWLABEL_RE`. */
export function isFlowlabel(value: string, keywords: readonly string[]): boolean {
  return keywords.includes(value) || FLOWLABEL_RE.test(value);
}
