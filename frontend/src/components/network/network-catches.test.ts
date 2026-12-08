import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

const dir = "src/components/network";
const files = readdirSync(dir).filter((name) => name.endsWith(".tsx"));

describe("the network components' catches", () => {
  it("show what the backend answered, not only an Error's message", () => {
    const hiding: string[] = [];
    for (const name of files) {
      const source = readFileSync(`${dir}/${name}`, "utf8");
      for (const [index, line] of source.split("\n").entries()) {
        if (/instanceof Error \? err\.message : (?!answeredMessage\(err, )/.test(line)) {
          hiding.push(`${name}:${index + 1}`);
        }
      }
    }
    assert.deepEqual(hiding, []);
  });

  it("import the shared helper wherever they use it", () => {
    for (const name of files) {
      const source = readFileSync(`${dir}/${name}`, "utf8");
      if (source.includes("answeredMessage(")) {
        assert.match(source, /^import \{ answeredMessage \} from "@\/lib\/api-error";$/m, name);
      }
    }
  });
});
