import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RPKI_RANGES,
  buildVrfRpkiSaveOps,
  deleteVrfRpkiOps,
  enableVrfRpkiOps,
  vrfRpkiFields,
  vrfRpkiProblem,
  type VrfRpkiCacheFields,
  type VrfRpkiFields,
} from "./vrf-rpki-save-ops";
import { vrfService, type VrfBatchOperation, type VrfRpkiConfig } from "./vrf";

const VRF = "blue";

function cache(partial: Partial<VrfRpkiCacheFields> = {}): VrfRpkiCacheFields {
  return {
    address: "192.0.2.10",
    port: "3323",
    preference: "1",
    sourceAddress: "",
    sshUsername: "",
    sshKey: "",
    ...partial,
  };
}

function fields(partial: Partial<VrfRpkiFields> = {}): VrfRpkiFields {
  return { expire: "", polling: "", retry: "", caches: [], ...partial };
}

const LOADED: VrfRpkiConfig = {
  configured: true,
  cache_servers: [
    {
      address: "192.0.2.10",
      port: 3323,
      preference: 1,
      source_address: "192.0.2.1",
      ssh: { key: "K1", username: "rpki" },
    },
  ],
  expire_interval: 7200,
  polling_period: null,
  retry_interval: 600,
};

describe("vrfRpkiFields", () => {
  it("reads the typed config response", () => {
    assert.deepEqual(vrfRpkiFields(LOADED), {
      expire: "7200",
      polling: "",
      retry: "600",
      caches: [cache({ sourceAddress: "192.0.2.1", sshUsername: "rpki", sshKey: "K1" })],
    });
    assert.deepEqual(vrfRpkiFields(null), fields());
  });
});

describe("buildVrfRpkiSaveOps", () => {
  it("emits nothing for an untouched save", () => {
    const loaded = vrfRpkiFields(LOADED);
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded, vrfRpkiFields(LOADED)), []);
  });

  it("sets a changed leaf and deletes only a cleared one", () => {
    const loaded = vrfRpkiFields(LOADED);
    const edited = vrfRpkiFields(LOADED);
    edited.expire = " 9000 ";
    edited.polling = "300";
    edited.retry = "";
    edited.caches[0].sourceAddress = "";
    edited.caches[0].preference = "2";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded, edited), [
      { op: "set_vrf_rpki_expire_interval", value: "blue,9000" },
      { op: "set_vrf_rpki_polling_period", value: "blue,300" },
      { op: "delete_vrf_rpki_retry_interval", value: "blue" },
      { op: "set_vrf_rpki_cache_preference", value: "blue,192.0.2.10,2" },
      { op: "delete_vrf_rpki_cache_source_address", value: "blue,192.0.2.10" },
    ]);
  });

  it("creates a new cache and deletes a removed one in one batch", () => {
    const loaded = vrfRpkiFields(LOADED);
    const edited = fields({
      expire: "7200",
      retry: "600",
      caches: [cache({ address: " rpki.example.net ", port: "8282", preference: "3" })],
    });
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded, edited), [
      { op: "delete_vrf_rpki_cache", value: "blue,192.0.2.10" },
      { op: "set_vrf_rpki_cache", value: "blue,rpki.example.net" },
      { op: "set_vrf_rpki_cache_port", value: "blue,rpki.example.net,8282" },
      { op: "set_vrf_rpki_cache_preference", value: "blue,rpki.example.net,3" },
    ]);
  });

  it("drops a blank row the user never filled", () => {
    const edited = fields({ caches: [cache({ address: "", port: "", preference: "" })] });
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, fields(), edited), []);
  });

  it("clears SSH by deleting its parent", () => {
    const loaded = vrfRpkiFields(LOADED);
    const edited = vrfRpkiFields(LOADED);
    edited.caches[0].sshKey = "";
    edited.caches[0].sshUsername = " ";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded, edited), [
      { op: "delete_vrf_rpki_cache_ssh", value: "blue,192.0.2.10" },
    ]);
  });

  it("replaces one SSH leaf with a set and adds SSH to a cache", () => {
    const loaded = vrfRpkiFields(LOADED);
    const edited = vrfRpkiFields(LOADED);
    edited.caches[0].sshUsername = "other";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded, edited), [
      { op: "set_vrf_rpki_cache_ssh_username", value: "blue,192.0.2.10,other" },
    ]);
    const plain = fields({ caches: [cache()] });
    const withSsh = fields({ caches: [cache({ sshUsername: "rpki", sshKey: "K1" })] });
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, plain, withSsh), [
      { op: "set_vrf_rpki_cache_ssh_username", value: "blue,192.0.2.10,rpki" },
      { op: "set_vrf_rpki_cache_ssh_key", value: "blue,192.0.2.10,K1" },
    ]);
  });

  it("enable and remove act on the RPKI root", () => {
    assert.deepEqual(enableVrfRpkiOps(VRF), [{ op: "set_vrf_rpki", value: "blue" }]);
    assert.deepEqual(deleteVrfRpkiOps(VRF), [{ op: "delete_vrf_rpki", value: "blue" }]);
  });
});

