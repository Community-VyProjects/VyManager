const UNITS = ["bps", "Kbps", "Mbps", "Gbps", "Tbps"];

/** A rate in bits per second with three digits, e.g. 1_500_000 -> "1.50 Mbps"; a dash for one not measured yet. */
export function formatBitRate(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "—";
  if (!isFinite(bps) || bps <= 0) return "0 bps";
  let value = bps;
  let unit = 0;
  // Rounded first, so that 999.6 is one of the next unit and never "1000".
  while (Math.round(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toPrecision(3)} ${UNITS[unit]}`;
}
