import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NEW_CLIENT,
  NO_OPENVPN_DRAFTS,
  OPENVPN_PROBLEM_TAB,
  applyOpenvpnPatch,
  isExportRemoteHost,
  openvpnCreateOps,
  openvpnDefault,
  openvpnDeleteOps,
  openvpnDraftPatch,
  openvpnForm,
  openvpnLimit,
  openvpnListKey,
  openvpnProblem,
  openvpnProblems,
  openvpnRange,
  openvpnRowAdd,
  openvpnRowPatch,
  openvpnRowRemove,
  openvpnSecurityKind,
  openvpnShows,
  openvpnSupports,
  openvpnUpdateOps,
  openvpnValues,
  type OpenvpnForm,
  type OpenvpnProblemKey,
  type OpenvpnSaveContext,
} from "./openvpn-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import {
  openvpnService,
  type OpenvpnBatchOperation,
  type OpenvpnCapabilities,
  type OpenvpnInterface,
  type OpenvpnIpConfig,
  type OpenvpnIpv6Config,
  type OpenvpnServer,
  type OpenvpnTls,
} from "./openvpn";
import { apiClient } from "./client";
import { firstFreeName } from "../free-name";
import { MASKED_SECRET } from "../save-ops";

// The capabilities both labs answer with (GET /vyos/openvpn/capabilities).
const CAPS14: OpenvpnCapabilities = {
  "version": "1.4.3",
  "features": {
    "description": {
      "supported": true,
      "description": "Interface description"
    },
    "disable": {
      "supported": true,
      "description": "Administratively disable interface"
    },
    "device_type": {
      "supported": true,
      "description": "Device type: tun (layer 3) or tap (layer 2)"
    },
    "mode": {
      "supported": true,
      "description": "Mode: site-to-site, client, or server"
    },
    "protocol": {
      "supported": true,
      "description": "Protocol: udp, tcp-passive, tcp-active"
    },
    "vrf": {
      "supported": true,
      "description": "VRF instance assignment"
    },
    "ip_version": {
      "supported": false,
      "description": "IP protocol version the tunnel uses"
    },
    "authentication": {
      "supported": true,
      "description": "Username / password for client mode"
    },
    "local_address": {
      "supported": true,
      "description": "Local tunnel address (with optional subnet-mask)"
    },
    "local_host": {
      "supported": true,
      "description": "Local IP to bind to"
    },
    "local_port": {
      "supported": true,
      "description": "Local UDP/TCP port"
    },
    "remote_address": {
      "supported": true,
      "description": "Remote tunnel address"
    },
    "remote_host": {
      "supported": true,
      "description": "Remote host(s) to connect to"
    },
    "remote_port": {
      "supported": true,
      "description": "Remote UDP/TCP port"
    },
    "keep_alive": {
      "supported": true,
      "description": "Keep-alive interval/failure-count"
    },
    "encryption_cipher": {
      "supported": true,
      "description": "Standard data encryption cipher"
    },
    "encryption_ncp_ciphers": {
      "supported": true,
      "description": "Cipher negotiation list (ncp-ciphers)"
    },
    "encryption_data_ciphers": {
      "supported": false,
      "description": "Cipher negotiation list (data-ciphers)"
    },
    "encryption_data_ciphers_fallback": {
      "supported": false,
      "description": "Fallback cipher for site-to-site tunnels"
    },
    "hash": {
      "supported": true,
      "description": "Hash algorithm: md5, sha1, sha256, sha384, sha512"
    },
    "tls": {
      "supported": true,
      "description": "TLS (CA, certificate, dh-params, role, peer-fingerprint, ...)"
    },
    "shared_secret_key": {
      "supported": true,
      "description": "Shared secret key reference"
    },
    "openvpn_options": {
      "supported": true,
      "description": "Additional raw OpenVPN options"
    },
    "persistent_tunnel": {
      "supported": true,
      "description": "Keep TUN/TAP open across client restarts"
    },
    "use_lzo_compression": {
      "supported": true,
      "description": "Enable LZO compression"
    },
    "redirect": {
      "supported": true,
      "description": "Redirect incoming packets to destination interface"
    },
    "replace_default_route": {
      "supported": true,
      "description": "Replace default route via this tunnel"
    },
    "offload_dco": {
      "supported": true,
      "description": "Enable Data Channel Offload (DCO)"
    },
    "server": {
      "supported": true,
      "description": "Server mode configuration"
    },
    "server_bridge": {
      "supported": true,
      "description": "Server bridge (tap) settings"
    },
    "server_client_ip_pool": {
      "supported": true,
      "description": "IPv4 client address pool"
    },
    "server_client_ipv6_pool": {
      "supported": true,
      "description": "IPv6 client address pool"
    },
    "server_clients": {
      "supported": true,
      "description": "Per-client static config (ip, push-route, subnet)"
    },
    "server_mfa_totp": {
      "supported": true,
      "description": "TOTP multi-factor auth for server"
    },
    "server_push_route": {
      "supported": true,
      "description": "Routes pushed to all clients"
    },
    "ip_settings": {
      "supported": true,
      "description": "IPv4 settings (ARP, forwarding, source-validation, ...)"
    },
    "ipv6_settings": {
      "supported": true,
      "description": "IPv6 settings (DAD, forwarding, autoconf, ...)"
    },
    "ipv6_address_interface_identifier": {
      "supported": false,
      "description": "Manual SLAAC interface identifier"
    },
    "mirror": {
      "supported": true,
      "description": "Mirror ingress/egress traffic"
    }
  },
  "values": {
    "device_type": [
      "tun",
      "tap"
    ],
    "mode": [
      "site-to-site",
      "client",
      "server"
    ],
    "protocol": [
      "udp",
      "tcp-passive",
      "tcp-active"
    ],
    "ip_version": [],
    "cipher": [
      "none",
      "des",
      "3des",
      "bf128",
      "bf256",
      "aes128",
      "aes128gcm",
      "aes192",
      "aes192gcm",
      "aes256",
      "aes256gcm"
    ],
    "ncp_cipher": [
      "none",
      "des",
      "3des",
      "aes128",
      "aes128gcm",
      "aes192",
      "aes192gcm",
      "aes256",
      "aes256gcm"
    ],
    "data_cipher": [],
    "data_cipher_fallback": [],
    "hash": [
      "md5",
      "sha1",
      "sha256",
      "sha384",
      "sha512"
    ],
    "tls_role": [
      "active",
      "passive"
    ],
    "tls_version_min": [
      "1.0",
      "1.1",
      "1.2",
      "1.3"
    ],
    "server_topology": [
      "net30",
      "point-to-point",
      "subnet"
    ],
    "mfa_totp_challenge": [
      "disable",
      "enable"
    ],
    "source_validation": [
      "strict",
      "loose",
      "disable"
    ],
    "accept_dad": [
      "0",
      "1",
      "2"
    ],
    "adjust_mss_keywords": [
      "clamp-mss-to-pmtu"
    ]
  },
  "defaults": {
    "device_type": "tun",
    "protocol": "udp",
    "keep_alive_interval": "10",
    "keep_alive_failure_count": "60",
    "server_mfa_totp_challenge": "enable",
    "server_mfa_totp_digits": "6",
    "server_mfa_totp_drift": "0",
    "server_mfa_totp_slop": "180",
    "server_mfa_totp_step": "30",
    "server_push_route_metric": "0",
    "ip_arp_cache_timeout": "30",
    "ipv6_accept_dad": "1",
    "ipv6_base_reachable_time": "30",
    "ipv6_dup_addr_detect_transmits": "1",
    "server_topology": "net30"
  },
  "limits": {
    "authentication_username": 128,
    "authentication_password": 128
  },
  "ranges": {
    "local_port": {
      "min": 1,
      "max": 65535
    },
    "remote_port": {
      "min": 1,
      "max": 65535
    },
    "keep_alive_interval": {
      "min": 0,
      "max": 600
    },
    "keep_alive_failure_count": {
      "min": 0,
      "max": 1000
    },
    "server_max_connections": {
      "min": 1,
      "max": 4096
    },
    "server_mfa_totp_digits": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_drift": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_slop": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_step": {
      "min": 1,
      "max": 65535
    },
    "server_push_route_metric": {
      "min": 0,
      "max": 4294967295
    },
    "adjust_mss": {
      "min": 536,
      "max": 65534
    },
    "arp_cache_timeout": {
      "min": 1,
      "max": 86400
    },
    "base_reachable_time": {
      "min": 1,
      "max": 86400
    },
    "dup_addr_detect_transmits": {
      "min": 0,
      "max": 2147483647
    }
  }
};
const CAPS15: OpenvpnCapabilities = {
  "version": "2026.09.23-0027-rolling",
  "features": {
    "description": {
      "supported": true,
      "description": "Interface description"
    },
    "disable": {
      "supported": true,
      "description": "Administratively disable interface"
    },
    "device_type": {
      "supported": true,
      "description": "Device type: tun (layer 3) or tap (layer 2)"
    },
    "mode": {
      "supported": true,
      "description": "Mode: site-to-site, client, or server"
    },
    "protocol": {
      "supported": true,
      "description": "Protocol: udp, tcp-passive, tcp-active"
    },
    "vrf": {
      "supported": true,
      "description": "VRF instance assignment"
    },
    "ip_version": {
      "supported": true,
      "description": "IP protocol version the tunnel uses"
    },
    "authentication": {
      "supported": true,
      "description": "Username / password for client mode"
    },
    "local_address": {
      "supported": true,
      "description": "Local tunnel address (with optional subnet-mask)"
    },
    "local_host": {
      "supported": true,
      "description": "Local IP to bind to"
    },
    "local_port": {
      "supported": true,
      "description": "Local UDP/TCP port"
    },
    "remote_address": {
      "supported": true,
      "description": "Remote tunnel address"
    },
    "remote_host": {
      "supported": true,
      "description": "Remote host(s) to connect to"
    },
    "remote_port": {
      "supported": true,
      "description": "Remote UDP/TCP port"
    },
    "keep_alive": {
      "supported": true,
      "description": "Keep-alive interval/failure-count"
    },
    "encryption_cipher": {
      "supported": true,
      "description": "Standard data encryption cipher"
    },
    "encryption_ncp_ciphers": {
      "supported": false,
      "description": "Cipher negotiation list (ncp-ciphers)"
    },
    "encryption_data_ciphers": {
      "supported": true,
      "description": "Cipher negotiation list (data-ciphers)"
    },
    "encryption_data_ciphers_fallback": {
      "supported": true,
      "description": "Fallback cipher for site-to-site tunnels"
    },
    "hash": {
      "supported": true,
      "description": "Hash algorithm: md5, sha1, sha256, sha384, sha512"
    },
    "tls": {
      "supported": true,
      "description": "TLS (CA, certificate, dh-params, role, peer-fingerprint, ...)"
    },
    "shared_secret_key": {
      "supported": true,
      "description": "Shared secret key reference"
    },
    "openvpn_options": {
      "supported": true,
      "description": "Additional raw OpenVPN options"
    },
    "persistent_tunnel": {
      "supported": true,
      "description": "Keep TUN/TAP open across client restarts"
    },
    "use_lzo_compression": {
      "supported": true,
      "description": "Enable LZO compression"
    },
    "redirect": {
      "supported": true,
      "description": "Redirect incoming packets to destination interface"
    },
    "replace_default_route": {
      "supported": true,
      "description": "Replace default route via this tunnel"
    },
    "offload_dco": {
      "supported": true,
      "description": "Enable Data Channel Offload (DCO)"
    },
    "server": {
      "supported": true,
      "description": "Server mode configuration"
    },
    "server_bridge": {
      "supported": true,
      "description": "Server bridge (tap) settings"
    },
    "server_client_ip_pool": {
      "supported": true,
      "description": "IPv4 client address pool"
    },
    "server_client_ipv6_pool": {
      "supported": true,
      "description": "IPv6 client address pool"
    },
    "server_clients": {
      "supported": true,
      "description": "Per-client static config (ip, push-route, subnet)"
    },
    "server_mfa_totp": {
      "supported": true,
      "description": "TOTP multi-factor auth for server"
    },
    "server_push_route": {
      "supported": true,
      "description": "Routes pushed to all clients"
    },
    "ip_settings": {
      "supported": true,
      "description": "IPv4 settings (ARP, forwarding, source-validation, ...)"
    },
    "ipv6_settings": {
      "supported": true,
      "description": "IPv6 settings (DAD, forwarding, autoconf, ...)"
    },
    "ipv6_address_interface_identifier": {
      "supported": true,
      "description": "Manual SLAAC interface identifier"
    },
    "mirror": {
      "supported": true,
      "description": "Mirror ingress/egress traffic"
    }
  },
  "values": {
    "device_type": [
      "tun",
      "tap"
    ],
    "mode": [
      "site-to-site",
      "client",
      "server"
    ],
    "protocol": [
      "udp",
      "tcp-passive",
      "tcp-active"
    ],
    "ip_version": [
      "auto",
      "ipv4",
      "ipv6",
      "dual-stack"
    ],
    "cipher": [
      "none",
      "3des",
      "aes128",
      "aes128gcm",
      "aes192",
      "aes192gcm",
      "aes256",
      "aes256gcm"
    ],
    "ncp_cipher": [],
    "data_cipher": [
      "none",
      "3des",
      "aes128",
      "aes128gcm",
      "aes192",
      "aes192gcm",
      "aes256",
      "aes256gcm"
    ],
    "data_cipher_fallback": [
      "none",
      "3des",
      "aes128",
      "aes128gcm",
      "aes192",
      "aes192gcm",
      "aes256",
      "aes256gcm"
    ],
    "hash": [
      "md5",
      "sha1",
      "sha256",
      "sha384",
      "sha512"
    ],
    "tls_role": [
      "active",
      "passive"
    ],
    "tls_version_min": [
      "1.0",
      "1.1",
      "1.2",
      "1.3"
    ],
    "server_topology": [
      "subnet",
      "point-to-point",
      "net30"
    ],
    "mfa_totp_challenge": [
      "disable",
      "enable"
    ],
    "source_validation": [
      "strict",
      "loose",
      "disable"
    ],
    "accept_dad": [
      "0",
      "1",
      "2"
    ],
    "adjust_mss_keywords": [
      "clamp-mss-to-pmtu"
    ]
  },
  "defaults": {
    "device_type": "tun",
    "protocol": "udp",
    "keep_alive_interval": "10",
    "keep_alive_failure_count": "60",
    "server_mfa_totp_challenge": "enable",
    "server_mfa_totp_digits": "6",
    "server_mfa_totp_drift": "0",
    "server_mfa_totp_slop": "180",
    "server_mfa_totp_step": "30",
    "server_push_route_metric": "0",
    "ip_arp_cache_timeout": "30",
    "ipv6_accept_dad": "1",
    "ipv6_base_reachable_time": "30",
    "ipv6_dup_addr_detect_transmits": "1",
    "server_topology": "subnet",
    "ip_version": "auto"
  },
  "limits": {
    "authentication_username": 128,
    "authentication_password": 512
  },
  "ranges": {
    "local_port": {
      "min": 1,
      "max": 65535
    },
    "remote_port": {
      "min": 1,
      "max": 65535
    },
    "keep_alive_interval": {
      "min": 0,
      "max": 600
    },
    "keep_alive_failure_count": {
      "min": 0,
      "max": 1000
    },
    "server_max_connections": {
      "min": 1,
      "max": 4096
    },
    "server_mfa_totp_digits": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_drift": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_slop": {
      "min": 1,
      "max": 65535
    },
    "server_mfa_totp_step": {
      "min": 1,
      "max": 65535
    },
    "server_push_route_metric": {
      "min": 0,
      "max": 4294967295
    },
    "adjust_mss": {
      "min": 536,
      "max": 65534
    },
    "arp_cache_timeout": {
      "min": 1,
      "max": 86400
    },
    "base_reachable_time": {
      "min": 1,
      "max": 86400
    },
    "dup_addr_detect_transmits": {
      "min": 0,
      "max": 2147483647
    }
  }
};
const BOTH = [CAPS14, CAPS15] as const;

/** The dialog's tabs, split into sibling files. */
const FIELD_FILES = [
  "OpenvpnFieldControls.tsx",
  "OpenvpnBasicFields.tsx",
  "OpenvpnNetworkFields.tsx",
  "OpenvpnSecurityFields.tsx",
  "OpenvpnServerFields.tsx",
  "OpenvpnIpFields.tsx",
];

