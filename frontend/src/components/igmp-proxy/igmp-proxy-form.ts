/** The role an interface has when its `role` leaf is unset (lab val_help: downstream is the default). */
export const IGMP_DEFAULT_ROLE = "downstream";

/** The role only one interface may have. */
export const IGMP_UPSTREAM_ROLE = "upstream";

/** The role the router applies: the stored leaf, or the default when it is unset. */
export function igmpEffectiveRole(role: string | null): string {
  return role || IGMP_DEFAULT_ROLE;
}
