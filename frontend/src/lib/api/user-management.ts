import { apiClient } from "./client";

// ============================================================================
// TypeScript Interfaces (matching backend Pydantic models)
// ============================================================================

export interface UserListItem {
  id: string;
  name: string | null;
  email: string;
  email_verified: boolean;
  created_at: string;
  site_role: SiteRole; // ADMIN or VIEWER
  instance_count: number;
  sso_role_managed?: boolean; // signs in via a role-mapping-enabled provider
}

export interface UserDetail {
  id: string;
  name: string | null;
  email: string;
  email_verified: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateUserRequest {
  name?: string | null;
  email: string;
  password: string; // min 8 characters
  site_role: SiteRole; // ADMIN or VIEWER
}

export interface UpdateUserRequest {
  /** Null clears the name; the backend keeps the stored one when the field is left out. */
  name?: string | null;
  email?: string;
  site_role?: SiteRole; // ADMIN or VIEWER
}

export interface FeaturePermission {
  feature: FeatureGroup;
  can_edit: boolean;
  can_view: boolean;
}

export interface UserInstanceAssignment {
  id: string;
  user_id: string;
  instance_id: string | null; // null for a whole-site grant
  instance_name: string | null;
  site_id: string; // instance's site, or the granted site
  site_name: string;
  is_site_grant: boolean; // true when this grants the whole site
  role: InstanceRole; // ADMIN, OPERATOR, or VIEWER
  feature_permissions: FeaturePermission[]; // Only used for OPERATOR/VIEWER
  assigned_at: string;
  assigned_by: string;
}

export interface AssignUserRequest {
  user_id: string;
  instance_ids?: string[]; // specific instances
  site_ids?: string[]; // whole sites (cover all instances, incl. future)
  role: InstanceRole; // ADMIN, OPERATOR, or VIEWER
  feature_permissions?: FeaturePermission[]; // Only for OPERATOR/VIEWER roles
}

export interface InstanceUserListItem {
  user_id: string;
  user_name: string | null;
  user_email: string;
  role: string; // Instance role: ADMIN, OPERATOR, or VIEWER
  feature_permissions?: FeaturePermission[] | null; // Only for OPERATOR/VIEWER
}

export interface MyPermissionsResponse {
  has_active_session: boolean;
  /** The instance the answer is for; null without a router session. */
  instance_id: string | null;
  permissions: Record<string, string>; // FeatureGroup -> PermissionLevel
}

// ============================================================================
// Enums (matching backend RBAC system)
// ============================================================================

// Site-level roles (platform-wide)
export enum SiteRole {
  ADMIN = "ADMIN",   // Can manage sites, instances, and users
  VIEWER = "VIEWER",  // Read-only access
}

// Instance-level roles
export enum InstanceRole {
  ADMIN = "ADMIN",      // Full access to all features
  OPERATOR = "OPERATOR", // Can edit specific features
  VIEWER = "VIEWER",    // Can view specific features
}

// Permission levels (matching backend)
export enum PermissionLevel {
  NONE = "NONE",
  READ = "READ",
  WRITE = "WRITE",
}

// Features available for granular permissions (OPERATOR/VIEWER)
export enum FeatureGroup {
  // Legacy/Parent features (for backward compatibility)
  FIREWALL = "FIREWALL",
  NAT = "NAT",
  NAT64 = "NAT64",
  NAT66 = "NAT66",
  DHCP = "DHCP",
  INTERFACES = "INTERFACES",

  // Firewall sub-features (page-level permissions)
  FIREWALL_GROUPS = "FIREWALL_GROUPS",
  FIREWALL_POLICIES = "FIREWALL_POLICIES",
  FIREWALL_ZONES = "FIREWALL_ZONES",
  FIREWALL_GLOBAL_OPTIONS = "FIREWALL_GLOBAL_OPTIONS",
  FIREWALL_BRIDGE = "FIREWALL_BRIDGE",
  FIREWALL_FLOWTABLES = "FIREWALL_FLOWTABLES",

  // Network features
  NETWORK = "NETWORK",
  VRF = "VRF",
  LOAD_BALANCING = "LOAD_BALANCING",

