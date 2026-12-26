import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { accountEmailValid, PASSWORD_BOUNDS } from "./account-rules";

describe("the account rules", () => {
  it("take the addresses Better Auth takes", () => {
    for (const email of ["jane@example.com", "Jane@Example.com", "j.doe+lab@mail.example.co.uk"]) {
      assert.equal(accountEmailValid(email), true, email);
    }
    for (const email of ["", "jane", "root@localhost", "a!b@example.com", " jane@example.com"]) {
      assert.equal(accountEmailValid(email), false, email);
    }
  });

  it("are the bounds the auth configuration enforces", () => {
    assert.deepEqual(PASSWORD_BOUNDS, { min: 8, max: 128 });
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    assert.match(auth, /emailAndPassword: \{[^}]*minPasswordLength: PASSWORD_MIN,\s*maxPasswordLength: PASSWORD_MAX,/);
  });

  it("are the only email check and password bounds in the source", () => {
    const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== "lib/account-rules.ts");
    assert.ok(sources.length > 100);
    for (const file of sources) {
      const text = readFileSync(join("src", file), "utf8");
      assert.doesNotMatch(text, /\bz\s*\.(?:string\(\)\s*\.)?email\(/, file);
      assert.doesNotMatch(text, /const PASSWORD_(?:MIN|MAX|BOUNDS)\b/, file);
    }
  });
});
