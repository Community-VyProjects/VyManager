import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  administrationTabFromSearch,
  bgpTabFromSearch,
  conntrackSectionFromSearch,
  containerTabFromSearch,
  dhcpServerTabFromSearch,
  instanceEditorTabFromSearch,
  instanceEditorToOpen,
  administrationPathAfterEditorClose,
  pkiTabFromSearch,
  shownSection,
  staticRouteTabFromSearch,
} from "./query-tabs";

function params(record: Record<string, string>): (key: string) => string | null {
  return (key) => record[key] ?? null;
}

describe("pkiTabFromSearch", () => {
  it("reads each tab nav and search emit, and ignores unknown values", () => {
    for (const tab of ["certificates", "ca", "keypairs", "dh", "openssh", "openvpn", "x509"]) {
      assert.equal(pkiTabFromSearch(params({ tab })), tab);
    }
    assert.equal(pkiTabFromSearch(params({ tab: "keys" })), null);
    assert.equal(pkiTabFromSearch(params({ section: "ca" })), null);
    assert.equal(pkiTabFromSearch(params({})), null);
  });
});

describe("staticRouteTabFromSearch", () => {
  it("reads section as nav and search emit it", () => {
    assert.equal(staticRouteTabFromSearch(params({ section: "arp" })), "arp");
    assert.equal(staticRouteTabFromSearch(params({ section: "mroute" })), "mroute");
    assert.equal(staticRouteTabFromSearch(params({ section: "tables" })), "tables");
  });

  it("falls back to tab when section is absent", () => {
    assert.equal(staticRouteTabFromSearch(params({ tab: "neighbor-proxy" })), "neighbor-proxy");
  });

  it("prefers section over tab", () => {
    assert.equal(
      staticRouteTabFromSearch(params({ section: "arp", tab: "routes" })),
      "arp",
    );
  });

  it("ignores unknown values", () => {
    assert.equal(staticRouteTabFromSearch(params({ section: "overview" })), null);
    assert.equal(staticRouteTabFromSearch(params({})), null);
  });
});

describe("bgpTabFromSearch", () => {
  it("reads tab as nav emits it", () => {
    assert.equal(bgpTabFromSearch(params({ tab: "neighbors" })), "neighbors");
    assert.equal(bgpTabFromSearch(params({ tab: "peer-groups" })), "peer-groups");
    assert.equal(bgpTabFromSearch(params({ tab: "bmp" })), "bmp");
  });

  it("does not treat section as a BGP tab", () => {
    assert.equal(bgpTabFromSearch(params({ section: "neighbors" })), null);
  });

  it("ignores unknown tabs", () => {
    assert.equal(bgpTabFromSearch(params({ tab: "arp" })), null);
  });
});

describe("containerTabFromSearch", () => {
  it("maps nav running to the containers tab", () => {
    assert.equal(containerTabFromSearch(params({ tab: "running" })), "containers");
  });

  it("reads images and networks as nav emits them", () => {
    assert.equal(containerTabFromSearch(params({ tab: "images" })), "images");
    assert.equal(containerTabFromSearch(params({ tab: "networks" })), "networks");
  });

  it("ignores unknown tabs", () => {
    assert.equal(containerTabFromSearch(params({ tab: "overview" })), null);
    assert.equal(containerTabFromSearch(params({})), null);
  });
});

describe("dhcpServerTabFromSearch", () => {
  it("reads section as nav and search emit it", () => {
    for (const tab of ["subnets", "ranges", "static", "leases"]) {
      assert.equal(dhcpServerTabFromSearch(params({ section: tab })), tab);
    }
  });

  it("ignores unknown sections and the tab name", () => {
    assert.equal(dhcpServerTabFromSearch(params({ section: "overview" })), null);
    assert.equal(dhcpServerTabFromSearch(params({ tab: "leases" })), null);
    assert.equal(dhcpServerTabFromSearch(params({})), null);
  });
});

describe("conntrackSectionFromSearch", () => {
  it("reads section as search emits it", () => {
    assert.equal(conntrackSectionFromSearch(params({ section: "table-sizes" })), "table-sizes");
    assert.equal(conntrackSectionFromSearch(params({ section: "tcp-settings" })), "tcp-settings");
  });

  it("ignores unknown sections", () => {
    assert.equal(conntrackSectionFromSearch(params({ section: "ignore" })), null);
    assert.equal(conntrackSectionFromSearch(params({ tab: "conntrack" })), null);
  });
});

