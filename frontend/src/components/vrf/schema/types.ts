// Declarative schema for VRF configuration editors.
//
// Each field maps to a backend batch op (set_<op> / delete_<op>) and a path in
// the feature's raw_config used to read the current value. The generic
// SchemaEditor renders these and emits the right batch operations.

export type FieldType = "text" | "number" | "select" | "toggle" | "list";

export interface SelectOption {
  value: string;
  label: string;
}

export interface FieldSpec {
  /** Base op name; the editor prefixes `set_`/`delete_`. e.g. "vrf_dhcp_subnet_id". */
  op: string;
  /** Display label. */
  label: string;
  /** A `list` op has one delete, for the whole leaf: a changed list is cleared and set again. */
  type: FieldType;
  /** Keys into the feature raw_config to read the current value/presence. */
  path: string[];
  /** Fixed args inserted after the context and before the value (e.g. ["name-server"] for a DHCP option). */
  args?: string[];
  /** The `number` takes a minus sign (the DHCP time offset). */
  signed?: boolean;
  /** Options for `select`. */
  options?: SelectOption[];
  /** The value of a `text` field is a router interface name: it renders a picker. */
  interface?: boolean;
  /** The value of a `text` field names a client class of the same DHCP server: it renders a picker. */
  clientClass?: boolean;
  /** The value of a `text` field names a PKI object of this list: it renders a picker. */
  pki?: "cas" | "storedCertificates";
}

export interface SectionSpec {
  title: string;
  fields: FieldSpec[];
}

/**
 * A named, repeatable entity (DHCP subnet, DHCPv6 shared network, …).
 * Entities may nest child groups (e.g. subnet → range).
 */
export interface EntityGroupSpec {
  /** Singular label, e.g. "Subnet". */
  label: string;
  /** Key (or nested key path) into the parent raw_config holding the entity map, e.g. "subnet" or ["prefix-delegation","prefix"]. */
  rawKey: string | string[];
  /** Base op for creating/deleting an entity: set_<createOp> / delete_<createOp>. */
  createOp: string;
  /** Per-entity flat fields. */
  schema: SectionSpec[];
  /** Placeholder for the new-entity id input. */
  idPlaceholder: string;
  /** Optional nested entity groups (e.g. subnet → range + static-mapping). */
  children?: EntityGroupSpec[];
}
