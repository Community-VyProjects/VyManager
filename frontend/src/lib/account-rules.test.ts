import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { accountEmailValid, PASSWORD_BOUNDS } from "./account-rules";

describe("the account rules", () => {
  it("take the addresses Better Auth takes", () => {
    for (const email of ["jane@example.com", "Jane@Example.com", "j.doe+lab@mail.example.co.uk"]) {
      assert.equal(accountEmailValid(email), true, email);
    }
    for (const email of ["", "jane", "root@localhost", "a!b@example.com", " jane@example.com", "jane@example.c", "a..b@example.com", "jane@exa_mple.com", "ädmin@example.com"]) {
      assert.equal(accountEmailValid(email), false, email);
    }
  });

  it("are the emails the backend takes", { skip: !existsSync("../backend") }, () => {
    const backend = readFileSync("../backend/routers/user_management.py", "utf8");
    assert.ok(backend.includes(z.regexes.email.source));
  });

  it("are the bounds the auth configuration enforces", () => {
    assert.deepEqual(PASSWORD_BOUNDS, { min: 8, max: 128 });
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    assert.match(auth, /emailAndPassword: \{[^}]*minPasswordLength: PASSWORD_MIN,\s*maxPasswordLength: PASSWORD_MAX,/);
  });

  it("are the only email check and the only password lengths of the account code", () => {
    const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== "lib/account-rules.ts");
    assert.ok(sources.length > 100);
    for (const file of sources) {
      const text = readFileSync(join("src", file), "utf8");
      assert.doesNotMatch(text, /\bz\s*\.(?:string\(\)\s*\.)?email\(/, file);
      // Values that go to a router have their own limits and checks, in the code of their features.
      if (/^app\/|^components\/user-management\/|^lib\/(?:auth|credential-account|onboarding-setup)\.ts$/.test(file)) {
        // A hand-written pattern for an address, such as /^[^\s@]+@[^\s@]+$/.
        assert.doesNotMatch(text, /\[\^[^\]\n]*@[^\]\n]*\][+*]?@/, file);
        assert.doesNotMatch(text, /password\w*\.length\s*[<>]=?\s*\d|PasswordLength:\s*\d|const PASSWORD_(?:MIN|MAX|BOUNDS)\b/i, file);
      }
    }
  });
});
