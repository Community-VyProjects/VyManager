// Declarative schema for VRF configuration editors.
//
// Each field maps to a backend batch op (set_<op> / delete_<op>) and a path in
// the feature's raw_config used to read the current value. The generic
// SchemaEditor renders these and emits the right batch operations.

import type { VrfDhcpValues } from "@/lib/api/vrf";
import type {
  SchemaCheckIssue,
  SchemaField,
  SchemaFieldKind,
  SchemaRaw,
  SchemaSection,
} from "@/lib/api/vrf-schema-save-ops";

/** A field with its control. `K` is the service's range keys: a `number` field names the one that bounds it. */
export type FieldSpec<K extends string> = SchemaField<K> & {
  /** Display label. */
  label: string;
  /** The served value list a `select` offers; the items are the CLI values. */
  valuesKey?: keyof VrfDhcpValues;
  /** The value of a `text` field is a router interface name: it renders a picker. */
  interface?: boolean;
  /** The value of a `text` field names a client class of the same DHCP server: it renders a picker. */
  clientClass?: boolean;
  /** The value of a `text` field names a PKI object of this list: it renders a picker. */
  pki?: "cas" | "storedCertificates";
};

/** What a field holds, with the served list of a `select`. */
export type FieldKind<K extends string> = SchemaFieldKind<K> & Pick<FieldSpec<K>, "valuesKey">;

export interface SectionSpec<K extends string> extends SchemaSection<K> {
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
  /** The whole op that deletes the last entity, where the device refuses the empty node its own delete would leave. */
  lastDeleteOp?: string;
  /** Why the commit would refuse a delete of this entity; `parent` is the stored node that holds the list. */
  deleteCheck?: (id: string, parent: SchemaRaw) => SchemaCheckIssue | null;
  /** Per-entity flat fields. */
  schema: SectionSpec<K>[];
  /** Placeholder for the new-entity id input. */
  idPlaceholder: string;
  /** Optional nested entity groups (e.g. subnet → range + static-mapping). */
  children?: EntityGroupSpec<K>[];
}
