import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { sessionService } from "./session.ts";

// The backup download goes through the shared download helper, and a refused backup or
// restore request shows the backend's own text or leaves the wording to the caller.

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
    const calls = stubFetch(answer(200, file, { "Content-Disposition": 'attachment; filename="site_2026.vymgr"' }));
    await sessionService.backup("a passphrase");
    assert.equal(calls[0].url, "/api/session/backup");
    assert.equal(calls[0].init.body, JSON.stringify({ passphrase: "a passphrase" }));
    assert.deepEqual(saved, [{ name: "site_2026.vymgr", blob: file }]);
  });

  it("falls back to the default file name without the header", async () => {
    const saved = stubPage();
    stubFetch(answer(200, new Blob(["x"])));
    await sessionService.backup("a passphrase");
    assert.equal(saved[0].name, "vymanager_backup.vymgr");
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

  for (const [name, run] of requests) {
    it(`${name}: the backend's detail is thrown as an Error`, async () => {
      stubFetch(answer(400, { detail: "Wrong passphrase" }));
      const err = await thrown(run);
      assert.equal(err instanceof Error, true);
      assert.equal((err as Error).message, "Wrong passphrase");
    });

    it(`${name}: an answer without a detail text carries no English text`, async () => {
      for (const body of [null, { error: "Failed to proxy request to backend" }, { detail: [{ msg: "field required" }] }, { detail: "  " }]) {
        stubFetch(answer(502, body));
        const err = await thrown(run);
        assert.equal(err instanceof Error, false, JSON.stringify(body));
        assert.deepEqual(err, { message: "", status: 502 });
      }
    });
  }
});
