import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authServerProblem,
  operatorGroupProblem,
  operatorGroupUsers,
  sshKeyProblem,
  taskIntervalValid,
  taskProblem,
  userLeafIssue,
  userProblem,
} from "./login-form";
import { loginUserValues } from "@/lib/api/system-save-ops";
import type { LoginUser } from "@/lib/api/system-settings";

describe("userProblem", () => {
  const HASHES = ["[*!]", "\\$6\\$[a-z]*\\$[a-z]{4}"];
  const check = (draft: Parameters<typeof userProblem>[0], existing: string[] | null) => userProblem(draft, existing, HASHES);

  const user = (over: Partial<{ username: string; password: string; confirmPassword: string; encrypted: boolean }> = {}) => ({
    username: "ann",
    password: "",
    confirmPassword: "",
    encrypted: false,
    ...over,
  });

  it("needs a new name on add", () => {
    assert.equal(check(user(), ["bob"]), null);
    assert.equal(check(user({ username: "  " }), []), "usernameRequired");
    assert.equal(check(user({ username: " bob " }), ["bob"]), "exists");
    for (const username of ["a b", "a/b", "a".repeat(101)]) assert.equal(check(user({ username }), []), "usernameInvalid");
    // An edit does not check the (fixed) name.
    assert.equal(check(user({ username: "" }), null), null);
  });

  it("checks a plain-text password against its confirmation, not a crypt hash", () => {
    assert.equal(check(user({ password: "a", confirmPassword: "b" }), null), "passwordMismatch");
    assert.equal(check(user({ password: "a", confirmPassword: "a" }), null), null);
    assert.equal(check(user({ password: "$6$x$abcd", encrypted: true }), null), null);
    // The whole value matches one of the device's hashes.
    for (const password of ["notahash", "$6$x$abcde", "a!"]) {
      assert.equal(check(user({ password, encrypted: true }), null), "passwordHashInvalid");
    }
    for (const password of ["it's", 'a"b']) {
      assert.equal(check(user({ password, confirmPassword: password }), null), "passwordQuote");
    }
    for (const encrypted of [false, true]) {
      assert.equal(check(user({ password: "***", confirmPassword: "***", encrypted }), null), "secretIsMask");
    }
    // Only spaces count as no password, as in the save.
    assert.equal(check(user({ password: "  ", confirmPassword: "" }), null), null);
  });
});

describe("userLeafIssue", () => {
  const before = loginUserValues(null);
  const problem = (over: object, stored = before) => userLeafIssue(stored, { ...stored, ...over })?.problem ?? null;

  it("takes the home directories both labs take", () => {
    for (const homeDirectory of ["", " /home/noc ", "/data", "/config/user-data/a.b_c-1", "/home/.x", "/home/..x"]) {
      assert.equal(problem({ homeDirectory }), null, homeDirectory);
    }
    for (const homeDirectory of ["/", "home/x", "/home/x/", "/home//x", "/home/../etc", "/home/.", "/home/a b", "/hom\u00e9"]) {
      assert.equal(problem({ homeDirectory }), "homeDirectoryInvalid", homeDirectory);
    }
    // A stored one is not checked until it changes.
    const stored = { ...before, homeDirectory: "/" };
    assert.equal(problem({ disabled: true }, stored), null);
  });

  it("takes a base32 key of at least 26 characters, and leaves the stored mask alone", () => {
    for (const otpKey of ["", "***", "a".repeat(26), ` ${"A".repeat(26)} `, "A".repeat(10000)]) assert.equal(problem({ otpKey }), null);
    for (const otpKey of ["A".repeat(25), "A".repeat(10001), `${"A".repeat(26)}1`, `${"A".repeat(26)}=`, "ABCD EFGH IJKL MNOP QRST UVWX YZ"]) {
      assert.equal(problem({ otpKey }), "otpKeyInvalid");
    }
  });

  it("refuses a colon or a quote in a changed full name", () => {
    assert.equal(problem({ fullName: " Ann B. " }), null);
    for (const fullName of ["Ann: admin", "O'Brien", 'Ann "A"']) assert.equal(problem({ fullName }), "fullNameInvalid");
  });

  it("names the first added principal the lab refuses", () => {
    assert.equal(problem({ principals: ["a.b_c-1", "a".repeat(100)] }), null);
    for (const bad of ["a@b", "a b", "a".repeat(101), "\u00e9"]) {
      assert.deepEqual(userLeafIssue(before, { ...before, principals: ["ok", bad] }), { problem: "principalInvalid", params: { value: bad } });
    }
  });
});