/** The placeholders each problem message takes (a key not listed takes none). */
const PROBLEM_PLACEHOLDERS: Partial<Record<OpenvpnProblemKey, string[]>> = {
  nameExists: ["name"],
  protocolForbidden: ["protocol", "mode"],
  localAddressBlank: ["row"],
  localAddressDuplicate: ["address"],
  localAddressMaskRequired: ["address"],
  localRemoteSame: ["address"],
  localPortRange: ["min", "max"],
  remotePortRange: ["min", "max"],
  keepAliveIntervalRange: ["min", "max"],
  keepAliveFailureCountRange: ["min", "max"],
  gcmWithSharedSecret: ["cipher"],
  fingerprintInvalid: ["value"],
  usernameTooLong: ["max"],
  passwordTooLong: ["max"],
  serverSubnetTooSmall: ["subnet", "prefix"],
  maxConnectionsRange: ["min", "max"],
  pushRouteBlank: ["row"],
  pushRouteDuplicate: ["route"],
  pushRouteMetricRange: ["route", "min", "max"],
  clientNameBlank: ["row"],
  clientNameDuplicate: ["name"],
  clientNameColon: ["name"],
  mfaDigitsRange: ["min", "max"],
  mfaDriftRange: ["min", "max"],
  mfaSlopRange: ["min", "max"],
  mfaStepRange: ["min", "max"],
  arpCacheTimeoutRange: ["min", "max"],
  baseReachableTimeRange: ["min", "max"],
  dupAddrDetectTransmitsRange: ["min", "max"],
  eui64Invalid: ["value"],
};

/** The ops the other version answers with a 400. */
const OPS_1_4_ONLY = ["set_encryption_ncp_cipher", "delete_encryption_ncp_cipher", "delete_encryption_ncp_ciphers"];
const OPS_1_5_ONLY = [
  "set_encryption_data_cipher",
  "delete_encryption_data_cipher",
  "delete_encryption_data_ciphers",
  "set_encryption_data_ciphers_fallback",
  "delete_encryption_data_ciphers_fallback",
  "set_ipv6_address_interface_identifier",
  "delete_ipv6_address_interface_identifier",
  "set_ip_version",
  "delete_ip_version",
];

const FP1 = "A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3:B4:B5:B6:B7:B8:B9:BA:BB:BC:BD:BE:BF";
const FP2 = "10:11:12:13:14:15:16:17:18:19:1a:1b:1c:1d:1e:1f:20:21:22:23:24:25:26:27:28:29:2a:2b:2c:2d:2e:2f";

const NO_TLS: OpenvpnTls = {
  auth_key: null,
  ca_certificates: [],
  certificate: null,
  crypt_key: null,
  dh_params: null,
  peer_fingerprints: [],
  role: null,
  tls_version_min: null,
};

const NO_SERVER: OpenvpnServer = {
  subnet: [],
  topology: null,
  domain_name: null,
  max_connections: null,
  name_server: [],
  reject_unconfigured_clients: false,
  push_route: [],
  bridge: null,
  client_ip_pool: null,
  client_ipv6_pool: null,
  clients: [],
  mfa_totp: null,
};

/** The `ip` and `ipv6` sections of an interface that holds neither node. */
const NO_IP: OpenvpnIpConfig = {
  adjust_mss: null,
  arp_cache_timeout: null,
  disable_arp_filter: false,
  disable_forwarding: false,
  enable_arp_accept: false,
  enable_arp_announce: false,
  enable_arp_ignore: false,
  enable_directed_broadcast: false,
  enable_proxy_arp: false,
  proxy_arp_pvlan: false,
  source_validation: null,
};

const NO_IPV6: OpenvpnIpv6Config = {
  accept_dad: null,
  address_autoconf: false,
  address_eui64: [],
  address_no_default_link_local: false,
  address_interface_identifier: null,
  adjust_mss: null,
  base_reachable_time: null,
  disable_forwarding: false,
  dup_addr_detect_transmits: null,
  source_validation: null,
};

/** An interface with nothing but its name. */
function bare(patch: Partial<OpenvpnInterface> = {}): OpenvpnInterface {
  return {
    name: "vtun0",
    type: "openvpn",
    description: null,
    disabled: false,
    device_type: null,
    mode: null,
    protocol: null,
    vrf: null,
    ip_version: null,
    persistent_tunnel: false,
    use_lzo_compression: false,
    redirect: null,
    replace_default_route: null,
    offload_dco: false,
    openvpn_options: [],
    authentication: null,
    local_addresses: [],
    local_host: null,
    local_port: null,
    remote_address: [],
    remote_host: [],
    remote_port: null,
    keep_alive: null,
    shared_secret_key: null,
    encryption: null,
    hash: null,
    tls: null,
    server: null,
    ip: NO_IP,
    ipv6: NO_IPV6,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    ...patch,
  };
}

// One stored interface per mode and security kind, each a state both labs commit.
const client = (patch: Partial<OpenvpnInterface> = {}) =>
  bare({ mode: "client", remote_host: ["vpn.example.com"], tls: { ...NO_TLS, ca_certificates: ["T-ca"] }, ...patch });

const server = (patch: Partial<OpenvpnInterface> = {}, serverPatch: Partial<OpenvpnServer> = {}) =>
  bare({
    mode: "server",
    tls: { ...NO_TLS, ca_certificates: ["T-ca"], certificate: "T-srv" },
    server: { ...NO_SERVER, subnet: ["10.8.0.0/24"], ...serverPatch },
    ...patch,
  });

/** Site-to-site with a shared secret; 1.5 needs a cipher (or a fallback) beside it. */
const s2sPsk = (caps: OpenvpnCapabilities, patch: Partial<OpenvpnInterface> = {}) =>
  bare({
    mode: "site-to-site",
    local_addresses: [{ address: "10.255.0.1", subnet_mask: null }],
    remote_address: ["10.255.0.2"],
    shared_secret_key: "T-psk",
    encryption: caps === CAPS15 ? { cipher: "aes256", ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: null } : null,
    ...patch,
  });

/** Site-to-site with TLS; 1.5 refuses a cipher there and needs the fallback. */
const s2sTls = (caps: OpenvpnCapabilities, patch: Partial<OpenvpnInterface> = {}) =>
  bare({
    mode: "site-to-site",
    local_addresses: [{ address: "10.255.0.1", subnet_mask: null }],
    remote_address: ["10.255.0.2"],
    tls: { ...NO_TLS, ca_certificates: ["T-ca"], certificate: "T-srv", role: "passive" },
    encryption: caps === CAPS15 ? { cipher: null, ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: "aes256" } : null,
    ...patch,
  });

/** The loaded form with one change. */
function edit(loaded: OpenvpnInterface, change: (f: OpenvpnForm) => void): OpenvpnForm {
  const f = openvpnForm(loaded);
  change(f);
  return f;
}

/** A new form with one change. */
function newForm(change: (f: OpenvpnForm) => void): OpenvpnForm {
  const f = openvpnForm(null, []);
  change(f);
  return f;
}

/**
 * The ops of a save the screen would send: the form must pass the save check
 * first. Every ops assertion that is not itself a save-check test goes through
 * here, so none is made on a save the dialog refuses.
 */
function saved(loaded: OpenvpnInterface | null, form: OpenvpnForm, caps: OpenvpnCapabilities, label = "") {
  assert.equal(openvpnProblem(loaded, form, caps), null, label);
  return loaded ? openvpnUpdateOps(loaded, form, caps) : openvpnCreateOps(form, caps);
}

/** The ops of an edit. */
function update(loaded: OpenvpnInterface, caps: OpenvpnCapabilities, change: (f: OpenvpnForm) => void) {
  return saved(loaded, edit(loaded, change), caps);
}

/** The ops of a create. */
function create(caps: OpenvpnCapabilities, change: (f: OpenvpnForm) => void) {
  return saved(null, newForm(change), caps);
}

const names = (ops: OpenvpnBatchOperation[]) => ops.map((o) => o.op);

function key(
  loaded: OpenvpnInterface | null,
  caps: OpenvpnCapabilities | null,
  change: (f: OpenvpnForm) => void,
  ctx?: OpenvpnSaveContext,
): OpenvpnProblemKey | undefined {
  const form = loaded ? edit(loaded, change) : newForm(change);
  return openvpnProblem(loaded, form, caps, ctx)?.key;
}

const asClient = (f: OpenvpnForm) => {
  f.mode = "client";
  f.remote_host = ["vpn.example.com"];
  f.tls_ca_certificates = ["T-ca"];
};

const asServer = (f: OpenvpnForm) => {
  f.mode = "server";
  f.server_subnets = ["10.8.0.0/24"];
  f.tls_ca_certificates = ["T-ca"];
  f.tls_certificate = "T-srv";
};

describe("capability helpers", () => {
  it("reads flags, lists, defaults, limits and ranges, and nothing without capabilities", () => {
    assert.equal(openvpnSupports(CAPS14, "encryption_ncp_ciphers"), true);
    assert.equal(openvpnSupports(CAPS15, "encryption_ncp_ciphers"), false);
    for (const flag of ["encryption_data_ciphers", "encryption_data_ciphers_fallback", "ipv6_address_interface_identifier", "ip_version"] as const) {
      assert.equal(openvpnSupports(CAPS14, flag), false, flag);
      assert.equal(openvpnSupports(CAPS15, flag), true, flag);
      assert.equal(openvpnSupports(null, flag), false, flag);
    }
    assert.equal(openvpnValues(CAPS14, "cipher").includes("bf128"), true);
    assert.equal(openvpnValues(CAPS15, "cipher").includes("bf128"), false);
    assert.deepEqual(openvpnValues(null, "cipher"), []);
    assert.equal(openvpnDefault(CAPS14, "server_topology"), "net30");
    assert.equal(openvpnDefault(CAPS15, "server_topology"), "subnet");
    assert.equal(openvpnDefault(CAPS14, "ip_version"), "");
    assert.equal(openvpnDefault(null, "device_type"), "");
    assert.equal(openvpnLimit(CAPS14, "authentication_password"), 128);
    assert.equal(openvpnLimit(CAPS15, "authentication_password"), 512);
    assert.equal(openvpnLimit(null, "authentication_password"), null);
    assert.deepEqual(openvpnRange(CAPS15, "server_max_connections"), { min: 1, max: 4096 });
    assert.equal(openvpnRange(null, "local_port"), null);
  });

  it("shows each control only in the mode, kind and device it is valid for", () => {
    const shows = (f: Partial<OpenvpnForm>, caps: OpenvpnCapabilities | null) =>
      openvpnShows({ mode: "", security: "tls", device_type: "", tls_key_mode: "", ...f }, caps);
    const on = (flags: ReturnType<typeof shows>) => Object.entries(flags).filter(([, v]) => v).map(([k]) => k);
    assert.deepEqual(on(shows({}, CAPS14)), []);
    assert.deepEqual(on(shows({ mode: "client" }, CAPS14)), ["tls", "cipher", "ncpCiphers", "remoteEndpoint", "authentication"]);
    assert.deepEqual(on(shows({ mode: "client", tls_key_mode: "auth" }, CAPS15)), [
      "tls", "tlsRole", "dataCiphers", "ipVersion", "remoteEndpoint", "authentication", "interfaceIdentifier",
    ]);
    assert.deepEqual(on(shows({ mode: "server" }, CAPS14)), ["tls", "dhParams", "cipher", "ncpCiphers", "localEndpoint", "server"]);
    assert.deepEqual(on(shows({ mode: "server", device_type: "tap" }, CAPS15)), [
      "tls", "dhParams", "dataCiphers", "ipVersion", "localEndpoint", "server", "bridge", "interfaceIdentifier",
    ]);
    assert.deepEqual(on(shows({ mode: "site-to-site", security: "psk" }, CAPS15)), [
      "security", "sharedSecret", "cipher", "dataCiphersFallback", "ipVersion", "tunnelAddresses", "localEndpoint",
      "remoteEndpoint", "authentication", "interfaceIdentifier",
    ]);
    assert.deepEqual(on(shows({ mode: "site-to-site" }, CAPS15)), [
      "security", "tls", "dhParams", "tlsRole", "dataCiphersFallback", "ipVersion", "tunnelAddresses", "localEndpoint",
      "remoteEndpoint", "authentication", "interfaceIdentifier",
    ]);
    assert.deepEqual(on(shows({ mode: "site-to-site" }, CAPS14)), [
      "security", "tls", "dhParams", "tlsRole", "cipher", "tunnelAddresses", "localEndpoint", "remoteEndpoint", "authentication",
    ]);
    // Without capabilities no version-only control shows.
    assert.deepEqual(on(shows({ mode: "client" }, null)), ["tls", "cipher", "remoteEndpoint", "authentication"]);
    assert.equal(openvpnSecurityKind({ mode: "client", security: "psk" }), "tls");
    assert.equal(openvpnSecurityKind({ mode: " site-to-site ", security: "psk" }), "psk");
  });

  it("takes one host token for the export", () => {
    for (const host of ["", "  ", "vpn.example.com", "192.0.2.1", "2001:db8::1", " vpn.example.com "]) {
      assert.equal(isExportRemoteHost(host), true, host);
    }
    for (const host of ["a b", "-vpn", "vpn/1", "a".repeat(254), "vpn\nremote x"]) {
      assert.equal(isExportRemoteHost(host), false, host);
    }
    assert.equal(isExportRemoteHost("a".repeat(253)), true);
  });
});

describe("form", () => {
  it("names a new interface after the first free vtun", () => {
    assert.equal(firstFreeName("vtun", []), "vtun0");
    assert.equal(firstFreeName("vtun", ["vtun0", "vtun2"]), "vtun1");
    assert.equal(openvpnForm(null, ["vtun0"]).name, "vtun1");
    assert.equal(openvpnForm(null).mode, "");
  });

  it("loads the password blank and remembers one is stored", () => {
    const f = openvpnForm(client({ authentication: { username: "u", password: MASKED_SECRET } }));
    assert.equal(f.username, "u");
    assert.equal(f.password, "");
    assert.equal(f.password_stored, true);
    assert.equal(openvpnForm(client()).password_stored, false);
    // A bare node holds neither leaf.
    assert.equal(openvpnForm(client({ authentication: { username: null, password: null } })).password_stored, false);
  });

  it("reads a bare node as on, and an absent one as off", () => {
    assert.equal(openvpnForm(client({ replace_default_route: { local: null } })).replace_default_route, true);
    assert.equal(openvpnForm(client()).replace_default_route, false);
    const mfa = { challenge: null, digits: null, drift: null, slop: null, step: null };
    assert.equal(openvpnForm(server({}, { mfa_totp: mfa })).mfa_totp, true);
    assert.equal(openvpnForm(server()).mfa_totp, false);
  });

  it("loads the security kind and the TLS key leaf", () => {
    assert.equal(openvpnForm(s2sPsk(CAPS14)).security, "psk");
    assert.equal(openvpnForm(s2sTls(CAPS14)).security, "tls");
    const auth = openvpnForm(client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], auth_key: "T-ta" } }));
    assert.deepEqual([auth.tls_key_mode, auth.tls_key], ["auth", "T-ta"]);
    const crypt = openvpnForm(client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], crypt_key: "T-tc" } }));
    assert.deepEqual([crypt.tls_key_mode, crypt.tls_key], ["crypt", "T-tc"]);
    assert.deepEqual(openvpnForm(client()).drafts, NO_OPENVPN_DRAFTS);
  });
});

