import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Determine interface type based on naming conventions.
 */
export function getInterfaceType(interfaceName: string): string {
  if (interfaceName.startsWith("eth")) {
    // Check for VLAN subinterfaces (eth0.10, eth1.20, etc.)
    if (/\.(\d+)$/.test(interfaceName)) {
      return "VLAN (Subinterface)";
    }
    return "Physical (Ethernet)";
  } else if (interfaceName.startsWith("wlan")) {
    return "Wireless";
  } else if (interfaceName === "lo") {
    return "Loopback";
  } else if (interfaceName.startsWith("wg")) {
    return "VPN (WireGuard)";
  } else if (
    interfaceName.startsWith("vtun") ||
    interfaceName.startsWith("vti")
  ) {
    return "VPN (Virtual Tunnel)";
  } else if (interfaceName.startsWith("tun")) {
    return "VPN (Tunnel)";
  } else if (interfaceName.startsWith("vlan")) {
    return "VLAN (Virtual)";
  } else if (interfaceName.startsWith("br")) {
    return "Bridge";
  } else if (interfaceName.startsWith("pppoe")) {
    return "PPPoE";
  } else if (interfaceName.startsWith("bond")) {
    return "Bonding";
  } else if (interfaceName.startsWith("dummy")) {
    return "Dummy";
  } else if (interfaceName.startsWith("gre")) {
    return "GRE Tunnel";
  } else if (interfaceName.startsWith("ipip")) {
    return "IPIP Tunnel";
  } else if (interfaceName.startsWith("sit")) {
    return "SIT Tunnel";
  } else {
    return "Other";
  }
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];

/** A byte count in the largest unit that fits, 1024 to a unit: 1536 is "1.5 KB". */
export const formatBytes = (bytes: number) => {
  const rounded = (value: number) => Math.round(value * 100) / 100;
  let value = bytes;
  let unit = 0;
  // Compared after rounding, so one byte short of a megabyte is "1 MB" and not "1024 KB".
  while (rounded(value) >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${rounded(value)} ${BYTE_UNITS[unit]}`;
};

export const formatNumber = (num: number) => {
  return num.toLocaleString();
};
