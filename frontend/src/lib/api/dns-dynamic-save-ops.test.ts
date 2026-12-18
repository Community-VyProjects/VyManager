import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MASKED_SECRET,
  USERNAME_MAX_LENGTH,
  dnsDynamicDeleteEntryOps,
  dnsDynamicDeleteOps,
  dnsDynamicEntryDraft,
  dnsDynamicEntryProblem,
  dnsDynamicEntrySaveOps,
  dnsDynamicEntryTypedCheck,
  DESCRIPTION_MAX_BYTES,
  dnsDynamicGlobalDraft,
  dnsDynamicGlobalProblem,
  dnsDynamicGlobalSaveOps,
  normalizeEntryDraft,
  normalizeGlobalDraft,
  type DNSDynamicEntryDraft,
  type DNSDynamicGlobalDraft,
} from "./dns-dynamic-save-ops";
import {
  dnsDynamicService,
  type BatchOperation,
  type DNSDynamicCapabilities,
  type DNSDynamicConfig,
  type DynamicNameEntry,
} from "./dns-dynamic";
import { apiClient } from "./client";
import { withPendingValue } from "../multi-value-pending";

const CAPS: Pick<DNSDynamicCapabilities, "ranges" | "values"> = {
  ranges: {
    interval: { min: 60, max: 3600, default: 300 },
    ttl: { min: 0, max: 2147483647 },
    expiry_time: { min: 300, max: 2160000 },
    wait_time: { min: 60, max: 86400 },
  },
  values: { protocols: ["dyndns2", "cloudflare", "nsupdate"], ip_versions: ["ipv4", "ipv6", "both"], password_max_length: 128 },
};

/** Every op the backend builder takes (`inspect.getmembers` of DNSDynamicBatchBuilder). */
const ALL_OPS = [
  "delete_dynamic",
  "set_interval",
  "delete_interval",
  "set_vrf",
  "delete_vrf",
  "delete_name",
  "set_name_protocol",
  "delete_name_protocol",
  "set_name_server",
  "delete_name_server",
  "set_name_username",
  "delete_name_username",
  "set_name_password",
  "delete_name_password",
  "set_name_hostname",
  "delete_name_hostname",
  "delete_name_hostnames",
  "set_name_ip_version",
  "delete_name_ip_version",
  "set_name_address_interface",
  "delete_name_address_interface",
  "set_name_address_web",
  "delete_name_address_web",
  "set_name_address_web_url",
  "delete_name_address_web_url",
  "set_name_address_web_skip",
  "delete_name_address_web_skip",
  "set_name_description",
  "delete_name_description",
  "set_name_ttl",
  "delete_name_ttl",
  "set_name_key",
  "delete_name_key",
  "set_name_expiry_time",
  "delete_name_expiry_time",
  "set_name_wait_time",
  "delete_name_wait_time",
  "set_name_zone",
  "delete_name_zone",
];

/**
 * Not emitted from any save the check lets through: it requires a protocol and
 * at least one host-name, so clearing the protocol or emptying the host-name
 * list is blocked before the batch. The emit still produces both ops; the
 * coverage test checks they come only from `blockedSave`.
 */
const UNREACHABLE = ["delete_name_protocol", "delete_name_hostnames"];

/** Ops from saves the check allows (or deletes, which have no check). */
const emitted = new Set<string>();
/** Ops from saves the check blocks. */
const blockedEmitted = new Set<string>();
function seen(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}

const STORED: DynamicNameEntry = {
  name: "home",
  protocol: "dyndns2",
  server: "members.dyndns.org",
  username: "user",
  password: MASKED_SECRET,
  hostnames: ["a.example", "b.example"],
  ip_version: "both",
  address: { interface: "lo", web: false, web_url: null, web_skip: null },
  description: "home wan",
  ttl: 300,
  key: null,
  expiry_time: 3000,
  wait_time: 120,
  zone: null,
};