describe("create", () => {
  it("creates a client", () => {
    for (const caps of BOTH) {
      assert.deepEqual(create(caps, asClient), [
        { op: "set_mode", value: "client" },
        { op: "set_remote_host", value: "vpn.example.com" },
        { op: "set_tls_ca_certificate", value: "T-ca" },
      ]);
    }
  });

  it("creates a server", () => {
    for (const caps of BOTH) {
      assert.deepEqual(create(caps, asServer), [
        { op: "set_mode", value: "server" },
        { op: "set_tls_ca_certificate", value: "T-ca" },
        { op: "set_tls_certificate", value: "T-srv" },
        { op: "set_server_subnet", value: "10.8.0.0/24" },
      ]);
    }
  });

  it("creates a site-to-site tunnel with a shared secret", () => {
    const form = (caps: OpenvpnCapabilities) => (f: OpenvpnForm) => {
      f.mode = "site-to-site";
      f.security = "psk";
      f.shared_secret_key = "T-psk";
      f.local_addresses = [{ address: "10.255.0.1", subnet_mask: "" }];
      f.remote_address = ["10.255.0.2"];
      if (caps === CAPS15) f.cipher = "aes256";
    };
    assert.deepEqual(create(CAPS14, form(CAPS14)), [
      { op: "set_mode", value: "site-to-site" },
      { op: "set_local_address", value: "10.255.0.1" },
      { op: "set_remote_address", value: "10.255.0.2" },
      { op: "set_shared_secret_key", value: "T-psk" },
    ]);
    assert.deepEqual(create(CAPS15, form(CAPS15)), [
      { op: "set_mode", value: "site-to-site" },
      { op: "set_local_address", value: "10.255.0.1" },
      { op: "set_remote_address", value: "10.255.0.2" },
      { op: "set_encryption_cipher", value: "aes256" },
      { op: "set_shared_secret_key", value: "T-psk" },
    ]);
  });

  it("creates a site-to-site tunnel with TLS on a tap device", () => {
    assert.deepEqual(
      create(CAPS15, (f) => {
        f.mode = "site-to-site";
        f.device_type = "tap";
        f.local_addresses = [{ address: "10.255.0.1", subnet_mask: "255.255.255.0" }];
        f.tls_peer_fingerprints = [FP1];
        f.tls_role = "active";
        f.data_ciphers_fallback = "aes256";
      }),
      [
        { op: "set_mode", value: "site-to-site" },
        { op: "set_device_type", value: "tap" },
        { op: "set_local_address_subnet_mask", value: "255.255.255.0:10.255.0.1" },
        { op: "set_encryption_data_ciphers_fallback", value: "aes256" },
        { op: "set_tls_peer_fingerprint", value: FP1 },
        { op: "set_tls_role", value: "active" },
      ],
    );
  });

  it("sends every leaf of a filled server, the packed values with the colon-holding part last", () => {
    const ops = create(CAPS15, (f) => {
      asServer(f);
      f.description = "hq";
      f.disabled = true;
      f.device_type = "tap";
      f.protocol = "tcp-passive";
      f.vrf = "T-red";
      f.ip_version = "dual-stack";
      f.persistent_tunnel = true;
      f.use_lzo_compression = true;
      f.replace_default_route = true;
      f.replace_default_route_local = "x";
      f.offload_dco = true;
      f.openvpn_options = ["--persist-key", "--push redirect-gateway"];
      f.local_port = "1194";
      f.keep_alive_interval = "20";
      f.keep_alive_failure_count = "5";
      f.data_ciphers = ["aes256gcm", "aes128gcm"];
      f.hash = "sha512";
      f.tls_key_mode = "crypt";
      f.tls_key = "T-tc";
      f.tls_dh_params = "T-dh";
      f.tls_version_min = "1.2";
      f.server_subnets = ["10.8.0.0/24", "2001:db8:8::/64"];
      f.server_topology = "subnet";
      f.server_domain_name = "example.com";
      f.server_max_connections = "250";
      f.server_name_servers = ["192.0.2.53"];
      f.server_reject_unconfigured_clients = true;
      f.server_push_routes = [{ route: "10.9.0.0/24", metric: "10" }, { route: "2001:db8:9::/48", metric: "" }];
      f.bridge_gateway = "192.0.2.1";
      f.bridge_start = "192.0.2.100";
      f.bridge_stop = "192.0.2.200";
      f.bridge_subnet_mask = "255.255.255.0";
      f.bridge_disable = true;
      f.pool6_base = "2001:db8:8::1000/112";
      f.pool6_disable = true;
      f.server_clients = [
        { ...NEW_CLIENT, name: "client one", disable: true, ip: "2001:db8:8::5", subnet: ["10.30.0.0/24", "2001:db8:30::/64"], push_route: ["10.20.0.0/24"] },
        { ...NEW_CLIENT, name: "client2" },
      ];
      f.mfa_totp = true;
      f.mfa_challenge = "disable";
      f.mfa_digits = "8";
      f.mfa_drift = "5";
      f.mfa_slop = "60";
      f.mfa_step = "60";
      f.ip_adjust_mss = "clamp-mss-to-pmtu";
      f.ip_arp_cache_timeout = "300";
      f.ip_disable_arp_filter = true;
      f.ip_disable_forwarding = true;
      f.ip_enable_arp_accept = true;
      f.ip_enable_arp_announce = true;
      f.ip_enable_arp_ignore = true;
      f.ip_enable_directed_broadcast = true;
      f.ip_enable_proxy_arp = true;
      f.ip_proxy_arp_pvlan = true;
      f.ip_source_validation = "strict";
      f.ipv6_accept_dad = "2";
      f.ipv6_address_autoconf = true;
      f.ipv6_address_eui64 = ["2001:db8:1::/64"];
      f.ipv6_address_no_default_link_local = true;
      f.ipv6_address_interface_identifier = "::1:2";
      f.ipv6_adjust_mss = "1400";
      f.ipv6_base_reachable_time = "60";
      f.ipv6_disable_forwarding = true;
      f.ipv6_dup_addr_detect_transmits = "2";
      f.ipv6_source_validation = "loose";
      f.mirror_ingress = "dum92";
      f.mirror_egress = "dum93";
    });
    assert.deepEqual(ops, [
      { op: "set_mode", value: "server" },
      { op: "set_interface_description", value: "hq" },
      { op: "set_interface_disable" },
      { op: "set_device_type", value: "tap" },
      { op: "set_protocol", value: "tcp-passive" },
      { op: "set_vrf", value: "T-red" },
      { op: "set_ip_version", value: "dual-stack" },
      { op: "set_persistent_tunnel" },
      { op: "set_use_lzo_compression" },
      { op: "set_replace_default_route_local", value: "x" },
      { op: "set_offload_dco" },
      { op: "set_openvpn_option", value: "--persist-key" },
      { op: "set_openvpn_option", value: "--push redirect-gateway" },
      { op: "set_local_port", value: "1194" },
      { op: "set_keep_alive_interval", value: "20" },
      { op: "set_keep_alive_failure_count", value: "5" },
      { op: "set_encryption_data_cipher", value: "aes256gcm" },
      { op: "set_encryption_data_cipher", value: "aes128gcm" },
      { op: "set_hash", value: "sha512" },
      { op: "set_tls_crypt_key", value: "T-tc" },
      { op: "set_tls_ca_certificate", value: "T-ca" },
      { op: "set_tls_certificate", value: "T-srv" },
      { op: "set_tls_dh_params", value: "T-dh" },
      { op: "set_tls_version_min", value: "1.2" },
      { op: "set_server_subnet", value: "10.8.0.0/24" },
      { op: "set_server_subnet", value: "2001:db8:8::/64" },
      { op: "set_server_topology", value: "subnet" },
      { op: "set_server_domain_name", value: "example.com" },
      { op: "set_server_max_connections", value: "250" },
      { op: "set_server_name_server", value: "192.0.2.53" },
      { op: "set_server_reject_unconfigured_clients" },
      { op: "set_server_push_route_metric", value: "10:10.9.0.0/24" },
      { op: "set_server_push_route", value: "2001:db8:9::/48" },
      { op: "set_server_bridge_gateway", value: "192.0.2.1" },
      { op: "set_server_bridge_start", value: "192.0.2.100" },
      { op: "set_server_bridge_stop", value: "192.0.2.200" },
      { op: "set_server_bridge_subnet_mask", value: "255.255.255.0" },
      { op: "set_server_bridge_disable" },
      { op: "set_server_client_ipv6_pool_base", value: "2001:db8:8::1000/112" },
      { op: "set_server_client_ipv6_pool_disable" },
      { op: "set_server_client_disable", value: "client one" },
      { op: "set_server_client_ip", value: "client one:2001:db8:8::5" },
      { op: "set_server_client_subnet", value: "client one:10.30.0.0/24" },
      { op: "set_server_client_subnet", value: "client one:2001:db8:30::/64" },
      { op: "set_server_client_push_route", value: "client one:10.20.0.0/24" },
      { op: "set_server_client", value: "client2" },
      { op: "set_server_mfa_totp_challenge", value: "disable" },
      { op: "set_server_mfa_totp_digits", value: "8" },
      { op: "set_server_mfa_totp_drift", value: "5" },
      { op: "set_server_mfa_totp_slop", value: "60" },
      { op: "set_server_mfa_totp_step", value: "60" },
      { op: "set_ip_adjust_mss", value: "clamp-mss-to-pmtu" },
      { op: "set_ip_arp_cache_timeout", value: "300" },
      { op: "set_ip_disable_arp_filter" },
      { op: "set_ip_disable_forwarding" },
      { op: "set_ip_enable_arp_accept" },
      { op: "set_ip_enable_arp_announce" },
      { op: "set_ip_enable_arp_ignore" },
      { op: "set_ip_enable_directed_broadcast" },
      { op: "set_ip_enable_proxy_arp" },
      { op: "set_ip_proxy_arp_pvlan" },
      { op: "set_ip_source_validation", value: "strict" },
      { op: "set_ipv6_accept_dad", value: "2" },
      { op: "set_ipv6_adjust_mss", value: "1400" },
      { op: "set_ipv6_base_reachable_time", value: "60" },
      { op: "set_ipv6_disable_forwarding" },
      { op: "set_ipv6_dup_addr_detect_transmits", value: "2" },
      { op: "set_ipv6_source_validation", value: "loose" },
      { op: "set_ipv6_address_autoconf" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "set_ipv6_address_no_default_link_local" },
      { op: "set_ipv6_address_interface_identifier", value: "::1:2" },
      { op: "set_mirror_ingress", value: "dum92" },
      { op: "set_mirror_egress", value: "dum93" },
    ]);
  });

  it("sets the bare node of a section turned on with nothing under it", () => {
    const ops = create(CAPS14, (f) => {
      asServer(f);
      f.replace_default_route = true;
      f.mfa_totp = true;
    });
    assert.deepEqual(names(ops).filter((n) => n.includes("replace") || n.includes("mfa")), [
      "set_replace_default_route",
      "set_server_mfa_totp",
    ]);
  });

  it("saves text typed into an add box and never added", () => {
    const ops = create(CAPS15, (f) => {
      asServer(f);
      f.server_subnets = [];
      f.drafts = {
        openvpn_options: " --float ",
        remote_address: "ignored: a server shows no remote address",
        remote_host: "",
        tls_peer_fingerprints: FP1,
        server_subnets: " 10.8.0.0/24 ",
        server_name_servers: "192.0.2.53",
        ipv6_address_eui64: "2001:db8:1::/64",
      };
      f.server_clients = [{ ...NEW_CLIENT, name: "c1", subnet_draft: " 10.30.0.0/24 ", push_route_draft: "10.20.0.0/24" }];
    });
    assert.deepEqual(ops, [
      { op: "set_mode", value: "server" },
      { op: "set_openvpn_option", value: "--float" },
      { op: "set_tls_ca_certificate", value: "T-ca" },
      { op: "set_tls_certificate", value: "T-srv" },
      { op: "set_tls_peer_fingerprint", value: FP1 },
      { op: "set_server_subnet", value: "10.8.0.0/24" },
      { op: "set_server_name_server", value: "192.0.2.53" },
      { op: "set_server_client_subnet", value: "c1:10.30.0.0/24" },
      { op: "set_server_client_push_route", value: "c1:10.20.0.0/24" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:1::/64" },
    ]);
  });
});

describe("update", () => {
  it("emits nothing for an untouched save", () => {
    for (const caps of BOTH) {
      for (const loaded of [client(), server(), s2sPsk(caps), s2sTls(caps), FULL_SERVER(caps), FULL_S2S(caps)]) {
        assert.deepEqual(saved(loaded, openvpnForm(loaded), caps, `${caps.version} ${loaded.mode}`), []);
      }
    }
  });

  it("emits nothing for padded text and re-ordered case of an IPv6 value", () => {
    const loaded = FULL_SERVER(CAPS15);
    const form = edit(loaded, (f) => {
      f.description = `  ${f.description} `;
      f.local_port = ` ${f.local_port} `;
      f.server_subnets = [" 10.8.0.0/24 ", "2001:DB8:8::/64"];
      f.server_push_routes = f.server_push_routes.map((r) => ({ route: ` ${r.route.toUpperCase()} `, metric: ` ${r.metric} ` }));
      f.server_clients = f.server_clients.map((c) => ({ ...c, name: ` ${c.name} `, ip: c.ip.toUpperCase() }));
      f.ipv6_address_eui64 = f.ipv6_address_eui64.map((p) => p.toUpperCase());
    });
    assert.deepEqual(saved(loaded, form, CAPS15), []);
  });

  it("sets a changed leaf and deletes a cleared one, each in the one batch", () => {
    const loaded = client({ description: "old", protocol: "udp", vrf: "T-red", hash: "sha1", remote_port: "1194", disabled: true });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.description = "";
        f.protocol = "tcp-active";
        f.vrf = "";
        f.hash = "sha256";
        f.remote_port = "";
        f.disabled = false;
        f.device_type = "tap";
        f.persistent_tunnel = true;
      }),
      [
        { op: "delete_interface_description" },
        { op: "delete_interface_disable" },
        { op: "set_device_type", value: "tap" },
        { op: "set_protocol", value: "tcp-active" },
        { op: "delete_vrf" },
        { op: "set_persistent_tunnel" },
        { op: "delete_remote_port" },
        { op: "set_hash", value: "sha256" },
      ],
    );
    assert.deepEqual(
      update(client({ device_type: "tap", protocol: "udp", persistent_tunnel: true, use_lzo_compression: true, redirect: "dum0" }), CAPS14, (f) => {
        f.device_type = "";
        f.protocol = "";
        f.persistent_tunnel = false;
        f.use_lzo_compression = false;
        f.redirect = "";
      }),
      [
        { op: "delete_device_type" },
        { op: "delete_protocol" },
        { op: "delete_persistent_tunnel" },
        { op: "delete_use_lzo_compression" },
        { op: "delete_redirect" },
      ],
    );
  });

  it("diffs a free list value by value and deletes the node when the list ends empty", () => {
    const loaded = client({ openvpn_options: ["--float", "--persist-key"], remote_host: ["a.example.com", "b.example.com"] });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.openvpn_options = ["--persist-key", "--nobind"];
        f.remote_host = ["b.example.com", "2001:db8::2"];
      }),
      [
        { op: "delete_openvpn_option", value: "--float" },
        { op: "set_openvpn_option", value: "--nobind" },
        { op: "delete_remote_host", value: "a.example.com" },
        { op: "set_remote_host", value: "2001:db8::2" },
      ],
    );
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.openvpn_options = []; }), [{ op: "delete_openvpn_options" }]);
  });

  it("diffs local addresses by address and never re-creates a kept one", () => {
    const loaded = s2sPsk(CAPS14, {
      local_addresses: [
        { address: "10.255.0.1", subnet_mask: "255.255.255.0" },
        { address: "2001:db8::1", subnet_mask: null },
      ],
      remote_address: ["10.255.0.2", "2001:db8::2"],
    });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.local_addresses[0].subnet_mask = ""; }), [
      { op: "delete_local_address_subnet_mask", value: "10.255.0.1" },
    ]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.local_addresses[0].subnet_mask = "255.255.255.252"; }), [
      { op: "set_local_address_subnet_mask", value: "255.255.255.252:10.255.0.1" },
    ]);
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.local_addresses = [{ address: " 10.255.0.9 ", subnet_mask: "" }, { address: "2001:DB8::1", subnet_mask: "" }];
        f.remote_address = ["2001:db8::2"];
        f.drafts.remote_address = "10.255.0.2";
      }),
      [
        { op: "delete_local_address", value: "10.255.0.1" },
        { op: "set_local_address", value: "10.255.0.9" },
      ],
    );
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.local_addresses = [f.local_addresses[0]];
        f.remote_address = ["10.255.0.2"];
      }),
      [{ op: "delete_local_address", value: "2001:db8::1" }, { op: "delete_remote_address", value: "2001:db8::2" }],
    );
  });

  it("deletes the remote-address and remote-host nodes a tap site-to-site tunnel empties", () => {
    const loaded = s2sPsk(CAPS14, {
      device_type: "tap",
      local_addresses: [{ address: "10.255.0.1", subnet_mask: "255.255.255.0" }],
      remote_host: ["peer.example.com"],
    });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.remote_address = []; f.remote_host = []; }), [
      { op: "delete_remote_addresses" },
      { op: "delete_remote_hosts" },
    ]);
  });
});