describe("operatorGroupUsers", () => {
  it("lists the users in the group", () => {
    const user = (username: string, operator_groups: string[]): LoginUser => ({
      username, operator_groups, full_name: null, has_password: false, ssh_keys: [], disabled: false, home_directory: null, otp: null,
      principals: [],
    });
    const users = [user("ann", ["noc", "audit"]), user("bob", ["audit"]), user("cy", [])];
    assert.deepEqual(operatorGroupUsers("audit", users), ["ann", "bob"]);
    assert.deepEqual(operatorGroupUsers("noc2", users), []);
  });
});

describe("sshKeyProblem", () => {
  const add = (over: Partial<{ keyName: string; keyType: string; keyData: string; options: string }> = {}) => ({
    keyName: "laptop",
    keyType: "ssh-ed25519",
    keyData: "AAAA",
    options: "",
    ...over,
  });
  const check = (draft: ReturnType<typeof add>, existing: string[] | null, stored: string | null = null) =>
    sshKeyProblem(draft, existing, stored);

  it("checks a new key's name, type and body", () => {
    assert.equal(check(add(), []), null);
    assert.equal(check(add({ keyName: " " }), []), "keyNameRequired");
    assert.equal(check(add({ keyName: "a,b" }), []), "keyNameInvalid");
    assert.equal(check(add({ keyName: " laptop " }), ["laptop"]), "exists");
    assert.equal(check(add({ keyType: "" }), []), "keyTypeRequired");
    assert.equal(check(add({ keyData: "  " }), []), "keyDataRequired");
  });

  it("lets an edit keep the stored key body, but not write through a name with a comma", () => {
    assert.equal(check(add({ keyData: "" }), null), null);
    assert.equal(check(add({ keyName: "a,b", keyData: "" }), null), "keyNameInvalid");
  });

  it("takes only the base64 part of a key file, and options sshd can read", () => {
    for (const existing of [[], null]) {
      assert.equal(check(add({ keyData: " AAAAC3Nz/+== " }), existing), null);
      for (const keyData of ["ssh-ed25519 AAAA", "AAAA me@laptop", "AAAA=A", "AAAAA", "AAAA\nAAAA"]) {
        assert.equal(check(add({ keyData }), existing), "keyDataInvalid");
      }
      assert.equal(check(add({ options: 'from="192.0.2.0/24",no-pty' }), existing), null);
      assert.equal(check(add({ options: ' command="echo \\"a b\\"",no-pty ' }), existing), null);
      assert.equal(check(add({ options: "command=&quot;/bin/date -u&quot;" }), existing), null);
      for (const options of [
        "command=&quot;date", "command='x'", 'from="192.0.2.0/24", no-pty', "no-pty no-X11-forwarding", 'command="date', 'command="date\\"', "#no-pty",
      ]) {
        assert.equal(check(add({ options }), existing), "optionsInvalid", options);
      }
    }
  });

  it("does not check stored options left as they are", () => {
    assert.equal(check(add({ keyData: "", options: "no-pty no-x" }), null, "no-pty no-x"), null);
    assert.equal(check(add({ keyData: "", options: "" }), null, "no-pty no-x"), null);
  });
});