const WEB: DynamicNameEntry = {
  ...STORED,
  name: "web",
  address: { interface: null, web: true, web_url: "https://checkip.example", web_skip: "Current IP:" },
};

/** A bare `address web` (ddclient's default lookup). */
const BARE_WEB: DynamicNameEntry = {
  ...STORED,
  name: "bare",
  address: { interface: null, web: true, web_url: null, web_skip: null },
};

const NSU: DynamicNameEntry = {
  ...STORED,
  name: "nsu",
  protocol: "nsupdate",
  password: null,
  username: null,
  key: "/config/auth/ddns.key",
  zone: "example.com",
};

const CONFIG: DNSDynamicConfig = { configured: true, interval: 300, vrf: "default", entries: [STORED, WEB, NSU] };
const EMPTY_CONFIG: DNSDynamicConfig = { configured: false, interval: null, vrf: null, entries: [] };

function draft(original: DynamicNameEntry | null, patch: Partial<DNSDynamicEntryDraft>): DNSDynamicEntryDraft {
  return { ...dnsDynamicEntryDraft(original), ...patch };
}

function problem(original: DynamicNameEntry | null, patch: Partial<DNSDynamicEntryDraft>, names = ["home", "web", "nsu"]) {
  return dnsDynamicEntryProblem(original, draft(original, patch), names, CAPS);
}

/** The ops of a save the check allows. */
function save(original: DynamicNameEntry | null, patch: Partial<DNSDynamicEntryDraft>): BatchOperation[] {
  const ops = dnsDynamicEntrySaveOps(original, normalizeEntryDraft(draft(original, patch)));
  if (ops.length > 0) assert.equal(problem(original, patch), null);
  return seen(ops);
}

/** The ops of a save the check blocks with `key`. */
function blockedSave(original: DynamicNameEntry | null, patch: Partial<DNSDynamicEntryDraft>, key: string): BatchOperation[] {
  assert.equal(problem(original, patch)?.key, key);
  const ops = dnsDynamicEntrySaveOps(original, normalizeEntryDraft(draft(original, patch)));
  for (const op of ops) blockedEmitted.add(op.op);
  return ops;
}

function saveGlobal(original: DNSDynamicConfig, patch: Partial<DNSDynamicGlobalDraft>): BatchOperation[] {
  return seen(dnsDynamicGlobalSaveOps(original, normalizeGlobalDraft({ ...dnsDynamicGlobalDraft(original), ...patch })));
}

const FULL: Partial<DNSDynamicEntryDraft> = {
  name: " office ",
  protocol: "dyndns2",
  server: " members.dyndns.org ",
  username: " user ",
  password: " pa,ss ",
  hostnames: [" a.example ", "b.example", "a.example", " "],
  ipVersion: "ipv6",
  addressSource: "interface",
  addressInterface: "eth0",
  description: " office wan ",
  ttl: " 60 ",
  key: "/config/auth/k.key",
  expiryTime: "3000",
  waitTime: "120",
  zone: " example.com ",
};

