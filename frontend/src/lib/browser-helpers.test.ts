import assert from "node:assert/strict";
import { readdirSync, readFileSync, type Dirent } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { copyText } from "./clipboard.ts";
import { downloadBlob, downloadText, stampedFilename } from "./download.ts";
import { logCsv } from "./monitoring/log-csv.ts";
import { parseLogLine } from "./monitoring/parsers.ts";

// Copy and file download each have one helper. The source check at the end
// catches a screen growing its own clipboard or object-URL code again.

const SRC = fileURLToPath(new URL("..", import.meta.url));

type Globals = { navigator?: unknown; document?: unknown; HTMLElement?: unknown; URL: unknown };
const globals = globalThis as unknown as Globals;
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const realUrl = globals.URL;
// `copyText` asks whether the focused node is an HTMLElement; Node has no such class.
class FakeElement {}
globals.HTMLElement ??= FakeElement;

function setGlobal(name: "navigator" | "document", value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

afterEach(() => {
  for (const [name, real] of [["navigator", realNavigator], ["document", realDocument]] as const) {
    if (real) Object.defineProperty(globalThis, name, real);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  globals.URL = realUrl;
});

/** A document whose anchors and textareas record what was done to them. */
function fakeDocument(copyResult: boolean | Error, focused: unknown = null) {
  const steps: string[] = [];
  const made: Array<Record<string, unknown>> = [];
  const body = {
    appendChild: (node: { tag: string }) => steps.push(`append ${node.tag}`),
    removeChild: (node: { tag: string }) => steps.push(`remove ${node.tag}`),
  };
  const doc = {
    body,
    activeElement: focused,
    createElement: (tag: string) => {
      const node: Record<string, unknown> = {
        tag,
        style: {},
        setAttribute: () => undefined,
        focus: () => steps.push(`focus ${tag}`),
        select: () => steps.push(`select ${tag}`),
        click: () => steps.push(`click ${tag}`),
      };
      made.push(node);
      return node;
    },
    execCommand: (command: string) => {
      steps.push(`exec ${command}`);
      if (copyResult instanceof Error) throw copyResult;
      return copyResult;
    },
  };
  return { doc, steps, made };
}

describe("copyText", () => {
  it("copies through the Clipboard API where the page has it", async () => {
    const written: string[] = [];
    setGlobal("navigator", { clipboard: { writeText: async (text: string) => void written.push(text) } });
    assert.equal(await copyText("abc"), true);
    assert.deepEqual(written, ["abc"]);
  });

  it("falls back to a textarea copy when the Clipboard API refuses or is absent", async () => {
    for (const nav of [{ clipboard: { writeText: async () => Promise.reject(new Error("denied")) } }, {}]) {
      const { doc, steps, made } = fakeDocument(true);
      setGlobal("navigator", nav);
      setGlobal("document", doc);
      assert.equal(await copyText("abc"), true);
      assert.equal(made[0].value, "abc");
      assert.deepEqual(steps, ["append textarea", "focus textarea", "select textarea", "exec copy", "remove textarea"]);
    }
  });

  it("copies from inside an open dialog and hands the focus back", async () => {
    const steps: string[] = [];
    const dialog = {
      appendChild: (node: { tag: string }) => steps.push(`dialog append ${node.tag}`),
      removeChild: (node: { tag: string }) => steps.push(`dialog remove ${node.tag}`),
    };
    const Element = globals.HTMLElement as new () => object;
    const button = Object.assign(new Element(), {
      closest: (selector: string) => (selector === '[role="dialog"]' ? dialog : null),
      focus: () => steps.push("focus button"),
    });
    const { doc, steps: bodySteps } = fakeDocument(true, button);
    setGlobal("navigator", {});
    setGlobal("document", doc);
    assert.equal(await copyText("abc"), true);
    assert.deepEqual(steps, ["dialog append textarea", "dialog remove textarea", "focus button"]);
    assert.deepEqual(bodySteps, ["focus textarea", "select textarea", "exec copy"]);
  });

  it("resolves false, and never rejects, when nothing copies", async () => {
    setGlobal("navigator", {});
    for (const result of [false, new Error("blocked")]) {
      const { doc, steps } = fakeDocument(result);
      setGlobal("document", doc);
      assert.equal(await copyText("abc"), false);
      assert.equal(steps.at(-1), "remove textarea");
    }
    setGlobal("document", undefined);
    assert.equal(await copyText("abc"), false);
  });
});

describe("downloadBlob", () => {
  function fakeUrl(steps: string[]) {
    const blobs: Blob[] = [];
    globals.URL = {
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return "blob:made";
      },
      revokeObjectURL: (url: string) => steps.push(`revoke ${url}`),
    };
    return blobs;
  }

  it("clicks a link to the blob, then removes the link and frees the URL", () => {
    const { doc, steps, made } = fakeDocument(true);
    setGlobal("document", doc);
    const blobs = fakeUrl(steps);
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "application/octet-stream" });
    downloadBlob("a.bin", blob);
    assert.equal(blobs[0], blob);
    assert.equal(made[0].href, "blob:made");
    assert.equal(made[0].download, "a.bin");
    assert.deepEqual(steps, ["append a", "click a", "remove a", "revoke blob:made"]);
  });

  it("downloadText saves the text with its type through the same link", async () => {
    const { doc, steps, made } = fakeDocument(true);
    setGlobal("document", doc);
    const blobs = fakeUrl(steps);
    downloadText("a.csv", "x,y", "text/csv");
    assert.equal(blobs[0].type, "text/csv");
    assert.equal(await blobs[0].text(), "x,y");
    assert.equal(made[0].download, "a.csv");
    assert.equal(steps.includes("click a"), true);
  });
});