  // Service features
  SERVICE = "SERVICE",
  BROADCAST_RELAY = "BROADCAST_RELAY",
  CONFIG_SYNC = "CONFIG_SYNC",
  CONNTRACK_SYNC = "CONNTRACK_SYNC",
  CONSOLE_SERVER = "CONSOLE_SERVER",
  DHCP_RELAY = "DHCP_RELAY",
  DHCPV6_RELAY = "DHCPV6_RELAY",
  DHCPV6_SERVER = "DHCPV6_SERVER",
  DNS_FORWARDING = "DNS_FORWARDING",
  DNS_DYNAMIC = "DNS_DYNAMIC",
  WEBPROXY = "WEBPROXY",
  EVENT_HANDLER = "EVENT_HANDLER",
  HTTPS = "HTTPS",
  IPOE_SERVER = "IPOE_SERVER",
  LLDP = "LLDP",
  MDNS = "MDNS",
  NDP_PROXY = "NDP_PROXY",
  NTP = "NTP",
  ROUTER_ADVERT = "ROUTER_ADVERT",
  SALT_MINION = "SALT_MINION",
  SERVICE_MONITORING = "SERVICE_MONITORING",
  SLA = "SLA",
  SNMP = "SNMP",
  SSH = "SSH",
  SURICATA = "SURICATA",
  TFTP_SERVER = "TFTP_SERVER",
  QOS = "QOS",
  CONTAINER = "CONTAINER",

  // VPN features
  VPN = "VPN",
  IPSEC = "IPSEC",
  WIREGUARD = "WIREGUARD",
  L2TP = "L2TP",
  OPENVPN = "OPENVPN",
  PPPOE = "PPPOE",
  SSTPC = "SSTPC",

  // PKI
  PKI = "PKI",

  // VXLAN
  VXLAN = "VXLAN",

  // Tunnel
  TUNNEL = "TUNNEL",

  // Interface sub-types
  BONDING = "BONDING",
  BRIDGE = "BRIDGE",
  DUMMY = "DUMMY",
  ETHERNET = "ETHERNET",
  VLAN = "VLAN",
  GENEVE = "GENEVE",
  INPUT_IFACE = "INPUT_IFACE",
  LOOPBACK = "LOOPBACK",
  MACSEC = "MACSEC",
  PSEUDO_ETHERNET = "PSEUDO_ETHERNET",
  VIRTUAL_ETHERNET = "VIRTUAL_ETHERNET",
  VPP = "VPP",
  VTI = "VTI",
  WIRELESS = "WIRELESS",
  WWAN = "WWAN",

  // Routing features (three-level hierarchy)
  ROUTING = "ROUTING",
  UNICAST_PROTOCOLS = "UNICAST_PROTOCOLS",
  BGP = "BGP",
  OSPF = "OSPF",
  OSPFV3 = "OSPFV3",
  ISIS = "ISIS",
  OPENFABRIC = "OPENFABRIC",
  RIP = "RIP",
  RIPNG = "RIPNG",
  BABEL = "BABEL",

  // Other features
  STATIC_ROUTES = "STATIC_ROUTES",
  FAILOVER = "FAILOVER",

  // Routing Infrastructure
  ROUTING_INFRASTRUCTURE = "ROUTING_INFRASTRUCTURE",
  BFD = "BFD",
  MPLS = "MPLS",
  SEGMENT_ROUTING = "SEGMENT_ROUTING",
  NHRP = "NHRP",
  RPKI = "RPKI",
  TRAFFIC_ENGINEERING = "TRAFFIC_ENGINEERING",

  // Routing Policies
  ROUTING_POLICIES = "ROUTING_POLICIES",
  ACCESS_LIST = "ACCESS_LIST",
  PREFIX_LIST = "PREFIX_LIST",
  ROUTE_POLICY = "ROUTE_POLICY",
  ROUTE_MAP = "ROUTE_MAP",
  LOCAL_ROUTE = "LOCAL_ROUTE",
  BGP_AS_PATH = "BGP_AS_PATH",
  BGP_COMMUNITY = "BGP_COMMUNITY",
  BGP_EXTENDED_COMMUNITY = "BGP_EXTENDED_COMMUNITY",
  BGP_LARGE_COMMUNITY = "BGP_LARGE_COMMUNITY",