describe("administrationTabFromSearch", () => {
  it("reads section as nav emits it", () => {
    assert.equal(administrationTabFromSearch(params({ section: "users" })), "users");
    assert.equal(administrationTabFromSearch(params({ section: "instance" })), "instance");
    assert.equal(administrationTabFromSearch(params({ section: "backup" })), "backup");
  });

  it("maps Site Manager aliases", () => {
    assert.equal(administrationTabFromSearch(params({ section: "user-management" })), "users");
    assert.equal(administrationTabFromSearch(params({ section: "api-tokens" })), "tokens");
  });

  it("falls back to tab when section is absent", () => {
    assert.equal(administrationTabFromSearch(params({ tab: "authentication" })), "authentication");
  });

  it("ignores unknown values", () => {
    assert.equal(administrationTabFromSearch(params({ section: "sites" })), null);
    assert.equal(administrationTabFromSearch(params({})), null);
  });
});

describe("instanceEditorTabFromSearch", () => {
  it("reads the appliance SSH setup tab", () => {
    assert.equal(instanceEditorTabFromSearch(params({ edit: "ssh" })), "ssh");
    assert.equal(instanceEditorTabFromSearch(params({ edit: "basic" })), "basic");
    assert.equal(instanceEditorTabFromSearch(params({ edit: "connection" })), "connection");
  });

  it("ignores unknown editor tabs", () => {
    assert.equal(instanceEditorTabFromSearch(params({ edit: "sites" })), null);
    assert.equal(instanceEditorTabFromSearch(params({ section: "ssh" })), null);
    assert.equal(instanceEditorTabFromSearch(params({})), null);
  });
});

describe("instanceEditorToOpen", () => {
  it("opens the SSH tab once the instance has loaded", () => {
    assert.equal(instanceEditorToOpen("ssh", true, null), "ssh");
  });

  it("waits for the instance and does not reopen the same query", () => {
    assert.equal(instanceEditorToOpen("ssh", false, null), null);
    assert.equal(instanceEditorToOpen("ssh", true, "ssh"), null);
    assert.equal(instanceEditorToOpen(null, true, null), null);
  });
});

describe("administrationPathAfterEditorClose", () => {
  it("removes edit and keeps the instance section", () => {
    assert.equal(
      administrationPathAfterEditorClose("section=instance&edit=ssh"),
      "/administration?section=instance",
    );
  });

  it("drops a lone editor query", () => {
    assert.equal(administrationPathAfterEditorClose("edit=ssh"), "/administration");
  });
});

describe("shownSection", () => {
  const shown = ["bgp", "ospf", "rip"] as const;

  it("opens on the section the link names, or on the first when it names none or one that is not shown", () => {
    assert.equal(shownSection(shown, "ospf", "protocol=ospf", null), "ospf");
    assert.equal(shownSection(shown, null, "", null), "bgp");
    assert.equal(shownSection(shown, "babel", "protocol=babel", null), "bgp");
  });

  it("keeps a click while the link is still the one it was then, so the link does not take the selection back", () => {
    assert.equal(shownSection(shown, "ospf", "protocol=ospf", { link: "protocol=ospf", id: "rip" }), "rip");
    assert.equal(shownSection(shown, null, "", { link: "", id: "rip" }), "rip");
  });

  it("follows the link again once it names another section", () => {
    assert.equal(shownSection(shown, "bgp", "protocol=bgp", { link: "protocol=ospf", id: "rip" }), "bgp");
    assert.equal(shownSection(shown, null, "", { link: "protocol=ospf", id: "rip" }), "bgp");
  });

  it("follows a later link that names the same section beside another parameter", () => {
    // Clicked OSPF at ?protocol=bgp; a link to ?protocol=bgp&tab=neighbors is a new link, not the old one.
    const pick = { link: "protocol=bgp", id: "ospf" } as const;
    assert.equal(shownSection(shown, "bgp", "protocol=bgp", pick), "ospf");
    assert.equal(shownSection(shown, "bgp", "protocol=bgp&tab=neighbors", pick), "bgp");
    assert.equal(shownSection(shown, null, "tab=neighbors", { link: "", id: "rip" }), "bgp");
  });

  it("never shows a section that is not offered, and nothing when none is", () => {
    assert.equal(shownSection(["bgp"] as const, "bgp", "protocol=bgp", { link: "protocol=bgp", id: "rip" as "bgp" }), "bgp");
    assert.equal(shownSection([], "bgp", "protocol=bgp", null), null);
  });
});
