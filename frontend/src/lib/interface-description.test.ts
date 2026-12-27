import assert from "node:assert/strict";
import { it } from "node:test";
import type { EthernetConfigResponse } from "@/lib/api/types/ethernet";
import { interfaceDescription } from "./interface-description";

it("finds the description of an interface and of a VLAN", () => {
  const config = {
    interfaces: [
      { name: "eth0", description: "WAN", vif: [{ vlan_id: "10", description: "Guests" }, { vlan_id: "20", description: null }] },
      { name: "eth1", description: null },
    ],
  } as unknown as EthernetConfigResponse;
  assert.equal(interfaceDescription("eth0", config), "WAN");
  assert.equal(interfaceDescription("eth0.10", config), "Guests");
  for (const name of ["eth0.20", "eth0.30", "eth1", "eth1.10", "wg0"]) {
    assert.equal(interfaceDescription(name, config), undefined, name);
  }
  assert.equal(interfaceDescription("eth0", null), undefined);
});