describe("vrfRpkiProblem", () => {
  it("accepts a valid edit", () => {
    assert.equal(vrfRpkiProblem(vrfRpkiFields(LOADED)), null);
    assert.equal(vrfRpkiProblem(fields({ caches: [cache({ address: "", port: "", preference: "" })] })), null);
  });

  it("requires a name on a row that holds data", () => {
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ address: " " })] })), { key: "cacheNameRequired" });
  });

  it("rejects duplicate names after trim and a comma in a name", () => {
    assert.deepEqual(
      vrfRpkiProblem(fields({ caches: [cache(), cache({ address: " 192.0.2.10 " })] })),
      { key: "cacheNameDuplicate", name: "192.0.2.10" },
    );
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ address: "a,b" })] })), {
      key: "cacheNameComma",
      name: "a,b",
    });
  });

  it("requires port and preference, which the lab commit needs", () => {
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ port: " " })] })), {
      key: "portRequired",
      name: "192.0.2.10",
    });
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ preference: "" })] })), {
      key: "preferenceRequired",
      name: "192.0.2.10",
    });
  });

  it("requires both SSH leaves or neither", () => {
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ sshUsername: "rpki" })] })), {
      key: "sshIncomplete",
      name: "192.0.2.10",
    });
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ sshKey: "K1" })] })), {
      key: "sshIncomplete",
      name: "192.0.2.10",
    });
  });

  it("checks the lab ranges", () => {
    const { min, max } = RPKI_RANGES.expire;
    assert.deepEqual(vrfRpkiProblem(fields({ expire: String(min - 1) })), { key: "range", field: "expire", min, max });
    assert.deepEqual(vrfRpkiProblem(fields({ retry: "7201" })), {
      key: "range",
      field: "retry",
      ...RPKI_RANGES.retry,
    });
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ port: "65536" })] })), {
      key: "range",
      field: "port",
      ...RPKI_RANGES.port,
      name: "192.0.2.10",
    });
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ preference: "1.5" })] })), {
      key: "range",
      field: "preference",
      ...RPKI_RANGES.preference,
      name: "192.0.2.10",
    });
    assert.equal(vrfRpkiProblem(fields({ expire: String(max), polling: "86400" })), null);
  });
});

describe("vrfService RPKI methods", () => {
  function stub() {
    const sent: VrfBatchOperation[][] = [];
    const service = Object.create(vrfService) as typeof vrfService;
    service.batchConfigure = async (operations: VrfBatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    return { service, sent };
  }

  it("skips the request when nothing changed", async () => {
    const { service, sent } = stub();
    assert.equal(await service.saveRpki(VRF, vrfRpkiFields(LOADED), vrfRpkiFields(LOADED)), null);
    assert.deepEqual(sent, []);
  });

  it("sends padded values trimmed", async () => {
    const { service, sent } = stub();
    const edited = vrfRpkiFields(LOADED);
    edited.caches[0].sshKey = " K2 ";
    edited.caches[0].port = "3323 ";
    await service.saveRpki(VRF, vrfRpkiFields(LOADED), edited);
    assert.deepEqual(sent, [[{ op: "set_vrf_rpki_cache_ssh_key", value: "blue,192.0.2.10,K2" }]]);
  });

  it("enable and remove post the root op", async () => {
    const { service, sent } = stub();
    await service.enableRpki(VRF);
    await service.deleteRpki(VRF);
    assert.deepEqual(sent, [
      [{ op: "set_vrf_rpki", value: "blue" }],
      [{ op: "delete_vrf_rpki", value: "blue" }],
    ]);
  });
});

describe("vrfRpkiProblem range edges", () => {
  const expire = (value: string) => vrfRpkiProblem(fields({ expire: value }));
  const port = (value: string) => vrfRpkiProblem(fields({ caches: [cache({ port: value })] }));
  const expireProblem = { key: "range", field: "expire", ...RPKI_RANGES.expire };
  const portProblem = { key: "range", field: "port", ...RPKI_RANGES.port, name: "192.0.2.10" };

  it("keeps the lab bounds", () => {
    assert.deepEqual(RPKI_RANGES, {
      expire: { min: 600, max: 172800 },
      polling: { min: 1, max: 86400 },
      retry: { min: 1, max: 7200 },
      port: { min: 1, max: 65535 },
      preference: { min: 1, max: 255 },
    });
  });

  it("takes a blank optional value and both edges", () => {
    for (const ok of ["", "  ", "600", "172800", " 7200 "]) assert.equal(expire(ok), null, ok);
    for (const ok of ["1", "65535", " 3323 "]) assert.equal(port(ok), null, ok);
    assert.equal(vrfRpkiProblem(fields({ polling: "1", retry: "7200" })), null);
    assert.equal(vrfRpkiProblem(fields({ caches: [cache({ preference: "255" })] })), null);
  });

  it("refuses a value outside the range or not a plain whole number", () => {
    for (const bad of ["599", "172801", "+600", "-600", "1e3", "600.5", "6 00", "12345678901"]) {
      assert.deepEqual(expire(bad), expireProblem, bad);
    }
    for (const bad of ["0", "65536", "+1", "1e3", "1.5", "12345678901"]) assert.deepEqual(port(bad), portProblem, bad);
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ preference: "256" })] })), {
      key: "range", field: "preference", ...RPKI_RANGES.preference, name: "192.0.2.10",
    });
  });

  it("keeps the required check ahead of the range check for a blank cache leaf", () => {
    assert.deepEqual(port(" "), { key: "portRequired", name: "192.0.2.10" });
  });

  it("reads a leading-zero value by its number, whatever its padding", () => {
    assert.equal(expire("0000000600"), null);
    assert.equal(expire("00000000600"), null);
    assert.deepEqual(expire("00000000599"), expireProblem);
    assert.deepEqual(expire("0172801"), expireProblem);
    assert.equal(port("0065535"), null);
    assert.deepEqual(port("0065536"), portProblem);
  });
});