describe("sections", () => {
  it("replace-default-route: bare node, value, value delete, node delete", () => {
    assert.deepEqual(update(client(), CAPS14, (f) => { f.replace_default_route = true; }), [{ op: "set_replace_default_route" }]);
    assert.deepEqual(
      update(client(), CAPS14, (f) => { f.replace_default_route = true; f.replace_default_route_local = " x "; }),
      [{ op: "set_replace_default_route_local", value: "x" }],
    );
    const on = client({ replace_default_route: { local: "x" } });
    assert.deepEqual(update(on, CAPS14, (f) => { f.replace_default_route_local = ""; }), [{ op: "delete_replace_default_route_local" }]);
    assert.deepEqual(update(on, CAPS14, (f) => { f.replace_default_route = false; }), [{ op: "delete_replace_default_route" }]);
    // A value typed while the box is off is dropped by the same rule the dialog disables it on.
    assert.deepEqual(update(client(), CAPS14, (f) => { f.replace_default_route_local = "x"; }), []);
  });

  it("offload: the parent goes, so no bare node is left", () => {
    assert.deepEqual(update(client(), CAPS14, (f) => { f.offload_dco = true; }), [{ op: "set_offload_dco" }]);
    assert.deepEqual(update(client({ offload_dco: true }), CAPS14, (f) => { f.offload_dco = false; }), [{ op: "delete_offload" }]);
  });

  it("keep-alive: each leaf alone, the node when both end empty", () => {
    const loaded = client({ keep_alive: { interval: "10", failure_count: "3" } });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.keep_alive_interval = ""; }), [{ op: "delete_keep_alive_interval" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.keep_alive_failure_count = ""; }), [{ op: "delete_keep_alive_failure_count" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.keep_alive_interval = ""; f.keep_alive_failure_count = ""; }), [{ op: "delete_keep_alive" }]);
    assert.deepEqual(update(client(), CAPS14, (f) => { f.keep_alive_interval = "0"; }), [{ op: "set_keep_alive_interval", value: "0" }]);
  });

  it("authentication: both leaves or the node, and the stored password is kept blank", () => {
    const loaded = client({ authentication: { username: "user", password: MASKED_SECRET } });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.username = " user2 "; }), [{ op: "set_authentication_username", value: "user2" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.password = " new pass "; }), [{ op: "set_authentication_password", value: " new pass " }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.username = ""; }), [{ op: "delete_authentication" }]);
    assert.deepEqual(update(client(), CAPS14, (f) => { f.username = "u"; f.password = "p"; }), [
      { op: "set_authentication_username", value: "u" },
      { op: "set_authentication_password", value: "p" },
    ]);
    // A bare node is not a stored pair: nothing to delete.
    assert.deepEqual(update(client({ authentication: { username: null, password: null } }), CAPS14, () => {}), []);
  });

  it("encryption on the device with ncp-ciphers", () => {
    const loaded = client({ encryption: { cipher: "aes256", ncp_ciphers: ["aes256gcm", "aes128gcm"], data_ciphers: [], data_ciphers_fallback: null } });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.ncp_ciphers = ["aes128gcm", "aes192gcm"]; }), [
      { op: "delete_encryption_ncp_cipher", value: "aes256gcm" },
      { op: "set_encryption_ncp_cipher", value: "aes192gcm" },
    ]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.ncp_ciphers = []; }), [{ op: "delete_encryption_ncp_ciphers" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.cipher = ""; }), [{ op: "delete_encryption_cipher" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.cipher = ""; f.ncp_ciphers = []; }), [{ op: "delete_encryption" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.cipher = "bf128"; }), [{ op: "set_encryption_cipher", value: "bf128" }]);
  });

  it("encryption on the device with data-ciphers", () => {
    const loaded = server({ encryption: { cipher: null, ncp_ciphers: [], data_ciphers: ["aes256gcm", "aes128gcm"], data_ciphers_fallback: null } });
    assert.deepEqual(update(loaded, CAPS15, (f) => { f.data_ciphers = ["aes128gcm", "aes192gcm"]; }), [
      { op: "delete_encryption_data_cipher", value: "aes256gcm" },
      { op: "set_encryption_data_cipher", value: "aes192gcm" },
    ]);
    assert.deepEqual(update(loaded, CAPS15, (f) => { f.data_ciphers = []; }), [{ op: "delete_encryption" }]);
    const tunnel = s2sPsk(CAPS15, { encryption: { cipher: "aes256", ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: "aes128" } });
    assert.deepEqual(update(tunnel, CAPS15, (f) => { f.data_ciphers_fallback = ""; }), [{ op: "delete_encryption_data_ciphers_fallback" }]);
    assert.deepEqual(update(tunnel, CAPS15, (f) => { f.cipher = ""; }), [{ op: "delete_encryption_cipher" }]);
    assert.deepEqual(update(tunnel, CAPS15, (f) => { f.data_ciphers_fallback = "aes192"; }), [
      { op: "set_encryption_data_ciphers_fallback", value: "aes192" },
    ]);
  });

  it("tls: lists by value, the two keys exclude each other", () => {
    const loaded = s2sTls(CAPS14, {
      tls: { ...NO_TLS, ca_certificates: ["T-ca", "T-ca2"], certificate: "T-srv", role: "passive", auth_key: "T-ta", dh_params: "T-dh", peer_fingerprints: [FP1, FP2], tls_version_min: "1.2" },
    });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_ca_certificates = ["T-ca2", "T-ca3"]; }), [
      { op: "delete_tls_ca_certificate", value: "T-ca" },
      { op: "set_tls_ca_certificate", value: "T-ca3" },
    ]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_ca_certificates = []; }), [{ op: "delete_tls_ca_certificates" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_peer_fingerprints = [FP2]; }), [{ op: "delete_tls_peer_fingerprint", value: FP1 }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_peer_fingerprints = []; }), [{ op: "delete_tls_peer_fingerprints" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_key_mode = "crypt"; f.tls_key = "T-tc"; }), [
      { op: "delete_tls_auth_key" },
      { op: "set_tls_crypt_key", value: "T-tc" },
    ]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_key_mode = ""; }), [{ op: "delete_tls_auth_key" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_key = "T-ta2"; }), [{ op: "set_tls_auth_key", value: "T-ta2" }]);
    assert.deepEqual(
      update(loaded, CAPS14, (f) => { f.tls_certificate = ""; f.tls_dh_params = ""; f.tls_version_min = ""; f.tls_role = "active"; }),
      [
        { op: "delete_tls_certificate" },
        { op: "delete_tls_dh_params" },
        { op: "set_tls_role", value: "active" },
        { op: "delete_tls_version_min" },
      ],
    );
    const crypt = client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], crypt_key: "T-tc" } });
    assert.deepEqual(update(crypt, CAPS14, (f) => { f.tls_key_mode = "auth"; f.tls_key = "T-ta"; f.tls_role = "active"; }), [
      { op: "set_tls_auth_key", value: "T-ta" },
      { op: "delete_tls_crypt_key" },
      { op: "set_tls_role", value: "active" },
    ]);
  });

  it("tls role on a client lives and dies with the auth key", () => {
    const loaded = client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], auth_key: "T-ta", role: "active" } });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_key_mode = ""; }), [{ op: "delete_tls_auth_key" }, { op: "delete_tls_role" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.tls_role = ""; }), [{ op: "delete_tls_role" }]);
  });

  it("ip: one leaf, then the section when the last one goes", () => {
    const loaded = client({
      ip: {
        adjust_mss: "1400", arp_cache_timeout: "300", disable_arp_filter: true, disable_forwarding: true, enable_arp_accept: true,
        enable_arp_announce: true, enable_arp_ignore: true, enable_directed_broadcast: true, enable_proxy_arp: true,
        proxy_arp_pvlan: true, source_validation: "strict",
      },
    });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.ip_adjust_mss = "";
        f.ip_arp_cache_timeout = "";
        f.ip_disable_arp_filter = false;
        f.ip_disable_forwarding = false;
        f.ip_enable_arp_accept = false;
        f.ip_enable_arp_announce = false;
        f.ip_enable_arp_ignore = false;
        f.ip_enable_directed_broadcast = false;
        f.ip_enable_proxy_arp = false;
        f.ip_proxy_arp_pvlan = false;
        f.ip_source_validation = "loose";
      }),
      [
        { op: "delete_ip_adjust_mss" },
        { op: "delete_ip_arp_cache_timeout" },
        { op: "delete_ip_disable_arp_filter" },
        { op: "delete_ip_disable_forwarding" },
        { op: "delete_ip_enable_arp_accept" },
        { op: "delete_ip_enable_arp_announce" },
        { op: "delete_ip_enable_arp_ignore" },
        { op: "delete_ip_enable_directed_broadcast" },
        { op: "delete_ip_enable_proxy_arp" },
        { op: "delete_ip_proxy_arp_pvlan" },
        { op: "set_ip_source_validation", value: "loose" },
      ],
    );
    const one = client({ ip: { ...loaded.ip, adjust_mss: null, arp_cache_timeout: null, disable_arp_filter: false, disable_forwarding: false, enable_arp_accept: false, enable_arp_announce: false, enable_arp_ignore: false, enable_directed_broadcast: false, enable_proxy_arp: false, proxy_arp_pvlan: false } });
    assert.deepEqual(update(one, CAPS14, (f) => { f.ip_source_validation = ""; }), [{ op: "delete_ip_settings" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.ip_source_validation = ""; }), [{ op: "delete_ip_source_validation" }]);
  });

  it("ipv6: leaf, list value, list node, `ipv6 address`, then `ipv6`", () => {
    // The section as the device without the interface-identifier leaf holds it, and as the one with it does.
    const ipv6: OpenvpnIpv6Config = {
      accept_dad: "2", address_autoconf: true, address_eui64: ["2001:db8:1::/64", "2001:db8:2::/64"],
      address_no_default_link_local: true, address_interface_identifier: null, adjust_mss: "1400",
      base_reachable_time: "60", disable_forwarding: true, dup_addr_detect_transmits: "2", source_validation: "loose",
    };
    const loaded14 = client({ device_type: "tap", ipv6 });
    const loaded = client({ device_type: "tap", ipv6: { ...ipv6, address_interface_identifier: "::1:2" } });
    assert.deepEqual(update(loaded, CAPS15, (f) => { f.ipv6_address_eui64 = ["2001:db8:2::/64"]; }), [
      { op: "delete_ipv6_address_eui64", value: "2001:db8:1::/64" },
    ]);
    assert.deepEqual(update(loaded, CAPS15, (f) => { f.ipv6_address_eui64 = []; }), [{ op: "delete_ipv6_address_eui64s" }]);
    assert.deepEqual(
      update(loaded, CAPS15, (f) => {
        f.ipv6_address_autoconf = false;
        f.ipv6_address_no_default_link_local = false;
        f.ipv6_address_interface_identifier = "";
      }),
      [
        { op: "delete_ipv6_address_autoconf" },
        { op: "delete_ipv6_address_no_default_link_local" },
        { op: "delete_ipv6_address_interface_identifier" },
      ],
    );
    assert.deepEqual(
      update(loaded, CAPS15, (f) => {
        f.ipv6_address_autoconf = false;
        f.ipv6_address_eui64 = [];
        f.ipv6_address_no_default_link_local = false;
        f.ipv6_address_interface_identifier = "";
        f.ipv6_accept_dad = "";
        f.ipv6_adjust_mss = "clamp-mss-to-pmtu";
        f.ipv6_base_reachable_time = "";
        f.ipv6_disable_forwarding = false;
        f.ipv6_dup_addr_detect_transmits = "";
        f.ipv6_source_validation = "";
      }),
      [
        { op: "delete_ipv6_accept_dad" },
        { op: "set_ipv6_adjust_mss", value: "clamp-mss-to-pmtu" },
        { op: "delete_ipv6_base_reachable_time" },
        { op: "delete_ipv6_disable_forwarding" },
        { op: "delete_ipv6_dup_addr_detect_transmits" },
        { op: "delete_ipv6_source_validation" },
        { op: "delete_ipv6_address" },
      ],
    );
    const clear = (f: OpenvpnForm) => {
      f.ipv6_address_autoconf = false;
      f.ipv6_address_eui64 = [];
      f.ipv6_address_no_default_link_local = false;
      f.ipv6_address_interface_identifier = "";
      f.ipv6_accept_dad = "";
      f.ipv6_adjust_mss = "";
      f.ipv6_base_reachable_time = "";
      f.ipv6_disable_forwarding = false;
      f.ipv6_dup_addr_detect_transmits = "";
      f.ipv6_source_validation = "";
    };
    assert.deepEqual(update(loaded, CAPS15, clear), [{ op: "delete_ipv6_settings" }]);
    assert.deepEqual(update(loaded14, CAPS14, clear), [{ op: "delete_ipv6_settings" }]);
    assert.deepEqual(
      update(loaded14, CAPS14, (f) => {
        f.ipv6_address_autoconf = false;
        f.ipv6_address_eui64 = [];
        f.ipv6_address_no_default_link_local = false;
      }),
      [{ op: "delete_ipv6_address" }],
    );
  });

  it("mirror: leaves, the bare node before a redirect, the node when both leaves go", () => {
    const loaded = client({ mirror_configured: true, mirror_ingress: "dum1", mirror_egress: "dum2" });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.mirror_ingress = ""; }), [{ op: "delete_mirror_ingress" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.mirror_egress = "dum3"; }), [{ op: "set_mirror_egress", value: "dum3" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.mirror_ingress = ""; f.mirror_egress = ""; }), [{ op: "delete_mirror" }]);
    const bareNode = client({ mirror_configured: true });
    assert.deepEqual(update(bareNode, CAPS14, () => {}), []);
    assert.deepEqual(update(bareNode, CAPS14, (f) => { f.redirect = "dum9"; }), [{ op: "delete_mirror" }, { op: "set_redirect", value: "dum9" }]);
    assert.deepEqual(update(client(), CAPS14, (f) => { f.redirect = "vtun0"; }), [{ op: "set_redirect", value: "vtun0" }]);
  });
});

