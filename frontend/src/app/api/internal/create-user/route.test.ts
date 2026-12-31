import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { NextRequest } from "next/server";
import { queueAfterTransactionHook } from "@better-auth/core/context";

// mock.module is only on the ESM test runner, not tsx's CJS loader:
// node --experimental-test-module-mocks --import tsx --test src/app/api/internal/create-user/route.test.ts

const SECRET = "internal-create-user-test-secret";

type StoredUser = { id: string; email: string; name: string };
type StoredAccount = {
  userId: string;
  providerId: string;
  accountId: string;
  password: string;
};

const users: StoredUser[] = [];
const accounts: StoredAccount[] = [];
let sessionCreates = 0;
let signUpCalls = 0;
let transactionCalls = 0;
let nextId = 0;
let createError: Error | null = null;
let failAfterCommit = false;

function resetStore(): void {
  users.length = 0;
  accounts.length = 0;
  sessionCreates = 0;
  signUpCalls = 0;
  transactionCalls = 0;
  nextId = 0;
  createError = null;
  failAfterCommit = false;
}

mock.module("@/lib/auth", {
  exports: {
    getAuth: async () => ({
      api: {
        signUpEmail: async (input: {
          body: { email: string; password: string; name: string };
        }) => {
          signUpCalls += 1;
          const email = input.body.email.toLowerCase();
          if (users.some((row) => row.email === email)) {
            throw new Error("User already exists. Use another email.");
          }
          sessionCreates += 1;
          const user = {
            id: `signup-${++nextId}`,
            email,
            name: input.body.name,
          };
          users.push(user);
          accounts.push({
            userId: user.id,
            providerId: "credential",
            accountId: user.id,
            password: input.body.password,
          });
          return { token: "live-session", user };
        },
      },
      $context: Promise.resolve({
        adapter: {
          transaction: async <T>(fn: (trx: object) => Promise<T>): Promise<T> => {
            transactionCalls += 1;
            return fn({});
          },
        },
        password: {
          hash: async (password: string) => `hashed:${password}`,
          config: { minPasswordLength: 8, maxPasswordLength: 128 },
        },
        internalAdapter: {
          findUserByEmail: async (email: string) => {
            const user = users.find((row) => row.email === email.toLowerCase());
            return user ? { user, accounts: [] } : null;
          },
          createUser: async (user: { email: string; name: string }) => {
            if (createError) throw createError;
            const created = {
              id: `user-${++nextId}`,
              email: user.email.toLowerCase(),
              name: user.name,
            };
            users.push(created);
            if (failAfterCommit) {
              await queueAfterTransactionHook(async () => {
                throw new Error("hook failed");
              });
            }
            return created;
          },
          linkAccount: async (account: StoredAccount) => {
            accounts.push(account);
            return account;
          },
          createSession: async () => {
            sessionCreates += 1;
            return { token: "should-not-exist" };
          },
          deleteUser: async (userId: string) => {
            const index = users.findIndex((row) => row.id === userId);
            if (index >= 0) users.splice(index, 1);
            for (let i = accounts.length - 1; i >= 0; i -= 1) {
              if (accounts[i].userId === userId) accounts.splice(i, 1);
            }
          },
        },
      }),
    }),
  },
});

