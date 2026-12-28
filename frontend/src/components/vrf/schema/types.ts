// Declarative schema for VRF configuration editors.
//
// Each field maps to a backend batch op (set_<op> / delete_<op>) and a path in
// the feature's raw_config used to read the current value. The generic
// SchemaEditor renders these and emits the right batch operations.

import type { VrfDhcpValues } from "@/lib/api/vrf";
import type { SchemaField } from "@/lib/api/vrf-schema-save-ops";

export interface SelectOption {
  value: string;
  label: string;
}

/** A field with its control. `K` is the service's range keys: a `number` field names the one that bounds it. */
export type FieldSpec<K extends string> = SchemaField<K> & {
  /** Display label. */
  label: string;
  /** Options for `select`. */
  options?: SelectOption[];
  /** The served value list a `select` offers instead of `options`; the items are the CLI values. */
  valuesKey?: keyof VrfDhcpValues;
  /** The value of a `text` field is a router interface name: it renders a picker. */
  interface?: boolean;
  /** The value of a `text` field names a client class of the same DHCP server: it renders a picker. */
  clientClass?: boolean;
  /** The value of a `text` field names a PKI object of this list: it renders a picker. */
  pki?: "cas" | "storedCertificates";
};

export interface SectionSpec<K extends string> {
  title: string;
  fields: FieldSpec<K>[];
}

/**
 * A named, repeatable entity (DHCP subnet, DHCPv6 shared network, …).
 * Entities may nest child groups (e.g. subnet → range).
 */
export interface EntityGroupSpec<K extends string> {
  /** Singular label, e.g. "Subnet". */
  label: string;
  /** Key (or nested key path) into the parent raw_config holding the entity map, e.g. "subnet" or ["prefix-delegation","prefix"]. */
  rawKey: string | string[];
  /** Base op for creating/deleting an entity: set_<createOp> / delete_<createOp>. */
  createOp: string;
  /** Per-entity flat fields. */
  schema: SectionSpec<K>[];
  /** Placeholder for the new-entity id input. */
  idPlaceholder: string;
  /** Optional nested entity groups (e.g. subnet → range + static-mapping). */
  children?: EntityGroupSpec<K>[];
}