describe("entry save", () => {
  it("emits nothing for an untouched edit", () => {
    for (const entry of [STORED, WEB, NSU, BARE_WEB]) assert.deepEqual(save(entry, {}), []);
  });

  it("creates an entry with only sets, trimmed, password kept verbatim", () => {
    assert.deepEqual(save(null, FULL), [
      { op: "set_name_protocol", value: "office,dyndns2" },
      { op: "set_name_server", value: "office,members.dyndns.org" },
      { op: "set_name_username", value: "office,user" },
      { op: "set_name_ip_version", value: "office,ipv6" },
      { op: "set_name_address_interface", value: "office,eth0" },
      { op: "set_name_description", value: "office,office wan" },
      { op: "set_name_ttl", value: "office,60" },
      { op: "set_name_key", value: "office,/config/auth/k.key" },
      { op: "set_name_expiry_time", value: "office,3000" },
      { op: "set_name_wait_time", value: "office,120" },
      { op: "set_name_zone", value: "office,example.com" },
      { op: "set_name_password", value: "office, pa,ss " },
      { op: "set_name_hostname", value: "office,a.example" },
      { op: "set_name_hostname", value: "office,b.example" },
    ]);
  });

  it("creates a web-sourced entry", () => {
    assert.deepEqual(
      save(null, {
        name: "w",
        protocol: "cloudflare",
        password: "tok",
        hostnames: ["w.example"],
        addressSource: "web",
        addressInterface: "eth0",
        webUrl: " https://checkip.example ",
        webSkip: "IP:",
      }),
      [
        { op: "set_name_protocol", value: "w,cloudflare" },
        { op: "set_name_address_web_url", value: "w,https://checkip.example" },
        { op: "set_name_address_web_skip", value: "w,IP:" },
        { op: "set_name_password", value: "w,tok" },
        { op: "set_name_hostname", value: "w,w.example" },
      ],
    );
  });

  it("diffs host-names per value", () => {
    assert.deepEqual(save(STORED, { hostnames: ["b.example", "c.example"] }), [
      { op: "delete_name_hostname", value: "home,a.example" },
      { op: "set_name_hostname", value: "home,c.example" },
    ]);
  });

  it("emits the bulk host-name delete for an emptied list (blocked by the check)", () => {
    assert.deepEqual(blockedSave(STORED, { hostnames: [] }, "hostnameRequired"), [
      { op: "delete_name_hostnames", value: "home" },
    ]);
  });

  it("emits the protocol delete for a cleared protocol (blocked by the check)", () => {
    assert.deepEqual(blockedSave(STORED, { protocol: "" }, "protocolRequired"), [
      { op: "delete_name_protocol", value: "home" },
    ]);
  });

  it("deletes each cleared leaf and replaces changed ones (lab batch)", () => {
    assert.deepEqual(
      save(STORED, {
        hostnames: ["a.example"],
        description: " ",
        addressSource: "web",
        webUrl: "https://checkip.example",
        webSkip: "IP:",
        ipVersion: "",
        server: "",
        expiryTime: "",
        waitTime: "",
        username: "",
        ttl: "",
      }),
      [
        { op: "delete_name_server", value: "home" },
        { op: "delete_name_username", value: "home" },
        { op: "delete_name_ip_version", value: "home" },
        { op: "delete_name_address_interface", value: "home" },
        { op: "set_name_address_web_url", value: "home,https://checkip.example" },
        { op: "set_name_address_web_skip", value: "home,IP:" },
        { op: "delete_name_description", value: "home" },
        { op: "delete_name_ttl", value: "home" },
        { op: "delete_name_expiry_time", value: "home" },
        { op: "delete_name_wait_time", value: "home" },
        { op: "delete_name_hostname", value: "home,b.example" },
      ],
    );
    assert.deepEqual(save(STORED, { protocol: "cloudflare", zone: "example.com", key: "/config/auth/x" }), [
      { op: "set_name_protocol", value: "home,cloudflare" },
      { op: "set_name_key", value: "home,/config/auth/x" },
      { op: "set_name_zone", value: "home,example.com" },
    ]);
  });

  it("web to interface deletes the whole web node, never the url and skip leaves (lab commit)", () => {
    const toInterface = { addressSource: "interface" as const, addressInterface: "lo" };
    assert.deepEqual(save(WEB, toInterface), [
      { op: "delete_name_address_web", value: "web" },
      { op: "set_name_address_interface", value: "web,lo" },
    ]);
    assert.deepEqual(save(BARE_WEB, toInterface), [
      { op: "delete_name_address_web", value: "bare" },
      { op: "set_name_address_interface", value: "bare,lo" },
    ]);
  });

  it("interface to web deletes the interface and sets the url, or a bare node", () => {
    assert.deepEqual(save(STORED, { addressSource: "web", webUrl: "http://checkip.dyndns.org" }), [
      { op: "delete_name_address_interface", value: "home" },
      { op: "set_name_address_web_url", value: "home,http://checkip.dyndns.org" },
    ]);
    assert.deepEqual(save(STORED, { addressSource: "web" }), [
      { op: "delete_name_address_interface", value: "home" },
      { op: "set_name_address_web", value: "home" },
    ]);
  });

  it("creates a bare web entry", () => {
    assert.deepEqual(
      save(null, { name: "b", protocol: "cloudflare", password: "tok", hostnames: ["b.example"], addressSource: "web" }),
      [
        { op: "set_name_protocol", value: "b,cloudflare" },
        { op: "set_name_address_web", value: "b" },
        { op: "set_name_password", value: "b,tok" },
        { op: "set_name_hostname", value: "b,b.example" },
      ],
    );
  });

  it("bare web to url and back are leaf diffs", () => {
    assert.deepEqual(save(BARE_WEB, { webUrl: "http://checkip.dyndns.org", webSkip: "IP:" }), [
      { op: "set_name_address_web_url", value: "bare,http://checkip.dyndns.org" },
      { op: "set_name_address_web_skip", value: "bare,IP:" },
    ]);
    assert.deepEqual(save(WEB, { webUrl: "", webSkip: "" }), [
      { op: "delete_name_address_web_url", value: "web" },
      { op: "delete_name_address_web_skip", value: "web" },
    ]);
    assert.deepEqual(save(WEB, { webSkip: "" }), [{ op: "delete_name_address_web_skip", value: "web" }]);
  });

  it("deletes the zone and key when cleared", () => {
    assert.deepEqual(save(NSU, { zone: "" }), [{ op: "delete_name_zone", value: "nsu" }]);
    assert.deepEqual(save({ ...STORED, key: "/config/auth/k" }, { key: "" }), [
      { op: "delete_name_key", value: "home" },
    ]);
    assert.deepEqual(blockedSave(NSU, { key: "" }, "keyRequired"), [{ op: "delete_name_key", value: "nsu" }]);
  });

  it("keeps a masked password, deletes a cleared one, sets new text", () => {
    assert.deepEqual(save(STORED, { password: MASKED_SECRET }), []);
    assert.deepEqual(blockedSave(STORED, { password: "" }, "passwordRequired"), [
      { op: "delete_name_password", value: "home" },
    ]);
    assert.deepEqual(save(STORED, { password: "new pw" }), [{ op: "set_name_password", value: "home,new pw" }]);
  });

  it("deletes a stored (masked) password when switching to nsupdate", () => {
    assert.deepEqual(
      save(STORED, { protocol: "nsupdate", key: "/config/auth/k", username: "" }),
      [
        { op: "set_name_protocol", value: "home,nsupdate" },
        { op: "delete_name_username", value: "home" },
        { op: "set_name_key", value: "home,/config/auth/k" },
        { op: "delete_name_password", value: "home" },
      ],
    );
  });

  it("never emits the mask", () => {
    const ops = blockedSave(null, { ...FULL, password: MASKED_SECRET }, "passwordMasked");
    assert.ok(ops.every((op) => !(op.value ?? "").includes(MASKED_SECRET)));
  });
});

