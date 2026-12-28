import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { onLoginQuestioned } from "./login-signal";

// Signing out ends with a question about the login: SessionWatch, not the button, sends the
// page to the login page, also when the sign-out request itself failed.

const done: string[] = [];
let signOutFails = false;
let logoutAuthFails = false;

mock.module("@/lib/auth-client", {
  namedExports: {
    signOut: async () => {
      done.push("signOut");
      if (signOutFails) throw new Error("network");
    },
  },
});
mock.module("@/lib/api/session", {
  namedExports: {
    sessionService: {
      logoutAuth: async () => {
        done.push("logoutAuth");
        if (logoutAuthFails) throw new Error("refused");
      },
    },
  },
});

onLoginQuestioned(() => {
  done.push("asked");
});
const load = async () => (await import("./logout")).signOutFully;

beforeEach(() => {
  done.length = 0;
  signOutFails = false;
  logoutAuthFails = false;
});

describe("signOutFully", () => {
  it("disconnects, deletes the login, clears the cookie, then asks about the login", async () => {
    const signOutFully = await load();
    await signOutFully(async () => {
      done.push("disconnect");
    });
    assert.deepEqual(done, ["disconnect", "logoutAuth", "signOut", "asked"]);
  });

  it("goes on when a step before the sign-out fails", async () => {
    const signOutFully = await load();
    logoutAuthFails = true;
    await signOutFully(async () => {
      throw new Error("no instance");
    });
    assert.deepEqual(done, ["logoutAuth", "signOut", "asked"]);
  });

  it("asks about the login when the sign-out itself failed", async () => {
    const signOutFully = await load();
    signOutFails = true;
    await assert.rejects(signOutFully());
    assert.deepEqual(done, ["logoutAuth", "signOut", "asked"]);
  });
});