function post(body: unknown, secret: string | null = SECRET): NextRequest {
  const headers = new Headers({ "content-type": "application/json" });
  if (secret !== null) headers.set("x-internal-auth", secret);
  return new NextRequest("https://vymanager.example/api/internal/create-user", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/internal/create-user", { concurrency: false }, () => {
  const previousSecret = process.env.INTERNAL_API_SECRET;

  before(() => {
    process.env.INTERNAL_API_SECRET = SECRET;
  });

  after(() => {
    if (previousSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = previousSecret;
  });

  it("creates a credential account without a session", async () => {
    resetStore();
    const { POST } = await import("./route");
    const response = await POST(
      post({
        email: "New.User@Example.com",
        password: "correct-horse",
        name: "New User",
      }),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      success: boolean;
      token?: string;
      user: { id: string; email: string; name: string };
    };
    assert.equal(body.success, true);
    assert.equal(body.token, undefined);
    assert.equal(body.user.email, "new.user@example.com");
    assert.equal(body.user.name, "New User");
    assert.equal(response.headers.getSetCookie().length, 0);
    assert.equal(signUpCalls, 0);
    assert.equal(sessionCreates, 0);
    assert.equal(transactionCalls, 1);
    assert.equal(users.length, 1);
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].providerId, "credential");
    assert.equal(accounts[0].accountId, accounts[0].userId);
    assert.equal(accounts[0].password, "hashed:correct-horse");
    assert.notEqual(accounts[0].password, "correct-horse");
  });

  it("names an account after its email when the name is missing or only spaces, and trims a given one", async () => {
    resetStore();
    const { POST } = await import("./route");
    const named = async (email: string, name: unknown) => {
      const response = await POST(post({ email, password: "correct-horse", name }));
      assert.equal(response.status, 200);
      return ((await response.json()) as { user: { name: string } }).user.name;
    };
    assert.equal(await named("spaces@example.com", "   "), "spaces");
    assert.equal(await named("tab@example.com", "\t\n"), "tab");
    assert.equal(await named("empty@example.com", ""), "empty");
    assert.equal(await named("null@example.com", null), "null");
    assert.equal(await named("missing@example.com", undefined), "missing");
    assert.equal(await named("number@example.com", 7), "number");
    assert.equal(await named("kim@example.com", "  Kim Lee  "), "Kim Lee");
  });

  it("rejects a duplicate email without inserting a session", async () => {
    resetStore();
    const { POST } = await import("./route");
    const first = await POST(
      post({ email: "taken@example.com", password: "correct-horse", name: "Taken" }),
    );
    assert.equal(first.status, 200);
    const second = await POST(
      post({ email: "Taken@Example.com", password: "another-horse", name: "Taken" }),
    );
    assert.equal(second.status, 400);
    const body = (await second.json()) as { error: string };
    assert.equal(body.error, "Email already exists");
    assert.equal(users.length, 1);
    assert.equal(accounts.length, 1);
    assert.equal(signUpCalls, 0);
    assert.equal(sessionCreates, 0);
  });

  it("returns 400 when Prisma reports a unique email constraint", async () => {
    resetStore();
    createError = new Error("Unique constraint failed on the fields: (`email`)");
    const { POST } = await import("./route");
    const response = await POST(
      post({ email: "race@example.com", password: "correct-horse", name: "Race" }),
    );
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error: string };
    assert.equal(body.error, "Email already exists");
    assert.equal(users.length, 0);
    assert.equal(signUpCalls, 0);
    assert.equal(sessionCreates, 0);
  });

  it("answers 400 for an email or a password no account can have", async () => {
    resetStore();
    const { POST } = await import("./route");
    const refusals = [
      { email: "a!b@example.com", password: "correct-horse", error: "Invalid email" },
      { email: "new@example.com", password: "x".repeat(7), error: "Password too short" },
      { email: "new@example.com", password: "x".repeat(129), error: "Password too long" },
    ];
    for (const { error, ...body } of refusals) {
      const response = await POST(post(body));
      assert.equal(response.status, 400, error);
      assert.deepEqual(await response.json(), { error });
    }
    assert.equal(users.length, 0);
    assert.equal(transactionCalls, 0);
  });

  it("returns the created user when an after-commit hook throws", async () => {
    resetStore();
    failAfterCommit = true;
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };
    try {
      const { POST } = await import("./route");
      const response = await POST(
        post({ email: "hook@example.com", password: "correct-horse", name: "Hook" }),
      );
      assert.equal(response.status, 200);
      const body = (await response.json()) as { user: { email: string } };
      assert.equal(body.user.email, "hook@example.com");
      assert.equal(users.length, 1);
      assert.equal(signUpCalls, 0);
      assert.equal(sessionCreates, 0);
    } finally {
      console.error = original;
      failAfterCommit = false;
    }
    assert.equal(errors.length, 1);
    assert.match(String(errors[0][0]), /after-commit hook failed/);
  });

  it("does not create a user when the internal secret is missing", async () => {
    resetStore();
    const { POST } = await import("./route");
    const response = await POST(
      post({ email: "new.user@example.com", password: "correct-horse", name: "New" }, null),
    );
    assert.equal(response.status, 401);
    assert.equal(users.length, 0);
    assert.equal(accounts.length, 0);
    assert.equal(signUpCalls, 0);
    assert.equal(sessionCreates, 0);
  });
});