describe("entry delete and service delete", () => {
  it("deletes one entry and the whole service", () => {
    assert.deepEqual(seen(dnsDynamicDeleteEntryOps("home")), [{ op: "delete_name", value: "home" }]);
    assert.deepEqual(seen(dnsDynamicDeleteOps()), [{ op: "delete_dynamic" }]);
  });
});

describe("global save", () => {
  it("emits nothing when unchanged", () => {
    assert.deepEqual(saveGlobal(CONFIG, {}), []);
    assert.deepEqual(saveGlobal(EMPTY_CONFIG, {}), []);
  });

  it("sets and deletes interval and vrf", () => {
    assert.deepEqual(saveGlobal(EMPTY_CONFIG, { interval: " 600 ", vrf: "default" }), [
      { op: "set_interval", value: "600" },
      { op: "set_vrf", value: "default" },
    ]);
    assert.deepEqual(saveGlobal(CONFIG, { interval: "", vrf: "" }), [{ op: "delete_interval" }, { op: "delete_vrf" }]);
    assert.deepEqual(saveGlobal(CONFIG, { vrf: "mgmt" }), [{ op: "set_vrf", value: "mgmt" }]);
  });

  it("checks the interval range from capabilities", () => {
    const range = { key: "intervalRange", values: { min: 60, max: 3600 } };
    assert.deepEqual(dnsDynamicGlobalProblem({ interval: "59", vrf: "" }, CAPS), range);
    assert.deepEqual(dnsDynamicGlobalProblem({ interval: "3601", vrf: "" }, CAPS), range);
    assert.deepEqual(dnsDynamicGlobalProblem({ interval: "6e1", vrf: "" }, CAPS), range);
    assert.equal(dnsDynamicGlobalProblem({ interval: "60", vrf: "" }, CAPS), null);
    assert.equal(dnsDynamicGlobalProblem({ interval: "", vrf: "" }, CAPS), null);
  });
});