describe("padded whole numbers", () => {
  const loaded = () => vrfRpkiFields(LOADED);

  it("sends nothing for a padded number equal to the stored one", () => {
    const edited = loaded();
    edited.expire = " 007200 ";
    edited.retry = "0600";
    edited.caches[0].port = "03323";
    edited.caches[0].preference = "001";
    assert.equal(vrfRpkiProblem(edited), null);
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded(), edited), []);
  });

  it("sends nothing for a plain number against a stored padded one", () => {
    const stored = loaded();
    stored.expire = "007200";
    stored.caches[0].port = "03323";
    stored.caches[0].preference = "01";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, stored, loaded()), []);
  });

  it("sends a new padded number without its zeros", () => {
    const edited = loaded();
    edited.expire = "009000";
    edited.polling = " 0300 ";
    edited.caches[0].port = "0444";
    edited.caches[0].preference = "02";
    assert.equal(vrfRpkiProblem(edited), null);
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded(), edited), [
      { op: "set_vrf_rpki_expire_interval", value: "blue,9000" },
      { op: "set_vrf_rpki_polling_period", value: "blue,300" },
      { op: "set_vrf_rpki_cache_port", value: "blue,192.0.2.10,444" },
      { op: "set_vrf_rpki_cache_preference", value: "blue,192.0.2.10,2" },
    ]);
  });

  it("checks the range on the number, whatever its padding", () => {
    const preference = (value: string) => vrfRpkiProblem(fields({ caches: [cache({ preference: value })] }));
    assert.equal(preference("0255"), null);
    assert.deepEqual(preference("0256"), {
      key: "range", field: "preference", ...RPKI_RANGES.preference, name: "192.0.2.10",
    });
    assert.equal(vrfRpkiProblem(fields({ retry: "07200" })), null);
    assert.deepEqual(vrfRpkiProblem(fields({ retry: "07201" })), { key: "range", field: "retry", ...RPKI_RANGES.retry });
    // `000` is 0: sent as a number, so it reaches the range check and not the required check.
    assert.deepEqual(vrfRpkiProblem(fields({ caches: [cache({ port: "000" })] })), {
      key: "range", field: "port", ...RPKI_RANGES.port, name: "192.0.2.10",
    });
  });

  it("keeps a blank unset and text that is not digits as typed", () => {
    const edited = loaded();
    edited.expire = " ";
    edited.retry = "+0600";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded(), edited), [
      { op: "delete_vrf_rpki_expire_interval", value: "blue" },
      { op: "set_vrf_rpki_retry_interval", value: "blue,+0600" },
    ]);
  });

  it("sends an SSH user name and key of digits with a leading zero as typed, and keeps `1` and `01` two caches", () => {
    const edited = loaded();
    edited.caches[0].sshUsername = "007";
    edited.caches[0].sshKey = "0042";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, loaded(), edited), [
      { op: "set_vrf_rpki_cache_ssh_username", value: "blue,192.0.2.10,007" },
      { op: "set_vrf_rpki_cache_ssh_key", value: "blue,192.0.2.10,0042" },
    ]);
    const stored = loaded();
    stored.caches[0].sshKey = "007";
    const typed = loaded();
    typed.caches[0].sshKey = "7";
    assert.deepEqual(buildVrfRpkiSaveOps(VRF, stored, typed), [
      { op: "set_vrf_rpki_cache_ssh_key", value: "blue,192.0.2.10,7" },
    ]);
    // A cache is named by its address or host name: `01` and `1` are two caches.
    assert.equal(vrfRpkiProblem(fields({ caches: [cache({ address: "1" }), cache({ address: "01" })] })), null);
  });
});
