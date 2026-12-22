import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { answeredMessage } from "../api-error.ts";
import { sessionService } from "./session.ts";

// The backup download goes through the shared download helper, and a refused backup or
// restore request is thrown in the shape `answeredMessage` reads the backend's text from.

type Globals = { fetch: unknown; document?: unknown; URL: unknown };
const globals = globalThis as unknown as Globals;
const realFetch = globals.fetch;
const realUrl = globals.URL;
const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

afterEach(() => {
  globals.fetch = realFetch;
  globals.URL = realUrl;
  if (realDocument) Object.defineProperty(globalThis, "document", realDocument);
  else delete (globalThis as Record<string, unknown>).document;
});

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "Status Text",
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => {
      if (body instanceof Blob) throw new Error("not JSON");
      return body;
    },
    blob: async () => body,
  };
}

function stubFetch(response: ReturnType<typeof answer>) {
  const calls: Array<{ url: string; init: { method?: string; body?: unknown } }> = [];
  globals.fetch = async (url: string, init: { method?: string; body?: unknown }) => {
    calls.push({ url, init });
    return response;
  };
  return calls;
}

async function thrown(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  return assert.fail("did not throw");
}

describe("backup download", () => {
  function stubPage() {
    const saved: Array<{ name: unknown; blob: Blob }> = [];
    let current: Blob | null = null;
    globals.URL = {
      createObjectURL: (blob: Blob) => {
        current = blob;
        return "blob:backup";
      },
      revokeObjectURL: () => undefined,
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: {
        body: { appendChild: () => undefined, removeChild: () => undefined },
        createElement: () => {
          const link: Record<string, unknown> = {};
          link.click = () => {
            if (current) saved.push({ name: link.download, blob: current });
          };
          return link;
        },
      },
    });
    return saved;
  }

  it("saves the answered file under the name the backend gave", async () => {
    const saved = stubPage();
    const file = new Blob(["encrypted"]);
    // The header as backend/routers/session/session.py sends it: no quotes.
    const calls = stubFetch(answer(200, file, { "Content-Disposition": "attachment; filename=vymanager_backup_20261221_190549.vymgr" }));
    await sessionService.backup("a passphrase");
    assert.equal(calls[0].url, "/api/session/backup");
    assert.equal(calls[0].init.body, JSON.stringify({ passphrase: "a passphrase" }));
    assert.deepEqual(saved, [{ name: "vymanager_backup_20261221_190549.vymgr", blob: file }]);
  });

  it("falls back to the default file name without the header", async () => {
    const saved = stubPage();
    stubFetch(answer(200, new Blob(["x"])));
    await sessionService.backup("a passphrase");
    assert.equal(saved[0].name, "vymanager_backup.vymgr");
  });

  it("reads a quoted name and stops at the next parameter", async () => {
    for (const header of ['attachment; filename="site.vymgr"; size=12', "attachment; filename=site.vymgr; size=12"]) {
      const saved = stubPage();
      stubFetch(answer(200, new Blob(["x"]), { "Content-Disposition": header }));
      await sessionService.backup("a passphrase");
      assert.equal(saved[0].name, "site.vymgr", header);
    }
  });

  it("saves nothing when the backend refuses", async () => {
    const saved = stubPage();
    stubFetch(answer(403, { detail: "Admin only" }));
    await thrown(() => sessionService.backup("a passphrase"));
    assert.deepEqual(saved, []);
  });
});

describe("refused backup and restore requests", () => {
  const file = new Blob(["x"]) as File;
  const requests: Array<[string, () => Promise<unknown>]> = [
    ["backup", () => sessionService.backup("a passphrase")],
    ["preview", () => sessionService.previewBackup(file, "a passphrase")],
    ["restore", () => sessionService.restore(file, "a passphrase", "merge")],
  ];
  const FALLBACK = "translated fallback";

  for (const [name, run] of requests) {
    it(`${name}: the backend's detail is what the caller shows`, async () => {
      stubFetch(answer(400, { detail: "Wrong passphrase" }));
      const err = await thrown(run);
      assert.deepEqual(err, { message: "HTTP error! status: 400", status: 400, details: { detail: "Wrong passphrase" } });
      assert.equal(answeredMessage(err, FALLBACK), "Wrong passphrase");
    });

    it(`${name}: an answer without a detail text gives the caller's own text`, async () => {
      for (const body of [null, { error: "Failed to proxy request to backend" }, { detail: [{ msg: "field required" }] }, { detail: "  " }]) {
        stubFetch(answer(502, body));
        const err = await thrown(run);
        assert.equal(err instanceof Error, false, JSON.stringify(body));
        assert.equal(answeredMessage(err, FALLBACK), FALLBACK, JSON.stringify(body));
      }
    });

    it(`${name}: a request that never got an answer gives the caller's own text`, async () => {
      globals.fetch = async () => {
        throw new TypeError("Failed to fetch");
      };
      assert.equal(answeredMessage(await thrown(run), FALLBACK), FALLBACK);
    });
  }

  for (const [name, run] of requests.slice(1)) {
    it(`${name}: a 2xx answer that is not JSON is refused, not read`, async () => {
      stubFetch(answer(200, null));
      const err = await thrown(run);
      assert.deepEqual(err, { message: "HTTP error! status: 200", status: 200, details: null });
    });
  }
});

describe("backup and restore dialog", () => {
  const modal = readFileSync(
    fileURLToPath(new URL("../../components/session/BackupRestoreModal.tsx", import.meta.url)),
    "utf8",
  );

  it("shows each failure through answeredMessage with its own translated text", () => {
    for (const key of ["backup.failed", "restore.readFailed", "restore.failed"]) {
      assert.equal(modal.includes(`answeredMessage(err, t("${key}"))`), true, key);
    }
    assert.equal(modal.includes("instanceof Error"), false);
    assert.equal(modal.includes("err.message"), false);
  });
});