describe("entry lab validators", () => {
  it("takes only host-names in the lab pattern", () => {
    for (const ok of ["ab", "a.example", "host-1.example.com", "@", "*", "*.example", "@-x.y", "A9"]) {
      assert.equal(problem(null, { ...FULL, hostnames: [ok] }), null, ok);
    }
    for (const bad of ["a", "-a.example", "a.example.", "a_b.example", "a b", "x@y", "**", "@_"]) {
      assert.deepEqual(problem(null, { ...FULL, hostnames: ["b.example", bad] }), { key: "hostnameInvalid", values: { value: bad } }, bad);
    }
  });

  it("checks a typed host-name on Save only, and a listed one as it is shown", () => {
    const check = (typed: string, hostnames = ["b.example"]) =>
      dnsDynamicEntryTypedCheck(null, draft(null, { ...FULL, hostnames }), typed, ["home"], CAPS);
    const typing = check("host.");
    assert.deepEqual(typing.onSave, { key: "hostnameInvalid", values: { value: "host." } });
    assert.equal(typing.shown, null);
    assert.deepEqual(typing.submitted.hostnames, ["b.example", "host."]);
    const good = check(" c.example ");
    assert.equal(good.onSave, null);
    assert.deepEqual(normalizeEntryDraft(good.submitted).hostnames, ["b.example", "c.example"]);
    // Typed text equal to a listed bad value adds nothing, so the listed value is still shown.
    const listedBad = check("-x", ["-x"]);
    assert.deepEqual(listedBad.shown, { key: "hostnameInvalid", values: { value: "-x" } });
    // Unrelated typed text does not hide a bad listed value.
    assert.deepEqual(check("c.", ["-x"]).shown, { key: "hostnameInvalid", values: { value: "-x" } });
    // Only typed text still counts as a host-name.
    assert.equal(check("c.example", []).onSave, null);
  });

  it("takes an IP address or host name as the server", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "members.dyndns.org", "ns1"]) assert.equal(problem(null, { ...FULL, server: ok }), null, ok);
    for (const bad of ["-ns.example", "ns_1.example", "http://ns.example", "192.0.2.1:53"]) {
      assert.deepEqual(problem(null, { ...FULL, server: bad }), { key: "serverInvalid", values: { value: bad } }, bad);
    }
    // Blank stays unset outside nsupdate.
    assert.equal(problem(null, { ...FULL, server: " " }), null);
  });

  it("takes a key file only under /config/auth", () => {
    for (const ok of ["/config/auth/ddns.key", "/config/auth/sub/k.key", " /config/auth/k "]) {
      assert.equal(problem(NSU, { key: ok }), null, ok);
    }
    for (const bad of ["ddns.key", "/config/ddns.key", "/config/auth", "/config/auth/", "/config/auth/sub/", "/config/auth/../x.key", "/config/auth/a/../../x", "/config/authx/k"]) {
      assert.deepEqual(problem(NSU, { key: bad }), { key: "keyInvalid", values: { value: bad } }, bad);
    }
  });

  it("takes a domain name as the zone", () => {
    assert.equal(problem(null, { ...FULL, zone: "example.com" }), null);
    for (const bad of ["-example.com", "exa mple.com", "example.com/x"]) {
      assert.deepEqual(problem(null, { ...FULL, zone: bad }), { key: "zoneInvalid", values: { value: bad } }, bad);
    }
  });

  it("takes only an http or https web URL", () => {
    const web = { ...FULL, addressSource: "web" as const };
    for (const ok of ["http://checkip.dyndns.org", "https://api.ipify.org/", " https://192.0.2.1:8080/ip "]) {
      assert.equal(problem(null, { ...web, webUrl: ok }), null, ok);
    }
    for (const ok of ["https://[2001:db8::1]/ip", "http://checkip.dyndns.org:8245", "https://api.ipify.org/?format=text"]) {
      assert.equal(problem(null, { ...web, webUrl: ok }), null, ok);
    }
    // Lab-checked on 1.4 and 1.5: the scheme is case-insensitive, user info and underscores are taken.
    for (const ok of [
      "HTTPS://x.example",
      "Http://x.example",
      "http://x_y.example/",
      "http://user@x.example/",
      "http://u:p@x.example/",
      "http://a_b-c.d/",
      "http://1/",
      "http://1.2.3/",
      "http://[::ffff:1.2.3.4]/",
      "http://x.example:65535/",
      `http://a_${"a".repeat(70)}.example/`,
    ]) {
      assert.equal(problem(null, { ...web, webUrl: ok }), null, ok);
    }
    for (const bad of [
      "checkip.dyndns.org",
      "ftp://checkip.dyndns.org",
      "https://",
      "http//x",
      // `new URL` takes these; the lab does not.
      "http:x.example",
      "http:/x.example",
      "http://-x/",
      "http://[192.0.2.1]/",
      "http://x.example:99999/",
      "http://x.example:0/",
      "http://@x.example/",
      "https://api.ipify.org?format=text",
      "http://x.example#f",
      "http://x..example/",
      "http://x.example./",
      "http://a-.example/",
      "http://a--b.example/",
      "http://_x.example/",
      "http://x_.example/",
      "http://x-_y.example/",
      "http://256.1.1.1/",
    ]) {
      assert.deepEqual(problem(null, { ...web, webUrl: bad }), { key: "webUrlInvalid", values: { value: bad } }, bad);
    }
  });

  it("takes a description of at most 255 UTF-8 bytes", () => {
    assert.equal(DESCRIPTION_MAX_BYTES, 255);
    assert.equal(problem(null, { ...FULL, description: "d".repeat(255) }), null);
    assert.deepEqual(problem(null, { ...FULL, description: "d".repeat(256) }), { key: "descriptionTooLong", values: { max: 255 } });
    // The lab counts UTF-8 bytes: 85 CJK characters (255 bytes) pass, 86 are refused.
    assert.equal(problem(null, { ...FULL, description: "描".repeat(85) }), null);
    assert.deepEqual(problem(null, { ...FULL, description: "描".repeat(86) }), { key: "descriptionTooLong", values: { max: 255 } });
  });
});