describe("server", () => {
  it("diffs subnets, name servers and scalar leaves", () => {
    const loaded = server({}, { subnet: ["10.8.0.0/24"], name_server: ["192.0.2.53", "192.0.2.54"], topology: "subnet", domain_name: "example.com", max_connections: "10", reject_unconfigured_clients: true });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.server_subnets = ["10.9.0.0/24"]; }), [
      { op: "delete_server_subnet", value: "10.8.0.0/24" },
      { op: "set_server_subnet", value: "10.9.0.0/24" },
    ]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.server_name_servers = ["192.0.2.54"]; }), [{ op: "delete_server_name_server", value: "192.0.2.53" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.server_name_servers = []; }), [{ op: "delete_server_name_servers" }]);
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.server_topology = "";
        f.server_domain_name = "";
        f.server_max_connections = "";
        f.server_reject_unconfigured_clients = false;
      }),
      [
        { op: "delete_server_topology" },
        { op: "delete_server_domain_name" },
        { op: "delete_server_max_connections" },
        { op: "delete_server_reject_unconfigured_clients" },
      ],
    );
  });

  it("diffs push routes by route", () => {
    const loaded = server({}, { push_route: [{ route: "10.9.0.0/24", metric: "10" }, { route: "2001:db8:9::/48", metric: null }] });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.server_push_routes = [
          { route: "10.9.0.0/24", metric: "" },
          { route: "2001:DB8:9::/48", metric: "5" },
          { route: "10.10.0.0/24", metric: "" },
          { route: "10.11.0.0/24", metric: "0" },
          { route: " ", metric: "" },
        ];
      }),
      [
        { op: "delete_server_push_route_metric", value: "10.9.0.0/24" },
        { op: "set_server_push_route_metric", value: "5:2001:db8:9::/48" },
        { op: "set_server_push_route", value: "10.10.0.0/24" },
        { op: "set_server_push_route_metric", value: "0:10.11.0.0/24" },
      ],
    );
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.server_push_routes = [f.server_push_routes[1]]; }), [
      { op: "delete_server_push_route", value: "10.9.0.0/24" },
    ]);
  });

  it("bridge: leaves, never one end of the range alone, the node when emptied or when the device stops being tap", () => {
    const loaded = server({ device_type: "tap" }, { bridge: { gateway: "192.0.2.1", start: "192.0.2.100", stop: "192.0.2.200", subnet_mask: "255.255.255.0", disable: true } });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => { f.bridge_gateway = ""; f.bridge_start = "192.0.2.110"; f.bridge_subnet_mask = ""; f.bridge_disable = false; }),
      [
        { op: "delete_server_bridge_gateway" },
        { op: "set_server_bridge_start", value: "192.0.2.110" },
        { op: "delete_server_bridge_subnet_mask" },
        { op: "delete_server_bridge_disable" },
      ],
    );
    const clear = (f: OpenvpnForm) => {
      f.bridge_gateway = "";
      f.bridge_start = "";
      f.bridge_stop = "";
      f.bridge_subnet_mask = "";
      f.bridge_disable = false;
    };
    assert.deepEqual(update(loaded, CAPS14, clear), [{ op: "delete_server_bridge" }]);
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.device_type = "tun"; }), [
      { op: "set_device_type", value: "tun" },
      { op: "delete_server_bridge" },
    ]);
    // The device default is tun: unsetting the type hides the bridge the same way.
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.device_type = ""; }), [
      { op: "delete_device_type" },
      { op: "delete_server_bridge" },
    ]);
  });

  it("client pools", () => {
    const loaded = server({}, {
      client_ip_pool: { start: "10.8.0.10", stop: "10.8.0.20", subnet_mask: "255.255.255.0", disable: true },
      client_ipv6_pool: { base: "2001:db8:8::1000/112", disable: true },
    });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => { f.pool_stop = "10.8.0.30"; f.pool_subnet_mask = ""; f.pool_disable = false; f.pool6_base = ""; }),
      [
        { op: "set_server_client_ip_pool_stop", value: "10.8.0.30" },
        { op: "delete_server_client_ip_pool_subnet_mask" },
        { op: "delete_server_client_ip_pool_disable" },
        { op: "delete_server_client_ipv6_pool_base" },
      ],
    );
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.pool6_disable = false; }), [{ op: "delete_server_client_ipv6_pool_disable" }]);
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.pool_start = "";
        f.pool_stop = "";
        f.pool_subnet_mask = "";
        f.pool_disable = false;
        f.pool6_base = "";
        f.pool6_disable = false;
      }),
      [{ op: "delete_server_client_ip_pool" }, { op: "delete_server_client_ipv6_pool" }],
    );
    assert.deepEqual(update(server(), CAPS14, (f) => { f.pool_start = "10.8.0.10"; f.pool_stop = "10.8.0.10"; f.pool6_base = "2001:db8::/112"; }), [
      { op: "set_server_client_ip_pool_start", value: "10.8.0.10" },
      { op: "set_server_client_ip_pool_stop", value: "10.8.0.10" },
      { op: "set_server_client_ipv6_pool_base", value: "2001:db8::/112" },
    ]);
  });

  it("diffs clients by name: changed children only, removed names deleted, kept ones never re-created", () => {
    const loaded = server({}, {
      clients: [
        { name: "c1", disable: true, ip: ["10.8.0.5"], push_route: ["10.20.0.0/24", "10.21.0.0/24"], subnet: ["10.30.0.0/24"] },
        { name: "c2", disable: false, ip: [], push_route: [], subnet: [] },
        { name: "c3", disable: false, ip: ["10.8.0.7"], push_route: [], subnet: [] },
      ],
    });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.server_clients[0] = { ...f.server_clients[0], disable: false, ip: "10.8.0.6", push_route: ["10.21.0.0/24"], subnet: [] };
        f.server_clients[1] = { ...f.server_clients[1], disable: true, ip: "2001:db8:8::5" };
        f.server_clients.splice(2, 1, { ...NEW_CLIENT, name: " c4 " }, { ...NEW_CLIENT }, { ...NEW_CLIENT, name: "c5", ip: "10.8.0.9" });
      }),
      [
        { op: "delete_server_client", value: "c3" },
        { op: "delete_server_client_disable", value: "c1" },
        { op: "delete_server_client_ip", value: "c1:10.8.0.5" },
        { op: "set_server_client_ip", value: "c1:10.8.0.6" },
        { op: "delete_server_client_subnets", value: "c1" },
        { op: "delete_server_client_push_route", value: "c1:10.20.0.0/24" },
        { op: "set_server_client_disable", value: "c2" },
        { op: "set_server_client_ip", value: "c2:2001:db8:8::5" },
        { op: "set_server_client", value: "c4" },
        { op: "set_server_client_ip", value: "c5:10.8.0.9" },
      ],
    );
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.server_clients[0] = { ...f.server_clients[0], ip: "", push_route: [], subnet: ["10.30.0.0/24", "10.31.0.0/24"] };
      }),
      [
        { op: "delete_server_client_ips", value: "c1" },
        { op: "set_server_client_subnet", value: "c1:10.31.0.0/24" },
        { op: "delete_server_client_push_routes", value: "c1" },
      ],
    );
    assert.deepEqual(
      update(loaded, CAPS14, (f) => { f.server_clients[0] = { ...f.server_clients[0], subnet: ["10.31.0.0/24"] }; }),
      [{ op: "delete_server_client_subnet", value: "c1:10.30.0.0/24" }, { op: "set_server_client_subnet", value: "c1:10.31.0.0/24" }],
    );
  });

  it("mfa totp: bare on, leaves, leaf deletes keep it on, off removes `mfa`", () => {
    assert.deepEqual(update(server(), CAPS14, (f) => { f.mfa_totp = true; }), [{ op: "set_server_mfa_totp" }]);
    assert.deepEqual(update(server(), CAPS14, (f) => { f.mfa_totp = true; f.mfa_digits = "8"; }), [{ op: "set_server_mfa_totp_digits", value: "8" }]);
    const on = server({}, { mfa_totp: { challenge: "disable", digits: "8", drift: "5", slop: "60", step: "60" } });
    assert.deepEqual(
      update(on, CAPS14, (f) => { f.mfa_challenge = ""; f.mfa_digits = ""; f.mfa_drift = ""; f.mfa_slop = ""; f.mfa_step = ""; }),
      [
        { op: "delete_server_mfa_totp_challenge" },
        { op: "delete_server_mfa_totp_digits" },
        { op: "delete_server_mfa_totp_drift" },
        { op: "delete_server_mfa_totp_slop" },
        { op: "delete_server_mfa_totp_step" },
      ],
    );
    assert.deepEqual(update(on, CAPS14, (f) => { f.mfa_totp = false; }), [{ op: "delete_server_mfa" }]);
    // Leaves typed while the box is off are dropped by the rule the dialog disables them on.
    assert.deepEqual(update(server(), CAPS14, (f) => { f.mfa_digits = "8"; }), []);
  });
});

describe("mode and security kind switches", () => {
  it("client to server: the leaves a server forbids go in the batch that sets the mode", () => {
    const loaded = client({ remote_port: "1194", authentication: { username: "u", password: MASKED_SECRET } });
    assert.deepEqual(
      update(loaded, CAPS14, (f) => {
        f.mode = "server";
        f.server_subnets = ["10.8.0.0/24"];
        f.tls_certificate = "T-srv";
        f.local_port = "1194";
      }),
      [
        { op: "set_mode", value: "server" },
        { op: "set_local_port", value: "1194" },
        { op: "delete_remote_hosts" },
        { op: "delete_remote_port" },
        { op: "set_tls_certificate", value: "T-srv" },
        { op: "delete_authentication" },
        { op: "set_server_subnet", value: "10.8.0.0/24" },
      ],
    );
  });

  it("server to client: the server section goes as one node, with local-host, local-port and dh-params", () => {
    const loaded = FULL_SERVER(CAPS14);
    const ops = update(loaded, CAPS14, (f) => {
      f.mode = "client";
      f.protocol = "udp";
      f.remote_host = ["vpn.example.com"];
    });
    assert.deepEqual(ops, [
      { op: "set_mode", value: "client" },
      { op: "set_protocol", value: "udp" },
      { op: "delete_local_host" },
      { op: "delete_local_port" },
      { op: "set_remote_host", value: "vpn.example.com" },
      { op: "delete_tls_dh_params" },
      { op: "delete_server" },
    ]);
  });

  it("server to site-to-site and back", () => {
    for (const caps of BOTH) {
      const there = update(server({ encryption: caps === CAPS15 ? { cipher: null, ncp_ciphers: [], data_ciphers: ["aes256gcm"], data_ciphers_fallback: null } : { cipher: null, ncp_ciphers: ["aes256gcm"], data_ciphers: [], data_ciphers_fallback: null } }), caps, (f) => {
        f.mode = "site-to-site";
        f.local_addresses = [{ address: "10.255.0.1", subnet_mask: "" }];
        f.remote_address = ["10.255.0.2"];
        f.tls_role = "passive";
        if (caps === CAPS15) f.data_ciphers_fallback = "aes256";
      });
      assert.deepEqual(there, [
        { op: "set_mode", value: "site-to-site" },
        { op: "set_local_address", value: "10.255.0.1" },
        { op: "set_remote_address", value: "10.255.0.2" },
        ...(caps === CAPS15
          ? [{ op: "delete_encryption_data_ciphers" }, { op: "set_encryption_data_ciphers_fallback", value: "aes256" }]
          : [{ op: "delete_encryption" }]),
        { op: "set_tls_role", value: "passive" },
        { op: "delete_server" },
      ]);
      const back = update(s2sTls(caps, { remote_host: ["peer.example.com"], remote_port: "1195" }), caps, (f) => {
        f.mode = "server";
        f.server_subnets = ["10.8.0.0/24"];
      });
      assert.deepEqual(back, [
        { op: "set_mode", value: "server" },
        { op: "delete_local_address", value: "10.255.0.1" },
        { op: "delete_remote_addresses" },
        { op: "delete_remote_hosts" },
        { op: "delete_remote_port" },
        ...(caps === CAPS15 ? [{ op: "delete_encryption" }] : []),
        { op: "delete_tls_role" },
        { op: "set_server_subnet", value: "10.8.0.0/24" },
      ]);
    }
  });

  it("shared secret to TLS and back in site-to-site", () => {
    assert.deepEqual(
      update(s2sPsk(CAPS14, { encryption: { cipher: "aes256", ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: null } }), CAPS14, (f) => {
        f.security = "tls";
        f.tls_ca_certificates = ["T-ca"];
        f.tls_role = "active";
      }),
      [
        { op: "delete_shared_secret_key" },
        { op: "set_tls_ca_certificate", value: "T-ca" },
        { op: "set_tls_role", value: "active" },
      ],
    );
    // Where the device refuses a cipher on a TLS interface, the cipher goes and the fallback comes in the same batch.
    assert.deepEqual(
      update(s2sPsk(CAPS15), CAPS15, (f) => {
        f.security = "tls";
        f.tls_peer_fingerprints = [FP1];
        f.tls_role = "active";
        f.data_ciphers_fallback = "aes256";
      }),
      [
        { op: "delete_encryption_cipher" },
        { op: "set_encryption_data_ciphers_fallback", value: "aes256" },
        { op: "delete_shared_secret_key" },
        { op: "set_tls_peer_fingerprint", value: FP1 },
        { op: "set_tls_role", value: "active" },
      ],
    );
    for (const caps of BOTH) {
      assert.deepEqual(update(s2sTls(caps), caps, (f) => { f.security = "psk"; f.shared_secret_key = "T-psk"; }), [
        { op: "set_shared_secret_key", value: "T-psk" },
        { op: "delete_tls" },
      ]);
    }
  });

  it("site-to-site with a shared secret to client: the secret and the tunnel addresses go", () => {
    assert.deepEqual(
      update(s2sPsk(CAPS14), CAPS14, (f) => {
        f.mode = "client";
        f.remote_host = ["vpn.example.com"];
        f.tls_ca_certificates = ["T-ca"];
      }),
      [
        { op: "set_mode", value: "client" },
        { op: "delete_local_address", value: "10.255.0.1" },
        { op: "delete_remote_addresses" },
        { op: "set_remote_host", value: "vpn.example.com" },
        { op: "delete_shared_secret_key" },
        { op: "set_tls_ca_certificate", value: "T-ca" },
      ],
    );
  });

  it("keeps a stored leaf the mode never showed", () => {
    // A leftover `server` node and local-address commit on a client; an unrelated edit leaves them alone.
    const loaded = client({ server: { ...NO_SERVER, subnet: ["10.8.0.0/24"] }, local_addresses: [{ address: "10.0.0.1", subnet_mask: null }] });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.description = "x"; }), [{ op: "set_interface_description", value: "x" }]);
  });
});

describe("version gating", () => {
  const ncp = { cipher: null, ncp_ciphers: ["aes256gcm"], data_ciphers: [], data_ciphers_fallback: null };
  const data = { cipher: null, ncp_ciphers: [], data_ciphers: ["aes128gcm"], data_ciphers_fallback: null };

  it("sends each version's own leaves on a create, and none of the other's", () => {
    for (const mode of [asClient, asServer]) {
      const on14 = names(create(CAPS14, (f) => { mode(f); f.ncp_ciphers = ["aes256gcm"]; }));
      assert.deepEqual(on14.filter((n) => OPS_1_5_ONLY.includes(n)), []);
      assert.equal(on14.includes("set_encryption_ncp_cipher"), true);
      const on15 = names(
        create(CAPS15, (f) => {
          mode(f);
          f.ip_version = "ipv4";
          f.data_ciphers = ["aes256gcm"];
          // The identifier applies on a tap interface only.
          f.device_type = "tap";
          f.ipv6_address_interface_identifier = "::1";
          // Left in the form by a site-to-site pick the user went back on: the mode hides it.
          f.data_ciphers_fallback = "aes256";
        }),
      );
      assert.deepEqual(on15.filter((n) => OPS_1_4_ONLY.includes(n)), []);
      for (const op of ["set_ip_version", "set_encryption_data_cipher", "set_ipv6_address_interface_identifier"]) {
        assert.equal(on15.includes(op), true, op);
      }
      // data-ciphers-fallback is a site-to-site leaf.
      assert.equal(on15.includes("set_encryption_data_ciphers_fallback"), false);
    }
    const tunnel = names(create(CAPS15, (f) => {
      f.mode = "site-to-site";
      f.local_addresses = [{ address: "10.255.0.1", subnet_mask: "" }];
      f.remote_address = ["10.255.0.2"];
      f.tls_ca_certificates = ["T-ca"];
      f.tls_role = "active";
      f.data_ciphers_fallback = "aes256";
    }));
    assert.equal(tunnel.includes("set_encryption_data_ciphers_fallback"), true);
    assert.deepEqual(tunnel.filter((n) => OPS_1_4_ONLY.includes(n)), []);
  });

  // Each fixture below is a state its own lab commits, read with the capabilities of the other one.

  it("never touches the ncp-ciphers a device without that leaf is shown", () => {
    for (const loaded of [client({ encryption: ncp }), server({ encryption: ncp })]) {
      // On its own device the list is editable.
      assert.deepEqual(update(loaded, CAPS14, (f) => { f.ncp_ciphers = []; }), [{ op: "delete_encryption" }]);
      // The other device has no control for it: whatever the form holds, the stored list stays.
      assert.deepEqual(update(loaded, CAPS15, (f) => { f.ncp_ciphers = []; }), []);
      assert.deepEqual(update(loaded, CAPS15, (f) => { f.description = "x"; }), [{ op: "set_interface_description", value: "x" }]);
      // The section holds the hidden list, so a leaf added beside it is a leaf set and nothing else.
      assert.deepEqual(update(loaded, CAPS15, (f) => { f.data_ciphers = ["aes256gcm"]; }), [
        { op: "set_encryption_data_cipher", value: "aes256gcm" },
      ]);
    }
  });

  it("never touches the data-ciphers, ip-version and interface identifier a device without those leaves is shown", () => {
    for (const make of [client, server]) {
      const loaded = make({
        device_type: "tap",
        ip_version: "ipv4",
        encryption: data,
        ipv6: { ...NO_IPV6, accept_dad: "2", address_interface_identifier: "::1" },
      });
      const clear = (f: OpenvpnForm) => {
        f.ip_version = "";
        f.data_ciphers = [];
        f.ipv6_address_interface_identifier = "";
      };
      // The identifier is the last leaf under `ipv6 address`, so that node goes.
      assert.deepEqual(update(loaded, CAPS15, clear), [
        { op: "delete_ip_version" },
        { op: "delete_encryption" },
        { op: "delete_ipv6_address" },
      ]);
      assert.deepEqual(update(loaded, CAPS14, clear), []);
      // The hidden identifier is still stored: clearing the last shown leaf deletes that leaf, never `ipv6`.
      assert.deepEqual(update(loaded, CAPS14, (f) => { clear(f); f.ipv6_accept_dad = ""; }), [{ op: "delete_ipv6_accept_dad" }]);
      // The hidden data-ciphers keep `encryption`: a cipher set and cleared beside them is a leaf op.
      assert.deepEqual(update(loaded, CAPS14, (f) => { f.ncp_ciphers = ["aes256gcm"]; }), [
        { op: "set_encryption_ncp_cipher", value: "aes256gcm" },
      ]);
    }
  });

  it("never touches the data-ciphers-fallback a device without that leaf is shown", () => {
    const loaded = s2sPsk(CAPS15, { encryption: { cipher: "aes256", ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: "aes128" } });
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.data_ciphers_fallback = ""; }), []);
    // The hidden fallback keeps `encryption`: clearing the cipher is a leaf delete.
    assert.deepEqual(update(loaded, CAPS14, (f) => { f.cipher = ""; f.data_ciphers_fallback = ""; }), [{ op: "delete_encryption_cipher" }]);
    assert.deepEqual(update(s2sTls(CAPS15), CAPS14, (f) => { f.data_ciphers_fallback = ""; }), []);
  });

  it("offers a cipher beside TLS only where the device takes one", () => {
    const cipher = (f: OpenvpnForm) => { f.cipher = "aes256"; };
    assert.deepEqual(update(client(), CAPS14, cipher), [{ op: "set_encryption_cipher", value: "aes256" }]);
    assert.deepEqual(update(client(), CAPS15, cipher), []);
  });
});