  // Multicast
  MULTICAST = "MULTICAST",
  IGMP_PROXY = "IGMP_PROXY",
  PIM = "PIM",
  PIM6 = "PIM6",

  SYSTEM = "SYSTEM",
  CONFIGURATION = "CONFIGURATION",
  MONITORING = "MONITORING",
  SSH_CONSOLE = "SSH_CONSOLE",
  DASHBOARD = "DASHBOARD",
  SITES_INSTANCES = "SITES_INSTANCES",
  USER_MANAGEMENT = "USER_MANAGEMENT",
  POWER = "POWER",
  HIGH_AVAILABILITY = "HIGH_AVAILABILITY",
}

// ============================================================================
// User Management Service
// ============================================================================

export class UserManagementService {
  // ==========================================================================
  // Permissions Endpoint (available to all authenticated users)
  // ==========================================================================

  /**
   * Get the current user's permissions for their active instance.
   * Available to any authenticated user (not admin-only).
   */
  async getMyPermissions(): Promise<MyPermissionsResponse> {
    return apiClient.get<MyPermissionsResponse>("/user-management/my-permissions");
  }

  // ==========================================================================
  // User Endpoints
  // ==========================================================================

  /**
   * Get list of all users with their instance counts and roles
   * ADMIN only
   */
  async listUsers(): Promise<UserListItem[]> {
    return apiClient.get<UserListItem[]>("/user-management/users");
  }

  /**
   * Get detailed information about a specific user
   * ADMIN only
   */
  async getUser(userId: string): Promise<UserDetail> {
    return apiClient.get<UserDetail>(`/user-management/users/${encodeURIComponent(userId)}`);
  }

  /**
   * Get all instance assignments for a user
   * ADMIN only
   */
  async getUserAssignments(userId: string): Promise<UserInstanceAssignment[]> {
    return apiClient.get<UserInstanceAssignment[]>(
      `/user-management/users/${encodeURIComponent(userId)}/assignments`
    );
  }

  /**
   * Create a new user
   * ADMIN only
   */
  async createUser(data: CreateUserRequest): Promise<UserDetail> {
    return apiClient.post<UserDetail>("/user-management/users", data);
  }

  /**
   * Update an existing user
   * ADMIN only
   */
  async updateUser(userId: string, data: UpdateUserRequest): Promise<UserDetail> {
    return apiClient.put<UserDetail>(`/user-management/users/${encodeURIComponent(userId)}`, data);
  }

  /**
   * Delete a user
   * ADMIN only
   */
  async deleteUser(userId: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete<{ success: boolean; message: string }>(
      `/user-management/users/${encodeURIComponent(userId)}`
    );
  }

  // ==========================================================================
  // Assignment Endpoints
  // ==========================================================================

  /**
   * Assign a user to instance(s) with role(s)
   * Can assign to multiple instances at once
   * ADMIN only
   */
  async assignUser(data: AssignUserRequest): Promise<{ success: boolean; assignments_created: number }> {
    return apiClient.post<{ success: boolean; assignments_created: number }>(
      "/user-management/assignments",
      data
    );
  }

  /**
   * Remove a user's assignment (revoke access to instance)
   * ADMIN only
   */
  async removeAssignment(assignmentId: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete<{ success: boolean; message: string }>(
      `/user-management/assignments/${encodeURIComponent(assignmentId)}`
    );
  }

  // ==========================================================================
  // Instance User Endpoints
  // ==========================================================================

  /**
   * Get all users with access to a specific instance
   * ADMIN only
   */
  async getInstanceUsers(instanceId: string): Promise<InstanceUserListItem[]> {
    return apiClient.get<InstanceUserListItem[]>(
      `/user-management/instances/${encodeURIComponent(instanceId)}/users`
    );
  }
}

export const userManagementService = new UserManagementService();