describe("entry save check", () => {
  it("counts a host-name typed into the add box but not added", () => {
    // The modal joins the add-box text before the check and the save.
    const typed = (text: string) => ({ ...FULL, hostnames: withPendingValue([], text) });
    assert.deepEqual(problem(null, typed(" ")), { key: "hostnameRequired", values: {} });
    assert.equal(problem(null, typed(" host.example.com ")), null);
    assert.deepEqual(normalizeEntryDraft(draft(null, typed(" host.example.com "))).hostnames, ["host.example.com"]);
  });

  it("does not block an untouched edit or an empty Add", () => {
    assert.equal(problem(STORED, {}), null);
    assert.equal(problem(null, {}), null);
  });

  it("accepts a full entry", () => {
    assert.equal(problem(null, FULL), null);
  });

  it("checks the name", () => {
    assert.deepEqual(problem(null, { ...FULL, name: " " }), { key: "nameRequired", values: {} });
    assert.deepEqual(problem(null, { ...FULL, name: "a b" }), { key: "nameInvalid", values: { value: "a b" } });
    assert.deepEqual(problem(null, { ...FULL, name: "a.b" }), { key: "nameInvalid", values: { value: "a.b" } });
    assert.deepEqual(problem(null, { ...FULL, name: " home " }), { key: "nameExists", values: { name: "home" } });
    assert.equal(problem(null, { ...FULL, name: "Home_1-x" }), null);
  });

  it("requires protocol, a host-name and an address", () => {
    assert.deepEqual(problem(null, { ...FULL, protocol: "" }), { key: "protocolRequired", values: {} });
    assert.deepEqual(problem(null, { ...FULL, hostnames: [" "] }), { key: "hostnameRequired", values: {} });
    assert.deepEqual(problem(null, { ...FULL, addressInterface: "" }), { key: "addressRequired", values: {} });
    assert.equal(problem(null, { ...FULL, addressSource: "web", webUrl: "", webSkip: "" }), null);
  });

  it("rejects skip words without a url", () => {
    assert.deepEqual(problem(null, { ...FULL, addressSource: "web", webUrl: " ", webSkip: "x" }), {
      key: "skipNeedsUrl",
      values: {},
    });
    assert.deepEqual(problem(WEB, { webUrl: "" }), { key: "skipNeedsUrl", values: {} });
    assert.deepEqual(problem(BARE_WEB, { webSkip: "IP:" }), { key: "skipNeedsUrl", values: {} });
  });

  it("checks the username is ASCII and at most 128 characters", () => {
    assert.deepEqual(problem(STORED, { username: "usér" }), { key: "usernameNotAscii", values: { value: "usér" } });
    assert.deepEqual(problem(STORED, { username: "u".repeat(USERNAME_MAX_LENGTH + 1) }), {
      key: "usernameTooLong",
      values: { max: 128 },
    });
    assert.equal(problem(STORED, { username: "u".repeat(USERNAME_MAX_LENGTH) }), null);
  });

  it("checks a typed password is ASCII", () => {
    assert.deepEqual(problem(STORED, { password: "pässword" }), { key: "passwordNotAscii", values: {} });
    assert.deepEqual(problem(null, { ...FULL, password: "密码" }), { key: "passwordNotAscii", values: {} });
    assert.equal(problem(STORED, { password: "p@ss w,rd!" }), null);
  });

  it("requires a password outside nsupdate unless one is stored", () => {
    assert.deepEqual(problem(null, { ...FULL, password: "" }), { key: "passwordRequired", values: {} });
    assert.deepEqual(problem(null, { ...FULL, password: "  " }), { key: "passwordRequired", values: {} });
    assert.deepEqual(problem(STORED, { password: "" }), { key: "passwordRequired", values: {} });
    assert.equal(problem(STORED, { description: "x" }), null);
    assert.deepEqual(problem(NSU, { protocol: "dyndns2", username: "u" }), { key: "passwordRequired", values: {} });
    assert.equal(problem(NSU, { protocol: "dyndns2", password: "pw" }), null);
  });

  it("rejects a typed mask when nothing is stored", () => {
    assert.deepEqual(problem(null, { ...FULL, password: MASKED_SECRET }), { key: "passwordMasked", values: {} });
    assert.deepEqual(problem(NSU, { protocol: "dyndns2", password: MASKED_SECRET }), {
      key: "passwordMasked",
      values: {},
    });
  });

  it("checks the password length from capabilities", () => {
    assert.deepEqual(problem(null, { ...FULL, password: "x".repeat(129) }), {
      key: "passwordTooLong",
      values: { max: 128 },
    });
    assert.equal(problem(null, { ...FULL, password: "x".repeat(128) }), null);
    const caps15 = { ...CAPS, values: { ...CAPS.values, password_max_length: 512 } };
    assert.equal(dnsDynamicEntryProblem(null, draft(null, { ...FULL, password: "x".repeat(512) }), [], caps15), null);
  });

  it("nsupdate needs server and key, and takes no password", () => {
    assert.equal(problem(NSU, { description: "x" }), null);
    assert.deepEqual(problem(NSU, { server: "" }), { key: "serverRequired", values: {} });
    assert.deepEqual(problem(NSU, { key: "" }), { key: "keyRequired", values: {} });
    assert.equal(problem(null, { ...FULL, protocol: "nsupdate", password: "" }), null);
  });

  it("checks the numeric ranges and expiry against wait", () => {
    assert.deepEqual(problem(STORED, { ttl: "-1" }), { key: "ttlRange", values: { min: 0, max: 2147483647 } });
    assert.deepEqual(problem(STORED, { ttl: "2147483648" }), { key: "ttlRange", values: { min: 0, max: 2147483647 } });
    assert.equal(problem(STORED, { ttl: "0" }), null);
    assert.deepEqual(problem(STORED, { expiryTime: "299" }), {
      key: "expiryTimeRange",
      values: { min: 300, max: 2160000 },
    });
    assert.deepEqual(problem(STORED, { waitTime: "86401" }), { key: "waitTimeRange", values: { min: 60, max: 86400 } });
    assert.deepEqual(problem(STORED, { expiryTime: "300", waitTime: "600" }), { key: "expiryBeforeWait", values: {} });
    assert.equal(problem(STORED, { expiryTime: "600", waitTime: "600" }), null);
    assert.equal(problem(STORED, { expiryTime: "", waitTime: "600" }), null);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts saves and deletes and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await dnsDynamicService.saveEntry(STORED, normalizeEntryDraft(draft(STORED, { password: " p " })));
      await dnsDynamicService.saveGlobal(CONFIG, { interval: 600, vrf: "default" });
      await dnsDynamicService.deleteEntry("home");
      await dnsDynamicService.deleteService();
      assert.deepEqual(stub.calls, [
        ["/vyos/dns-dynamic/batch", { operations: [{ op: "set_name_password", value: "home, p " }] }],
        ["/vyos/dns-dynamic/batch", { operations: [{ op: "set_interval", value: "600" }] }],
        ["/vyos/dns-dynamic/batch", { operations: [{ op: "delete_name", value: "home" }] }],
        ["/vyos/dns-dynamic/batch", { operations: [{ op: "delete_dynamic" }] }],
      ]);
      assert.deepEqual(await dnsDynamicService.saveEntry(STORED, normalizeEntryDraft(draft(STORED, {}))), {
        success: true,
      });
      assert.deepEqual(await dnsDynamicService.saveGlobal(CONFIG, { interval: 300, vrf: "default" }), {
        success: true,
      });
      assert.equal(stub.calls.length, 4);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(dnsDynamicService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });
});

// Runs last: top-level suites run in file order.
describe("op coverage", () => {
  it("emits every builder op from some save or delete path above", () => {
    const missing = ALL_OPS.filter((op) => !emitted.has(op) && !blockedEmitted.has(op));
    const unknown = [...emitted, ...blockedEmitted].filter((op) => !ALL_OPS.includes(op));
    assert.deepEqual({ missing, unknown }, { missing: [], unknown: [] });
  });

  it("emits only the unreachable ops from saves the check blocks", () => {
    const onlyBlocked = ALL_OPS.filter((op) => !emitted.has(op));
    assert.deepEqual(onlyBlocked.sort(), [...UNREACHABLE].sort());
    assert.ok(UNREACHABLE.every((op) => blockedEmitted.has(op)));
  });
});