describe("save checks", () => {
  it("needs capabilities", () => {
    assert.equal(key(client(), null, () => {}), "capabilitiesMissing");
    assert.equal(key(null, undefined as unknown as null, asClient), "capabilitiesMissing");
  });

  it("name, description and mode", () => {
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = " "; }), "nameRequired");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = "tun0"; }), "namePattern");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = "vtun"; }), "namePattern");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = " vtun7 "; }, { existingNames: ["vtun7"] }), "nameExists");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = "vtun8"; }, { existingNames: ["vtun7"] }), undefined);
    // The name is locked on edit: the stored one is not checked again.
    assert.equal(key(client(), CAPS14, (f) => { f.name = "x"; }, { existingNames: ["vtun0"] }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.description = "d".repeat(DESCRIPTION_MAX_BYTES); }), undefined);
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.description = "d".repeat(DESCRIPTION_MAX_BYTES + 1); }), CAPS14), {
      key: "descriptionTooLong",
      values: { max: DESCRIPTION_MAX_BYTES },
    });
    // The limit is in UTF-8 bytes: 85 CJK characters are 255 bytes, 86 are 258.
    assert.equal(key(client(), CAPS14, (f) => { f.description = "中".repeat(85); }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.description = "中".repeat(86); }), "descriptionTooLong");
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.description = "it's"; }), CAPS14), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.description = "a\nb"; }), CAPS14), {
      key: "descriptionMultiline",
      values: {},
    });
    assert.equal(key(null, CAPS14, () => {}), "modeRequired");
  });

  it("protocol by mode", () => {
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.protocol = "tcp-passive"; }), CAPS14), {
      key: "protocolForbidden",
      values: { protocol: "tcp-passive", mode: "client" },
    });
    assert.equal(key(client(), CAPS14, (f) => { f.protocol = "tcp-active"; }), undefined);
    assert.equal(key(server(), CAPS14, (f) => { f.protocol = "tcp-active"; }), "protocolForbidden");
    assert.equal(key(server(), CAPS14, (f) => { f.protocol = "tcp-passive"; }), undefined);
    for (const protocol of CAPS14.values.protocol) {
      assert.equal(key(s2sPsk(CAPS14), CAPS14, (f) => { f.protocol = protocol; }), undefined, protocol);
    }
  });

  it("ip-version", () => {
    assert.equal(key(client(), CAPS15, (f) => { f.ip_version = "ipv6"; f.remote_host = ["192.0.2.1"]; }), "ipVersionIpv6RemoteHost");
    assert.equal(key(client(), CAPS15, (f) => { f.ip_version = "ipv6"; }), undefined);
    assert.equal(key(client(), CAPS15, (f) => { f.ip_version = "dual-stack"; }), "ipVersionDualStack");
    assert.equal(key(server(), CAPS15, (f) => { f.ip_version = "dual-stack"; }), undefined);
    assert.equal(key(server(), CAPS15, (f) => { f.ip_version = "dual-stack"; f.local_host = "192.0.2.1"; }), "ipVersionDualStack");
    // The device without the leaf never checks it.
    assert.equal(key(client(), CAPS14, (f) => { f.ip_version = "dual-stack"; }), undefined);
  });

  it("local-address rows", () => {
    const loaded = s2sPsk(CAPS14);
    assert.deepEqual(
      openvpnProblem(loaded, edit(loaded, (f) => { f.local_addresses.push({ address: " ", subnet_mask: "255.255.255.0" }); }), CAPS14),
      { key: "localAddressBlank", values: { row: 2 } },
    );
    assert.deepEqual(
      openvpnProblem(loaded, edit(loaded, (f) => { f.local_addresses.push({ address: " 10.255.0.1 ", subnet_mask: "" }); }), CAPS14),
      { key: "localAddressDuplicate", values: { address: "10.255.0.1" } },
    );
    // A row added and never filled is dropped.
    assert.equal(key(loaded, CAPS14, (f) => { f.local_addresses.push({ address: "", subnet_mask: " " }); }), undefined);
  });

  it("site-to-site tunnel addresses", () => {
    const loaded = s2sPsk(CAPS14);
    assert.equal(key(loaded, CAPS14, (f) => { f.local_addresses = []; }), "localAddressRequired");
    assert.equal(key(loaded, CAPS14, (f) => { f.local_addresses.push({ address: "10.255.1.1", subnet_mask: "" }); }), "localAddressOneIpv4");
    assert.equal(key(loaded, CAPS14, (f) => { f.remote_address = []; }), "remoteAddressRequired");
    assert.equal(key(loaded, CAPS14, (f) => { f.local_addresses.push({ address: "2001:db8::1", subnet_mask: "" }); }), "localAddressIpv6NeedsRemote");
    assert.equal(key(loaded, CAPS14, (f) => { f.local_addresses.push({ address: "2001:db8::1", subnet_mask: "" }); f.remote_address.push("2001:db8::2"); }), undefined);
    assert.deepEqual(openvpnProblem(loaded, edit(loaded, (f) => { f.remote_address = ["10.255.0.1"]; }), CAPS14), {
      key: "localRemoteSame",
      values: { address: "10.255.0.1" },
    });
    assert.deepEqual(openvpnProblem(loaded, edit(loaded, (f) => { f.device_type = "tap"; }), CAPS14), {
      key: "localAddressMaskRequired",
      values: { address: "10.255.0.1" },
    });
    assert.equal(key(loaded, CAPS14, (f) => { f.device_type = "tap"; f.local_addresses[0].subnet_mask = "255.255.255.0"; f.remote_address = []; }), undefined);
  });

  it("ignores add-box text that is a listed address in another spelling", () => {
    const listed = edit(server(), (f) => {
      f.server_name_servers = ["2001:db8::53"];
      f.ipv6_address_eui64 = ["2001:db8:1::/64"];
      f.server_clients = [{ ...NEW_CLIENT, name: "c1", subnet: ["2001:db8:30::/64"], push_route: ["2001:db8:20::/64"] }];
    });
    const typed: OpenvpnForm = {
      ...listed,
      drafts: { ...listed.drafts, server_name_servers: "2001:DB8:0::53", ipv6_address_eui64: " 2001:DB8:1:0::/64 " },
      server_clients: listed.server_clients.map((row) => ({ ...row, subnet_draft: "2001:DB8:30:0::/64", push_route_draft: "2001:DB8:20:0::/64" })),
    };
    assert.deepEqual(saved(server(), typed, CAPS15), saved(server(), listed, CAPS15));
    assert.ok(saved(server(), listed, CAPS15).length > 0);
    assert.equal(openvpnListKey("server_name_servers")("2001:DB8:0::53"), openvpnListKey("server_name_servers")("2001:db8::53"));
    // Free text is compared as typed.
    assert.notEqual(openvpnListKey("openvpn_options")("--Float"), openvpnListKey("openvpn_options")("--float"));
  });

  it("client remote host", () => {
    assert.equal(key(client(), CAPS14, (f) => { f.remote_host = []; }), "remoteHostRequired");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.remote_host = []; }), "remoteHostRequired");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.remote_host = []; f.drafts.remote_host = "vpn.example.com"; }), undefined);
    assert.equal(key(s2sPsk(CAPS14), CAPS14, (f) => { f.remote_host = []; }), undefined);
  });

  it("ranges come from the device, with both ends accepted", () => {
    const cases: [OpenvpnProblemKey, keyof OpenvpnCapabilities["ranges"], OpenvpnInterface, (f: OpenvpnForm, v: string) => void][] = [
      ["localPortRange", "local_port", server(), (f, v) => { f.local_port = v; }],
      ["remotePortRange", "remote_port", client(), (f, v) => { f.remote_port = v; }],
      ["keepAliveIntervalRange", "keep_alive_interval", client(), (f, v) => { f.keep_alive_interval = v; }],
      ["keepAliveFailureCountRange", "keep_alive_failure_count", client(), (f, v) => { f.keep_alive_failure_count = v; }],
      ["maxConnectionsRange", "server_max_connections", server(), (f, v) => { f.server_max_connections = v; }],
      ["mfaDigitsRange", "server_mfa_totp_digits", server(), (f, v) => { f.mfa_totp = true; f.mfa_digits = v; }],
      ["mfaDriftRange", "server_mfa_totp_drift", server(), (f, v) => { f.mfa_totp = true; f.mfa_drift = v; }],
      ["mfaSlopRange", "server_mfa_totp_slop", server(), (f, v) => { f.mfa_totp = true; f.mfa_slop = v; }],
      ["mfaStepRange", "server_mfa_totp_step", server(), (f, v) => { f.mfa_totp = true; f.mfa_step = v; }],
      ["arpCacheTimeoutRange", "arp_cache_timeout", client(), (f, v) => { f.ip_arp_cache_timeout = v; }],
      ["baseReachableTimeRange", "base_reachable_time", client(), (f, v) => { f.ipv6_base_reachable_time = v; }],
      ["dupAddrDetectTransmitsRange", "dup_addr_detect_transmits", client(), (f, v) => { f.ipv6_dup_addr_detect_transmits = v; }],
    ];
    for (const [problemKey, leaf, loaded, set] of cases) {
      const { min, max } = CAPS14.ranges[leaf];
      assert.equal(key(loaded, CAPS14, (f) => set(f, String(min))), undefined, `${problemKey} min`);
      assert.equal(key(loaded, CAPS14, (f) => set(f, ` ${max} `)), undefined, `${problemKey} max`);
      assert.deepEqual(openvpnProblem(loaded, edit(loaded, (f) => set(f, String(max + 1))), CAPS14), { key: problemKey, values: { min, max } }, problemKey);
      if (min > 0) assert.equal(key(loaded, CAPS14, (f) => set(f, String(min - 1))), problemKey, `${problemKey} below`);
      // Text a number input would report as empty is a problem, never a delete.
      for (const text of ["64e", "1.5", "-1", "abc"]) assert.equal(key(loaded, CAPS14, (f) => set(f, text)), problemKey, `${problemKey} ${text}`);
    }
    // adjust-mss takes a keyword too, and its message names them.
    const mss = CAPS14.ranges.adjust_mss;
    const lists = { keywords: CAPS14.values.adjust_mss_keywords };
    const mssCases: [OpenvpnProblemKey, (f: OpenvpnForm, v: string) => void][] = [
      ["ipAdjustMssInvalid", (f, v) => { f.ip_adjust_mss = v; }],
      ["ipv6AdjustMssInvalid", (f, v) => { f.ipv6_adjust_mss = v; }],
    ];
    for (const [problemKey, set] of mssCases) {
      assert.equal(key(client(), CAPS14, (f) => set(f, String(mss.min))), undefined, `${problemKey} min`);
      assert.equal(key(client(), CAPS14, (f) => set(f, ` ${mss.max} `)), undefined, `${problemKey} max`);
      for (const text of [String(mss.max + 1), String(mss.min - 1), "64e", "clamp", CUSTOM_UNTYPED]) {
        assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => set(f, text)), CAPS14), { key: problemKey, values: mss, lists }, `${problemKey} ${text}`);
      }
    }
    for (const keyword of CAPS14.values.adjust_mss_keywords) {
      assert.equal(key(client(), CAPS14, (f) => { f.ip_adjust_mss = keyword; f.ipv6_adjust_mss = keyword; }), undefined);
    }
  });

  it("encryption", () => {
    for (const caps of BOTH) {
      assert.deepEqual(openvpnProblem(s2sPsk(caps), edit(s2sPsk(caps), (f) => { f.cipher = "aes256gcm"; }), caps), {
        key: "gcmWithSharedSecret",
        values: { cipher: "aes256gcm" },
      });
    }
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.cipher = "aes256gcm"; }), undefined);
    // Where the device has the fallback leaf, site-to-site needs a cipher or the fallback.
    assert.equal(key(s2sPsk(CAPS15), CAPS15, (f) => { f.cipher = ""; }), "encryptionRequired");
    assert.equal(key(s2sPsk(CAPS15), CAPS15, (f) => { f.cipher = ""; f.data_ciphers_fallback = "aes256"; }), undefined);
    assert.equal(key(s2sPsk(CAPS15), CAPS15, (f) => { f.security = "tls"; f.tls_ca_certificates = ["T-ca"]; f.tls_role = "active"; }), "encryptionRequired");
    assert.equal(key(s2sPsk(CAPS14, { encryption: { cipher: "aes256", ncp_ciphers: [], data_ciphers: [], data_ciphers_fallback: null } }), CAPS14, (f) => { f.cipher = ""; }), undefined);
  });

  it("shared secret and TLS", () => {
    assert.equal(key(s2sPsk(CAPS14), CAPS14, (f) => { f.shared_secret_key = ""; }), "sharedSecretRequired");
    assert.equal(key(client(), CAPS14, (f) => { f.tls_ca_certificates = []; }), "caRequired");
    assert.equal(key(server(), CAPS14, (f) => { f.tls_ca_certificates = []; }), "caRequired");
    assert.equal(key(server(), CAPS14, (f) => { f.tls_certificate = ""; }), "certificateRequired");
    // The certificate is optional on a client.
    assert.equal(key(client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], certificate: "T-c" } }), CAPS14, (f) => { f.tls_certificate = ""; }), undefined);
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.tls_ca_certificates = []; }), "caOrFingerprintRequired");
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.tls_ca_certificates = []; f.tls_peer_fingerprints = [FP1]; }), undefined);
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.tls_role = ""; }), "tlsRoleRequired");
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.tls_role = "active"; f.tls_dh_params = "T-dh"; }), "dhWithActiveRole");
    assert.equal(key(s2sTls(CAPS14), CAPS14, (f) => { f.tls_dh_params = "T-dh"; }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.tls_key_mode = "auth"; }), "tlsKeyRequired");
    assert.equal(key(client(), CAPS14, (f) => { f.tls_key_mode = "crypt"; f.tls_key = " "; }), "tlsKeyRequired");
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.tls_peer_fingerprints = ["AA:BB"]; }), CAPS14), {
      key: "fingerprintInvalid",
      values: { value: "AA:BB" },
    });
    assert.equal(key(client(), CAPS14, (f) => { f.drafts.tls_peer_fingerprints = FP1.replaceAll(":", ""); }), "fingerprintInvalid");
    assert.equal(key(client(), CAPS14, (f) => { f.tls_peer_fingerprints = [FP1, FP2]; }), undefined);
    // Only a fingerprint this save adds is checked: a kept one is not read again.
    const kept = client({ tls: { ...NO_TLS, ca_certificates: ["T-ca"], peer_fingerprints: [FP1] } });
    assert.equal(key(kept, CAPS14, (f) => { f.tls_peer_fingerprints.push(FP2); }), undefined);
  });

  it("authentication", () => {
    const stored = client({ authentication: { username: "user", password: MASKED_SECRET } });
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u"; }), "authenticationIncomplete");
    assert.equal(key(client(), CAPS14, (f) => { f.password = "p"; }), "authenticationIncomplete");
    // Only spaces count as blank: the stored password stays, and without one the pair is incomplete.
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u"; f.password = "  "; }), "authenticationIncomplete");
    assert.equal(key(stored, CAPS14, (f) => { f.password = "  "; }), undefined);
    assert.equal(key(stored, CAPS14, (f) => { f.username = ""; f.password = "p"; }), "authenticationIncomplete");
    assert.equal(key(stored, CAPS14, (f) => { f.username = "other"; }), undefined);
    assert.deepEqual(openvpnProblem(stored, edit(stored, (f) => { f.password = MASKED_SECRET; }), CAPS14), {
      key: "secretIsMask",
    });
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u"; f.password = MASKED_SECRET; }), "secretIsMask");
    // The field loads blank, so text that holds the mask was typed on purpose.
    assert.equal(key(stored, CAPS14, (f) => { f.password = `a${MASKED_SECRET}b`; }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u"; f.password = `a${MASKED_SECRET}b`; }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.username = "ü"; f.password = "p"; }), "usernameNotAscii");
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u"; f.password = "pä"; }), "passwordNotAscii");
    assert.equal(key(client(), CAPS14, (f) => { f.username = "u".repeat(128); f.password = "p".repeat(128); }), undefined);
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.username = "u".repeat(129); f.password = "p"; }), CAPS14), {
      key: "usernameTooLong",
      values: { max: 128 },
    });
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.username = "u"; f.password = "p".repeat(129); }), CAPS14), {
      key: "passwordTooLong",
      values: { max: 128 },
    });
    assert.equal(key(client(), CAPS15, (f) => { f.username = "u"; f.password = "p".repeat(512); }), undefined);
    assert.equal(key(client(), CAPS15, (f) => { f.username = "u"; f.password = "p".repeat(513); }), "passwordTooLong");
    // A server shows no authentication: text left in the form is neither checked nor sent.
    assert.equal(key(server(), CAPS14, (f) => { f.username = "u"; }), undefined);
    assert.deepEqual(update(server(), CAPS14, (f) => { f.username = "u"; f.password = "p"; }), []);
  });

  it("server subnets", () => {
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets = []; }), "serverSubnetRequired");
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets.push("10.9.0.0/24"); }), "serverSubnetOnePerFamily");
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets = ["2001:db8:8::/64", "2001:db8:9::/64"]; }), "serverSubnetOnePerFamily");
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets.push("2001:db8:8::/64"); }), undefined);
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets = ["10.8.0.0/29"]; }), undefined);
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_subnets = ["10.8.0.0/30"]; }), CAPS14), {
      key: "serverSubnetTooSmall",
      values: { subnet: "10.8.0.0/30", prefix: 29 },
    });
    assert.equal(key(server(), CAPS14, (f) => { f.server_subnets = ["10.8.0.0/30"]; f.device_type = "tap"; }), undefined);
  });

  it("push routes, bridge, pools and clients", () => {
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_push_routes = [{ route: "10.9.0.0/24", metric: "" }, { route: "", metric: "5" }]; }), CAPS14), {
      key: "pushRouteBlank",
      values: { row: 2 },
    });
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_push_routes = [{ route: "2001:db8::/48", metric: "" }, { route: " 2001:DB8::/48 ", metric: "" }]; }), CAPS14), {
      key: "pushRouteDuplicate",
      values: { route: "2001:DB8::/48" },
    });
    const metric = CAPS14.ranges.server_push_route_metric;
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_push_routes = [{ route: "10.9.0.0/24", metric: "x" }]; }), CAPS14), {
      key: "pushRouteMetricRange",
      values: { route: "10.9.0.0/24", min: metric.min, max: metric.max },
    });
    assert.equal(key(server(), CAPS14, (f) => { f.server_push_routes = [{ route: "10.9.0.0/24", metric: String(metric.max) }]; }), undefined);

    const tap = server({ device_type: "tap" });
    assert.equal(key(tap, CAPS14, (f) => { f.bridge_start = "192.0.2.100"; }), "bridgeRangeRequired");
    assert.equal(key(tap, CAPS14, (f) => { f.bridge_gateway = "192.0.2.1"; f.bridge_stop = "192.0.2.200"; }), "bridgeRangeRequired");
    assert.equal(key(tap, CAPS14, (f) => { f.bridge_start = "192.0.2.100"; f.bridge_stop = "192.0.2.200"; }), undefined);
    // On a tun device the bridge is hidden, so text left in it is neither checked nor sent.
    assert.equal(key(server(), CAPS14, (f) => { f.bridge_start = "192.0.2.100"; }), undefined);
    assert.deepEqual(update(server(), CAPS14, (f) => { f.bridge_start = "192.0.2.100"; }), []);

    assert.equal(key(server(), CAPS14, (f) => { f.pool_start = "10.8.0.10"; }), "poolRangeRequired");
    assert.equal(key(server(), CAPS14, (f) => { f.pool_disable = true; }), "poolRangeRequired");
    assert.equal(key(server(), CAPS14, (f) => { f.pool_start = "10.8.0.20"; f.pool_stop = "10.8.0.10"; }), "poolStartAfterStop");
    assert.equal(key(server(), CAPS14, (f) => { f.pool_start = "10.8.0.10"; f.pool_stop = "10.8.1.2"; }), undefined);
    assert.equal(key(server(), CAPS14, (f) => { f.pool_start = "10.8.0.10"; f.pool_stop = "10.8.0.20"; f.server_subnets.push("2001:db8:8::/64"); }), "poolWithIpv6Subnet");
    // The IPv6 pool commits without an IPv6 subnet.
    assert.equal(key(server(), CAPS14, (f) => { f.pool6_base = "2001:db8:8::1000/112"; }), undefined);

    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_clients = [{ ...NEW_CLIENT, name: "c1" }, { ...NEW_CLIENT, name: " ", ip: "10.8.0.5" }]; }), CAPS14), {
      key: "clientNameBlank",
      values: { row: 2 },
    });
    assert.equal(key(server(), CAPS14, (f) => { f.server_clients = [{ ...NEW_CLIENT, subnet_draft: "10.30.0.0/24" }]; }), "clientNameBlank");
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_clients = [{ ...NEW_CLIENT, name: "c1" }, { ...NEW_CLIENT, name: " c1 " }]; }), CAPS14), {
      key: "clientNameDuplicate",
      values: { name: "c1" },
    });
    assert.deepEqual(openvpnProblem(server(), edit(server(), (f) => { f.server_clients = [{ ...NEW_CLIENT, name: "a:b" }]; }), CAPS14), {
      key: "clientNameColon",
      values: { name: "a:b" },
    });
    assert.equal(key(server(), CAPS14, (f) => { f.server_clients = [{ ...NEW_CLIENT, name: "client one" }, { ...NEW_CLIENT, name: "Client One" }]; }), undefined);
    // A client the CLI named with a colon: an edit that leaves it alone saves, and so does removing it.
    const colon = server();
    colon.server!.clients = [{ name: "a:b", disable: false, ip: ["10.8.0.9"], subnet: ["10.30.0.0/24", "10.31.0.0/24"], push_route: ["10.40.0.0/24"] }];
    assert.deepEqual(update(colon, CAPS14, (f) => { f.description = "edited"; }), [{ op: "set_interface_description", value: "edited" }]);
    assert.deepEqual(update(colon, CAPS14, (f) => { f.server_clients = []; }), [{ op: "delete_server_client", value: "a:b" }]);
    // So does every op that carries the name alone, and a re-ordered list, which sends nothing.
    assert.deepEqual(update(colon, CAPS14, (f) => { f.server_clients[0].disable = true; }), [{ op: "set_server_client_disable", value: "a:b" }]);
    assert.deepEqual(
      update(colon, CAPS14, (f) => { f.server_clients[0] = { ...f.server_clients[0], ip: "", subnet: [], push_route: [] }; }),
      [
        { op: "delete_server_client_ips", value: "a:b" },
        { op: "delete_server_client_subnets", value: "a:b" },
        { op: "delete_server_client_push_routes", value: "a:b" },
      ],
    );
    assert.deepEqual(update(colon, CAPS14, (f) => { f.server_clients[0].subnet.reverse(); }), []);
    // Setting or removing one value would pack its name into the value.
    assert.equal(key(colon, CAPS14, (f) => { f.server_clients[0].ip = "10.8.0.10"; }), "clientNameColon");
    assert.equal(key(colon, CAPS14, (f) => { f.server_clients[0].subnet.pop(); }), "clientNameColon");
    assert.equal(key(colon, CAPS14, (f) => { f.server_clients[0].push_route.push("10.41.0.0/24"); }), "clientNameColon");
  });

  it("ipv6 prefixes and the interface identifier", () => {
    assert.deepEqual(openvpnProblem(client(), edit(client(), (f) => { f.ipv6_address_eui64 = ["2001:db8:1::/48"]; }), CAPS14), {
      key: "eui64Invalid",
      values: { value: "2001:db8:1::/48" },
    });
    assert.equal(key(client(), CAPS14, (f) => { f.drafts.ipv6_address_eui64 = "2001:db8:1::1/64"; }), "eui64Invalid");
    assert.equal(key(client(), CAPS14, (f) => { f.ipv6_address_eui64 = ["2001:db8:1::/64"]; }), undefined);
    assert.equal(key(client(), CAPS15, (f) => { f.ipv6_address_interface_identifier = "2001:db8::1"; }), "interfaceIdentifierInvalid");
    assert.equal(key(client(), CAPS15, (f) => { f.ipv6_address_interface_identifier = "::1:2"; }), undefined);
    assert.equal(key(client(), CAPS14, (f) => { f.ipv6_address_interface_identifier = "2001:db8::1"; }), undefined);
  });

  it("mirror and redirect", () => {
    assert.equal(key(client(), CAPS14, (f) => { f.mirror_ingress = "vtun0"; }), "mirrorSelf");
    assert.equal(key(client(), CAPS14, (f) => { f.mirror_egress = "vtun0"; }), "mirrorSelf");
    assert.equal(key(null, CAPS14, (f) => { asClient(f); f.name = "vtun4"; f.mirror_egress = "vtun4"; }), "mirrorSelf");
    assert.equal(key(client(), CAPS14, (f) => { f.mirror_ingress = "dum1"; f.redirect = "dum2"; }), "mirrorWithRedirect");
    assert.equal(key(client({ mirror_configured: true, mirror_ingress: "dum1" }), CAPS14, (f) => { f.redirect = "dum2"; }), "mirrorWithRedirect");
    assert.equal(key(client(), CAPS14, (f) => { f.redirect = "vtun0"; }), undefined);
  });

  it("maps every problem to a tab", () => {
    const tabs = new Set(["basic", "network", "encryption", "tls", "server", "auth", "ip", "mirror"]);
    for (const [problemKey, tab] of Object.entries(OPENVPN_PROBLEM_TAB)) assert.equal(tabs.has(tab), true, problemKey);
  });
});

