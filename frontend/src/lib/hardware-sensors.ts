import type { HardwareSensor } from "@/lib/api/show";

const CPU_NAME = /coretemp|k10temp|package id|core \d|cpu/i;
const TEMPERATURE = /^([-+]?\d+(?:\.\d+)?)\s*°?C$/;

/** The reading of a temperature in °C; null for another unit and for a sensor that gave none (`N/A`, `FAULT`). */
export function temperature(value: string): number | null {
  const match = TEMPERATURE.exec(value.trim());
  return match ? Number(match[1]) : null;
}

/** How many sensors are past each limit. */
export function countByStatus(sensors: readonly HardwareSensor[]): { critical: number; warning: number } {
  return {
    critical: sensors.filter((sensor) => sensor.status === "critical").length,
    warning: sensors.filter((sensor) => sensor.status === "warning").length,
  };
}

/** The worst status among the sensors. */
export function worstStatus(sensors: readonly HardwareSensor[]): HardwareSensor["status"] {
  const { critical, warning } = countByStatus(sensors);
  if (critical > 0) return "critical";
  return warning > 0 ? "warning" : "ok";
}

export interface SensorTiles {
  /** The CPU temperatures shown as one average; null when there are not at least two of them. */
  cpu: { average: number; status: HardwareSensor["status"]; sensors: HardwareSensor[] } | null;
  /** The sensors with a tile of their own, in the router's order. */
  single: HardwareSensor[];
}

/**
 * The tiles of the card. The average covers the sensors that measure a CPU
 * temperature now, so a CPU fan, a CPU voltage and a sensor without a reading
 * keep their own tile and status.
 */
export function sensorTiles(sensors: readonly HardwareSensor[]): SensorTiles {
  const isCpu = (sensor: HardwareSensor) => CPU_NAME.test(sensor.name) && temperature(sensor.value) !== null;
  const cpu = sensors.filter(isCpu);
  if (cpu.length < 2) return { cpu: null, single: [...sensors] };
  const total = cpu.reduce((sum, sensor) => sum + (temperature(sensor.value) ?? 0), 0);
  return {
    cpu: { average: total / cpu.length, status: worstStatus(cpu), sensors: cpu },
    single: sensors.filter((sensor) => !isCpu(sensor)),
  };
}