describe("authServerProblem", () => {
  const servers = [
    { server: "10.0.0.1", disable: false },
    { server: "10.0.0.2", disable: true },
  ];

  it("needs a new address and a key on add", () => {
    assert.equal(authServerProblem({ server: "", key: "k", disable: false }, servers, null), "serverRequired");
    assert.equal(authServerProblem({ server: " 10.0.0.1 ", key: "k", disable: false }, servers, null), "exists");
    const ipv6 = [{ server: "2001:db8::1", disable: false }];
    assert.equal(authServerProblem({ server: "2001:DB8:0::1", key: "k", disable: false }, ipv6, null), "exists");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "", disable: false }, servers, null), "keyRequired");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: false }, servers, null), null);
  });

  it("reads a key of only spaces as none", () => {
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "  ", disable: false }, servers, null), "keyRequired");
    assert.equal(authServerProblem({ server: "", key: "  ", disable: false }, servers, "10.0.0.1"), null);
  });

  it("refuses the mask typed as a key, on add and on edit", () => {
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "***", disable: false }, servers, null), "secretIsMask");
    assert.equal(authServerProblem({ server: "", key: " *** ", disable: false }, servers, "10.0.0.1"), "secretIsMask");
  });

  it("refuses a key the router or its login modules cannot hold", () => {
    const check = (key: string) => authServerProblem({ server: "10.0.0.3", key, disable: false }, servers, null);
    for (const key of ["it's", 'a"b', "k".repeat(129), "cl\u00e9", "a key"]) assert.equal(check(key), "keyInvalid", key);
    assert.equal(check("k".repeat(128)), null);
  });

  it("keeps the key on edit when left blank", () => {
    assert.equal(authServerProblem({ server: "", key: "", disable: false }, servers, "10.0.0.2"), null);
  });

  it("refuses to disable the last enabled server", () => {
    assert.equal(authServerProblem({ server: "", key: "", disable: true }, servers, "10.0.0.1"), "lastEnabledServer");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: true }, [], null), "lastEnabledServer");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: true }, servers, null), null);
  });
});

describe("operatorGroupProblem", () => {
  it("needs a new name and one allowed command", () => {
    assert.equal(operatorGroupProblem({ name: "", allow: ["show"] }, []), "nameRequired");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, ["ops"]), "exists");
    assert.equal(operatorGroupProblem({ name: "ops", allow: [] }, []), "allowRequired");
    assert.equal(operatorGroupProblem({ name: "a b", allow: ["show"] }, []), "nameInvalid");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show", "show 'x'"] }, null), "allowQuote");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, null), null);
  });
});

describe("task checks", () => {
  it("reads the lab interval forms", () => {
    for (const ok of ["", "5", "30m", "6h", "1d"]) assert.equal(taskIntervalValid(ok), true, ok);
    for (const bad of ["0", "1w", "h", "1.5h", "-1d"]) assert.equal(taskIntervalValid(bad), false, bad);
  });

  const task = (over: Partial<{ name: string; interval: string; crontabSpec: string; executablePath: string }> = {}) => ({
    name: "x",
    interval: "1h",
    crontabSpec: "",
    executablePath: "/usr/bin/true",
    ...over,
  });

  it("needs a new name on add", () => {
    assert.equal(taskProblem(task({ name: " " }), []), "nameRequired");
    assert.equal(taskProblem(task({ name: "backup" }), ["backup"]), "exists");
    assert.equal(taskProblem(task({ interval: "1w" }), null), "intervalInvalid");
    assert.equal(taskProblem(task(), null), null);
  });

  it("needs an executable path and exactly one of interval and crontab-spec", () => {
    assert.equal(taskProblem(task({ executablePath: "  " }), []), "pathRequired");
    assert.equal(taskProblem(task({ interval: "" }), null), "scheduleRequired");
    assert.equal(taskProblem(task({ crontabSpec: "0 2 * * *" }), null), "scheduleRequired");
    assert.equal(taskProblem(task({ interval: "", crontabSpec: "0 2 * * *" }), null), null);
  });
});