describe("delete", () => {
  it("deletes the interface node", () => {
    assert.deepEqual(openvpnDeleteOps(), [{ op: "delete_interface" }]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, OpenvpnBatchOperation[]][] = [];
    const service = Object.create(openvpnService) as typeof openvpnService;
    service.batchConfigure = async (name: string, operations: OpenvpnBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff for padded, blank and masked values", async () => {
    const { service, sent } = stub();
    const loaded = client({
      description: "uplink",
      remote_port: "1194",
      authentication: { username: "user", password: MASKED_SECRET },
    });
    /** Sends a save the dialog would send: one the save check passes. */
    const send = async (original: OpenvpnInterface | null, form: OpenvpnForm, caps: OpenvpnCapabilities) => {
      assert.equal(openvpnProblem(original, form, caps), null);
      if (original) await service.updateInterface(original, form, caps);
      else await service.createInterface(form, caps);
    };
    await send(loaded, openvpnForm(loaded), CAPS15);
    await send(
      loaded,
      edit(loaded, (f) => {
        f.name = "vtun9";
        f.description = "  uplink ";
        f.username = " user ";
        f.password = "";
        f.remote_port = " ";
        f.remote_host = [" vpn.example.com ", " "];
        f.drafts.remote_host = " backup.example.com ";
      }),
      CAPS15,
    );
    await send(loaded, edit(loaded, (f) => { f.password = " p "; }), CAPS14);
    await send(
      null,
      newForm((f) => {
        asClient(f);
        f.name = " vtun3 ";
        f.username = " u ";
        f.password = " p ";
      }),
      CAPS14,
    );
    await service.deleteInterface("vtun0");
    assert.deepEqual(sent, [
      ["vtun0", []],
      ["vtun0", [{ op: "set_remote_host", value: "backup.example.com" }, { op: "delete_remote_port" }]],
      ["vtun0", [{ op: "set_authentication_password", value: " p " }]],
      [
        "vtun3",
        [
          { op: "set_mode", value: "client" },
          { op: "set_remote_host", value: "vpn.example.com" },
          { op: "set_tls_ca_certificate", value: "T-ca" },
          { op: "set_authentication_username", value: "u" },
          { op: "set_authentication_password", value: " p " },
        ],
      ],
      ["vtun0", [{ op: "delete_interface" }]],
    ]);
  });

  it("never sends the mask", async () => {
    const { service, sent } = stub();
    const loaded = client({ authentication: { username: "user", password: MASKED_SECRET } });
    // The response carries the mask; the form loads the password blank, and blank keeps the stored one.
    const form = edit(loaded, (f) => { f.username = "user2"; });
    assert.equal(openvpnProblem(loaded, form, CAPS14), null);
    await service.updateInterface(loaded, form, CAPS14);
    assert.deepEqual(sent, [["vtun0", [{ op: "set_authentication_username", value: "user2" }]]]);
    assert.equal(JSON.stringify(sent).includes(MASKED_SECRET), false);
    // The mask typed as the password is refused before anything is sent.
    assert.equal(key(loaded, CAPS14, (f) => { f.password = MASKED_SECRET; f.username = "user2"; }), "secretIsMask");
  });
});

describe("batchConfigure", () => {
  async function withPost(reply: { success: boolean; error?: string }, run: (posts: unknown[]) => Promise<void>) {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return reply;
    }) as typeof apiClient.post;
    try {
      await run(posts);
    } finally {
      apiClient.post = originalPost;
    }
  }

  it("makes no POST for an empty op list or an untouched save", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await openvpnService.batchConfigure("vtun0", []), { success: true });
      const loaded = FULL_SERVER(CAPS15);
      assert.deepEqual(await openvpnService.updateInterface(loaded, openvpnForm(loaded), CAPS15), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await openvpnService.batchConfigure("vtun0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/openvpn/batch", { interface: "vtun0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error of a rejected commit", async () => {
    await withPost({ success: false, error: "Must specify \"remote-host\" in client mode" }, async () => {
      await assert.rejects(
        openvpnService.batchConfigure("vtun0", [{ op: "set_interface_disable" }]),
        (err: { message: string }) => err.message === "Must specify \"remote-host\" in client mode",
      );
    });
    await withPost({ success: false }, async () => {
      await assert.rejects(
        openvpnService.batchConfigure("vtun0", [{ op: "set_interface_disable" }]),
        (err: { message: string }) => err.message === "",
      );
    });
  });
});

/** A server with every section filled, in a state the given device commits. */
function FULL_SERVER(caps: OpenvpnCapabilities): OpenvpnInterface {
  const v15 = caps === CAPS15;
  return server(
    {
      description: "site: hq",
      disabled: true,
      device_type: "tap",
      protocol: "tcp-passive",
      vrf: "T-red",
      ip_version: v15 ? "dual-stack" : null,
      persistent_tunnel: true,
      use_lzo_compression: true,
      replace_default_route: { local: "x" },
      offload_dco: true,
      openvpn_options: ["--persist-key", "--float"],
      local_host: v15 ? null : "192.0.2.10",
      local_port: "1194",
      keep_alive: { failure_count: "5", interval: "20" },
      encryption: v15
        ? { cipher: null, ncp_ciphers: [], data_ciphers: ["aes256gcm", "aes128gcm"], data_ciphers_fallback: null }
        : { cipher: "aes256", ncp_ciphers: ["aes256gcm"], data_ciphers: [], data_ciphers_fallback: null },
      hash: "sha512",
      tls: {
        auth_key: null, ca_certificates: ["T-ca", "T-ca2"], certificate: "T-srv", crypt_key: "T-tc", dh_params: "T-dh",
        peer_fingerprints: [FP1, FP2], role: null, tls_version_min: "1.2",
      },
      ip: {
        adjust_mss: "clamp-mss-to-pmtu", arp_cache_timeout: "300", disable_arp_filter: true, disable_forwarding: true,
        enable_arp_accept: true, enable_arp_announce: true, enable_arp_ignore: true, enable_directed_broadcast: true,
        enable_proxy_arp: true, proxy_arp_pvlan: true, source_validation: "strict",
      },
      ipv6: {
        accept_dad: "2", address_autoconf: true, address_eui64: ["2001:db8:1::/64", "2001:db8:2::/64"],
        address_no_default_link_local: true, address_interface_identifier: v15 ? "::1:2" : null, adjust_mss: "1400",
        base_reachable_time: "60", disable_forwarding: true, dup_addr_detect_transmits: "2", source_validation: "loose",
      },
      mirror_configured: true,
      mirror_ingress: "dum92",
      mirror_egress: "dum93",
    },
    {
      subnet: ["10.8.0.0/24", "2001:db8:8::/64"],
      topology: "subnet",
      domain_name: "example.com",
      max_connections: "250",
      name_server: ["192.0.2.53"],
      reject_unconfigured_clients: true,
      push_route: [{ route: "10.9.0.0/24", metric: "10" }, { route: "2001:db8:9::/48", metric: null }],
      bridge: { gateway: "192.0.2.1", start: "192.0.2.100", stop: "192.0.2.200", subnet_mask: "255.255.255.0", disable: true },
      client_ipv6_pool: { base: "2001:db8:8::1000/112", disable: true },
      clients: [
        { name: "client1", disable: true, ip: ["2001:db8:8::5"], push_route: ["10.20.0.0/24"], subnet: ["10.30.0.0/24", "2001:db8:30::/64"] },
        { name: "client2", disable: false, ip: [], push_route: [], subnet: [] },
      ],
      mfa_totp: { challenge: "disable", digits: "8", drift: "5", slop: "60", step: "60" },
    },
  );
}

/** A site-to-site tunnel with its own leaves filled, in a state the given device commits. */
function FULL_S2S(caps: OpenvpnCapabilities): OpenvpnInterface {
  return s2sPsk(caps, {
    local_addresses: [{ address: "10.255.0.1", subnet_mask: null }, { address: "2001:db8::1", subnet_mask: null }],
    remote_address: ["10.255.0.2", "2001:db8::2"],
    local_host: "192.0.2.10",
    local_port: "1194",
    remote_host: ["peer.example.com"],
    remote_port: "1195",
    redirect: "dum93",
    authentication: { username: "user1", password: MASKED_SECRET },
  });
}

describe("op coverage of the two full fixtures", () => {
  it("clears a full server leaf by leaf without one op of the other version", () => {
    for (const caps of BOTH) {
      const loaded = FULL_SERVER(caps);
      // What is left is the least a server holds: its mode, one subnet, a CA and a certificate.
      const least = openvpnForm(server({ device_type: "tap" }));
      assert.deepEqual([least.server_subnets, least.tls_ca_certificates, least.tls_certificate], [["10.8.0.0/24"], ["T-ca"], "T-srv"]);
      const ops = names(saved(loaded, least, caps, caps.version));
      const other = caps === CAPS15 ? OPS_1_4_ONLY : OPS_1_5_ONLY;
      assert.deepEqual(ops.filter((n) => other.includes(n)), [], caps.version);
      for (const section of ["delete_replace_default_route", "delete_offload", "delete_keep_alive", "delete_ip_settings", "delete_ipv6_settings", "delete_mirror", "delete_server_bridge", "delete_server_client_ipv6_pool", "delete_server_mfa", "delete_openvpn_options"]) {
        assert.equal(ops.includes(section), true, `${caps.version} ${section}`);
      }
      assert.equal(ops.some((n) => n.startsWith("set_")), false);
    }
  });
});

describe("form patches", () => {
  const start = (): OpenvpnForm => ({
    ...openvpnForm(server({}, { clients: [{ name: "c1", disable: false, ip: [], push_route: [], subnet: [] }] })),
    server_clients: [{ ...NEW_CLIENT, name: "c1", subnet_draft: "10.30.0.0/24", push_route_draft: "10.20.0.0/24" }],
  });

  it("keeps both patches a chip editor sends in one event: the added value, then the cleared add box", () => {
    // Both handlers were made by the same render, so neither sees the other's change.
    let form = start();
    for (const patch of [
      openvpnRowPatch("server_clients", 0, { subnet: ["10.30.0.0/24"] }),
      openvpnRowPatch("server_clients", 0, { subnet_draft: "" }),
      openvpnRowPatch("server_clients", 0, { push_route: ["10.20.0.0/24"] }),
      openvpnRowPatch("server_clients", 0, { push_route_draft: "" }),
    ]) {
      form = applyOpenvpnPatch(form, patch);
    }
    assert.deepEqual(form.server_clients, [
      { ...NEW_CLIENT, name: "c1", subnet: ["10.30.0.0/24"], push_route: ["10.20.0.0/24"] },
    ]);
    assert.deepEqual(saved(server({}, { clients: [{ name: "c1", disable: false, ip: [], push_route: [], subnet: [] }] }), form, CAPS14), [
      { op: "set_server_client_subnet", value: "c1:10.30.0.0/24" },
      { op: "set_server_client_push_route", value: "c1:10.20.0.0/24" },
    ]);
  });

  it("keeps a list value and the cleared add box of a free list", () => {
    let form: OpenvpnForm = { ...start(), drafts: { ...NO_OPENVPN_DRAFTS, remote_host: "b.example.com", openvpn_options: "--float" } };
    form = applyOpenvpnPatch(form, { remote_host: ["b.example.com"] });
    form = applyOpenvpnPatch(form, openvpnDraftPatch("remote_host", ""));
    // Another list's add box, patched from the same render, keeps its text.
    form = applyOpenvpnPatch(form, openvpnDraftPatch("server_subnets", "10.9.0.0/24"));
    assert.deepEqual(form.remote_host, ["b.example.com"]);
    assert.deepEqual(form.drafts, { ...NO_OPENVPN_DRAFTS, openvpn_options: "--float", server_subnets: "10.9.0.0/24" });
  });

  it("adds, edits and removes rows against the latest form", () => {
    let form = start();
    form = applyOpenvpnPatch(form, openvpnRowAdd("server_clients", NEW_CLIENT));
    form = applyOpenvpnPatch(form, openvpnRowAdd("server_clients", NEW_CLIENT));
    form = applyOpenvpnPatch(form, openvpnRowPatch("server_clients", 2, { name: "c3" }));
    form = applyOpenvpnPatch(form, openvpnRowRemove("server_clients", 1));
    assert.deepEqual(form.server_clients.map((row) => row.name), ["c1", "c3"]);
    // An added row is its own object: editing it leaves the template alone.
    assert.equal(NEW_CLIENT.name, "");
    form = applyOpenvpnPatch(form, openvpnRowAdd("local_addresses", { address: "10.0.0.1", subnet_mask: "" }));
    form = applyOpenvpnPatch(form, openvpnRowPatch("local_addresses", 0, { subnet_mask: "255.255.255.0" }));
    form = applyOpenvpnPatch(form, openvpnRowAdd("server_push_routes", { route: "10.9.0.0/24", metric: "" }));
    form = applyOpenvpnPatch(form, openvpnRowPatch("server_push_routes", 0, { metric: "5" }));
    assert.deepEqual(form.local_addresses, [{ address: "10.0.0.1", subnet_mask: "255.255.255.0" }]);
    assert.deepEqual(form.server_push_routes, [{ route: "10.9.0.0/24", metric: "5" }]);
  });
});

describe("every problem of a form (the wizard's steps)", () => {
  const keys = (change: (f: OpenvpnForm) => void, caps: OpenvpnCapabilities | null = CAPS14) =>
    openvpnProblems(null, newForm(change), caps, { existingNames: [] }).map((p) => p.key);

  it("lists a later tab's problem behind an earlier tab's, and the first is the one a save reports", () => {
    const change = (f: OpenvpnForm) => {
      f.mode = "server";
      f.server_max_connections = "0";
    };
    // TLS is checked before the server tab, so the first problem alone would hide the server ones.
    assert.deepEqual(keys(change), ["caRequired", "certificateRequired", "serverSubnetRequired", "maxConnectionsRange"]);
    assert.equal(key(null, CAPS14, change), "caRequired");
    assert.deepEqual(keys(change).map((k) => OPENVPN_PROBLEM_TAB[k]), ["tls", "tls", "server", "server"]);
  });

  it("is empty for a form that saves, and only names the capabilities while they are missing", () => {
    assert.deepEqual(keys(asServer), []);
    assert.deepEqual(keys(asClient, CAPS15), []);
    assert.deepEqual(keys(asServer, null), ["capabilitiesMissing"]);
  });
});

describe("source locks", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const dir = "../../components/openvpn/";
  const clientSource = read("./openvpn.ts");
  const saveOps = read("./openvpn-save-ops.ts");
  const modal = read(`${dir}OpenvpnModal.tsx`);
  const wizard = read(`${dir}OpenvpnWizard.tsx`);
  const exportModal = read(`${dir}ClientExportModal.tsx`);
  const drawer = read(`${dir}OpenvpnDetailsDrawer.tsx`);
  const fields = FIELD_FILES.map((name) => read(`${dir}${name}`));
  const page = read("../../app/vpn/openvpn/page.tsx");
  const screens = [modal, wizard, exportModal, drawer, page, ...fields];

  it("has no refresh call, no version sniffing and no removed op", () => {
    for (const source of [clientSource, saveOps, ...screens]) {
      assert.equal(source.includes("/vyos/config/refresh"), false);
      assert.equal(source.includes("refreshConfig"), false);
      assert.equal(source.includes("version_info"), false);
      assert.equal(source.includes("is_1_5"), false);
      assert.equal(source.includes("clamp_to_pmtu"), false);
      assert.equal(source.includes("?? true"), false);
    }
  });

  it("never names an op no device state can reach", () => {
    for (const op of [
      "delete_mode",
      "delete_server_subnets",
      "delete_authentication_username",
      "delete_authentication_password",
      "delete_server_bridge_start",
      "delete_server_bridge_stop",
      "delete_server_client_ip_pool_start",
      "delete_server_client_ip_pool_stop",
      "delete_offload_dco",
      "delete_server_mfa_totp",
    ]) {
      assert.equal(saveOps.includes(`"${op}"`), false, op);
    }
  });

  it("keeps the password input a masked field that cannot truncate", () => {
    const source = fields.find((f) => f.includes('id="openvpn-password"'));
    assert.notEqual(source, undefined);
    const start = source!.indexOf('id="openvpn-password"');
    const input = source!.slice(start, source!.indexOf("/>", start));
    assert.match(source!.slice(0, start), /<SecretInput\s+$/);
    assert.equal(input.includes("maxLength"), false);
    assert.equal(input.includes("form.password_stored ?"), true);
  });

  it("reads lists, defaults, ranges and gates from the capabilities", () => {
    for (const source of screens) {
      assert.equal(source.includes('type="number"'), false);
      assert.equal(source.includes("<SelectItem value=\""), false);
      for (const literal of ['"aes256', '"sha256"', '"net30"', '"1194"', '"tcp-', '"udp"']) {
        assert.equal(source.includes(literal), false, literal);
      }
    }
    // A capability list never falls back to a hand-written one.
    for (const source of [modal, wizard, ...fields]) assert.equal(source.includes("?? ["), false);
    const all = fields.join("\n");
    for (const leaf of ["device_type", "mode", "protocol", "ip_version", "cipher", "ncp_cipher", "data_cipher", "data_cipher_fallback", "hash", "tls_role", "tls_version_min", "server_topology", "mfa_totp_challenge"]) {
      assert.equal(all.includes(`openvpnValues(capabilities, "${leaf}")`), true, leaf);
    }
    // The IP tab is the section every interface type shares: it takes the served lists and ranges whole.
    const ipTab = read(`${dir}OpenvpnIpFields.tsx`);
    assert.equal(ipTab.includes("values: capabilities.values,"), true);
    assert.equal(ipTab.includes("ranges: capabilities.ranges,"), true);
    assert.equal(ipTab.includes("supports: { ipv6_interface_identifier: shows.interfaceIdentifier },"), true);
    assert.equal(ipTab.includes("<IpFields") && ipTab.includes("<MirrorFields"), true);
    const sharedIp = ["adjust_mss", "arp_cache_timeout", "base_reachable_time", "dup_addr_detect_transmits"];
    for (const leaf of Object.keys(CAPS15.ranges).filter((name) => !sharedIp.includes(name))) {
      assert.equal(all.includes(`"${leaf}"`), true, leaf);
    }
    for (const leaf of Object.keys(CAPS15.defaults)) assert.equal(all.includes(`"${leaf}"`), true, leaf);
  });

  it("patches a row, a list and the drafts from the latest form, never from the rendered one", () => {
    for (const source of [modal, wizard]) {
      assert.equal(source.includes("setForm((f) => applyOpenvpnPatch(f, patch));"), true);
    }
    for (const source of fields) {
      // No patch object is built from the form the handler closed over.
      assert.equal(/update\(\s*\{[^)]*\bform\./.test(source), false);
      assert.equal(source.includes("...form.drafts"), false);
    }
    const serverTab = read(`${dir}OpenvpnServerFields.tsx`);
    assert.equal(serverTab.includes('update(openvpnRowPatch("server_clients", index, patch))'), true);
    assert.equal(serverTab.includes('update(openvpnRowPatch("server_push_routes", index, patch))'), true);
    assert.equal(read(`${dir}OpenvpnNetworkFields.tsx`).includes('update(openvpnRowPatch("local_addresses", index, patch))'), true);
    assert.equal(read(`${dir}OpenvpnFieldControls.tsx`).includes("onDraftChange={(typed) => update(openvpnDraftPatch(list, typed))}"), true);
  });

  it("names a mode as the catalog does wherever one is shown", () => {
    assert.equal(read(`${dir}OpenvpnBasicFields.tsx`).includes("{modeLabel(mode)}"), true);
    assert.equal(page.includes('t("delete.mode", { mode: modeLabel(iface.mode) })'), true);
    for (const source of [modal, wizard]) {
      assert.equal(source.includes("const problemText = useOpenvpnProblemText();"), true);
      assert.equal(source.includes("t(`errors.${"), false);
    }
    assert.equal(read(`${dir}OpenvpnFieldControls.tsx`).includes("mode: modeLabel(String(problem.values?.mode"), true);
    for (const source of screens) assert.equal(/mode: (interfaceData|iface|i|form|n)\.mode\b/.test(source), false);
  });

  it("uses the controls the interface dialogs share, and copies none", () => {
    const controls = read(`${dir}OpenvpnFieldControls.tsx`);
    for (const copy of ["function TextField", "function CheckField", "function SelectField", "function ValueChecks"]) {
      for (const source of screens) assert.equal(source.includes(copy), false, copy);
    }
    assert.equal(controls.includes("<Input") || controls.includes("<Checkbox"), false);
    for (const source of screens) {
      assert.equal(source.includes("WirelessFieldControls"), false);
      assert.equal(source.includes("components/interfaces/"), false);
      assert.equal(/STORED_\w+_DOTS = /.test(source), false);
    }
    assert.equal(read(`${dir}OpenvpnNetworkFields.tsx`).includes("placeholder={form.password_stored ? STORED_SECRET_DOTS : undefined}"), true);
  });

  it("frames every dialog the same way", () => {
    for (const source of [modal, wizard, exportModal]) {
      assert.equal(source.includes("if (!next && loading) return;"), true);
      assert.equal(source.includes("onOpenChange={handleOpenChange}"), true);
      assert.equal(source.includes("onOpenChange={onOpenChange}"), false);
      assert.equal(source.includes("<FormErrorLine message={error} />"), true);
      assert.equal(source.includes("max-h-[85vh] overflow-y-auto"), true);
    }
    for (const source of screens) {
      assert.equal(source.includes("instanceof Error"), false);
      assert.equal(source.includes(".catch(() => {})"), false);
      assert.equal(source.includes("ScrollArea"), false);
    }
    for (const source of [modal, wizard]) assert.equal(source.includes("<form noValidate"), true);
    assert.equal(modal.includes("openvpnProblem(original, form, capabilities, { existingNames })"), true);
    assert.equal(modal.includes("setTab(OPENVPN_PROBLEM_TAB[issue.key]);"), true);
    // The wizard reads every problem, so Next stops on the current step's even when a later tab's comes first.
    assert.equal(wizard.includes("wizardStepProblem(openvpnProblems(null, form, capabilities, { existingNames }), step)"), true);
    assert.equal(wizard.includes("TAB_STEP[OPENVPN_PROBLEM_TAB[problem.key]]"), true);
    assert.equal(wizard.includes("openvpnProblem("), false);
    // A failed load of the export lists has its own line beside the form's.
    assert.equal(exportModal.includes("<FormErrorLine message={loadError} />"), true);
    assert.equal(exportModal.includes('setLoadError(caughtMessage(err, t("export.loadFailed")))'), true);
    assert.equal(modal.includes("openvpnService.updateInterface(original, form, capabilities)"), true);
    assert.equal(wizard.includes("openvpnService.createInterface(form, capabilities)"), true);
    assert.equal(modal.includes("lockedIdentity("), true);
    assert.equal(modal.includes("modalWriteKind("), true);
  });

  it("keeps every component file within reach of one read", () => {
    for (const source of [modal, wizard, exportModal, drawer, ...fields]) {
      assert.equal(source.split("\n").length <= 620, true);
    }
  });

  it("downloads the profile through the shared helper", () => {
    assert.equal(exportModal.includes("downloadText("), true);
    assert.equal(exportModal.includes("createObjectURL"), false);
    assert.equal(exportModal.includes("isExportRemoteHost("), true);
  });

  it("shows the password only as set or not set", () => {
    assert.equal(drawer.includes("authentication?.password ?"), true);
    assert.equal(drawer.includes("{interfaceData.authentication.password}"), false);
  });

  it("remounts every dialog per open, reloads with a device re-read and locks rows while it runs", () => {
    for (const [mount, keyName] of [["<OpenvpnWizard", "wizardKey"], ["<OpenvpnModal", "modalKey"], ["<ClientExportModal", "exportKey"]]) {
      const at = page.indexOf(mount);
      assert.notEqual(at, -1, mount);
      assert.equal(page.slice(at, at + 80).includes(`key={${keyName}}`), true, mount);
    }
    assert.equal(page.includes("openvpnService.getConfig(refresh)"), true);
    assert.equal(page.includes("onSuccess={reload}"), true);
    assert.equal(page.split("disabled={refreshing}").length >= 3, true);
    // The delete is the shared page confirm.
    assert.equal(page.includes("<PageConfirmDialog"), true);
    assert.equal(page.includes("<FormErrorLine message={error} />"), true);
  });

  it("has a message for every problem, in both locales and in the same order", () => {
    const en = JSON.parse(read("../../../messages/en/openvpn.json"));
    const zh = JSON.parse(read("../../../messages/zh-CN/openvpn.json"));
    const flat = (value: unknown, prefix = ""): string[] =>
      value && typeof value === "object"
        ? Object.entries(value).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k))
        : [prefix];
    assert.deepEqual(flat(zh), flat(en));
    // The name, capabilities, mask and description problems reuse the shared common messages, adjust-mss the shared IP section's.
    const adjustMss = ["ipAdjustMssInvalid", "ipv6AdjustMssInvalid"];
    const elsewhere = ["nameRequired", "capabilitiesMissing", "secretIsMask", "secretContainsMask", ...adjustMss];
    const expected = Object.keys(OPENVPN_PROBLEM_TAB).filter((k) => !elsewhere.includes(k) && !isDescriptionProblem(k));
    const ethernet = JSON.parse(read("../../../messages/en/ethernet.json"));
    for (const k of adjustMss) assert.match(ethernet.errors[k], /\{min\}.*\{max\}.*\{keywords\}/, k);
    assert.deepEqual(Object.keys(en.errors).filter((k) => expected.includes(k)).sort(), [...expected].sort());
    for (const locale of [en, zh]) {
      for (const [problemKey, placeholders] of Object.entries(PROBLEM_PLACEHOLDERS)) {
        const found = [...String(locale.errors[problemKey]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        assert.deepEqual(found, [...placeholders].sort(), problemKey);
      }
    }
  });
});