describe("stampedFilename", () => {
  it("names the file by prefix, UTC time and extension without colons", () => {
    assert.equal(stampedFilename("log", "csv", new Date("2026-12-21T19:05:49.123Z")), "log-2026-12-21T19-05-49.csv");
  });
});

describe("logCsv", () => {
  const entry = {
    id: 1,
    timestamp: "Dec 21 19:05:49",
    hostname: "vyos",
    severity: "error" as const,
    process: "sshd",
    pid: "42",
    message: "plain",
    raw: "",
  };

  it("writes the header row and one quoted row per entry", () => {
    assert.equal(
      logCsv([entry]),
      'Timestamp,Severity,Hostname,Process,PID,Message\n"Dec 21 19:05:49","error","vyos","sshd","42","plain"',
    );
    assert.equal(logCsv([]), "Timestamp,Severity,Hostname,Process,PID,Message");
  });

  it("keeps a comma, a quote and a line break inside their field", () => {
    const csv = logCsv([{ ...entry, process: "a,b", message: 'said "hi"\nagain' }]);
    assert.equal(csv.split("\n").slice(1).join("\n"), '"Dec 21 19:05:49","error","vyos","a,b","42","said ""hi""\nagain"');
  });

  it("exports a parsed journald line that has no hostname with an empty column", () => {
    const parsed = parseLogLine("Jun 14 15:47:56 openvpn[1234]: Initialization Sequence Completed", 7);
    if (!parsed) return assert.fail("the line did not parse");
    assert.equal(parsed.hostname, "");
    assert.equal(
      logCsv([parsed]).split("\n")[1],
      '"Jun 14 15:47:56","info","","openvpn","1234","Initialization Sequence Completed"',
    );
  });

  it("marks a value a spreadsheet would run as a formula", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) {
      const csv = logCsv([{ ...entry, hostname: `${start}cmd`, message: `${start}1+1` }]);
      assert.equal(csv.includes(`"'${start}cmd"`), true, JSON.stringify(start));
      assert.equal(csv.endsWith(`"'${start}1+1"`), true, JSON.stringify(start));
    }
    assert.equal(logCsv([{ ...entry, message: "a=b" }]).endsWith('"a=b"'), true);
  });
});

describe("one clipboard helper and one download helper", () => {
  const HELPERS = new Set(["lib/clipboard.ts", "lib/download.ts"]);
  const OWN_CODE = ["navigator.clipboard", "execCommand(", "createObjectURL", "revokeObjectURL"];

  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry: Dirent) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  it("no other source file copies or builds an object URL itself", () => {
    const files = sources(SRC);
    assert.equal(files.length > 500, true);
    const own = files
      .map((path) => relative(SRC, path).split("\\").join("/"))
      .filter((name) => !HELPERS.has(name))
      .filter((name) => {
        const text = readFileSync(join(SRC, name), "utf8");
        return OWN_CODE.some((code) => text.includes(code));
      });
    assert.deepEqual(own, []);
  });

  it("the helpers themselves hold that code", () => {
    assert.equal(readFileSync(join(SRC, "lib/clipboard.ts"), "utf8").includes("navigator.clipboard"), true);
    assert.equal(readFileSync(join(SRC, "lib/download.ts"), "utf8").includes("createObjectURL"), true);
  });
});
