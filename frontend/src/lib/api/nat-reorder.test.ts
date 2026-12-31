/**
 * Drag-save payload, and reorderRules surfaces a rejected commit.
 * Run: npx tsx src/lib/api/nat-reorder.test.ts
 */
import { caughtMessage } from "../api-error";
import { apiClient } from "./client";
import type { DestinationNATRule, SourceNATRule } from "./nat";
import { natService } from "./nat";
import { buildNatReorderItems } from "./nat-reorder";

function assert(cond: unknown, message: string): void {
  if (!cond) {
    console.error(message);
    process.exit(1);
  }
}

const redirectOnly: DestinationNATRule = {
  rule_number: "20",
  disable: false,
  exclude: false,
  log: false,
  protocol: "tcp",
  inbound_interface: { name: "eth2" },
  translation: { redirect: { port: "8080" } },
};

const backendOnly: DestinationNATRule = {
  rule_number: "10",
  disable: false,
  exclude: false,
  log: false,
  load_balance: { backends: [{ name: "10.0.0.2", weight: "50" }] },
};

// Each rule goes back exactly as GET /config returned it, minus its number.
const items = buildNatReorderItems([redirectOnly, backendOnly], ["10", "20"]);
assert(items[0].old_number === "20" && items[0].new_number === "10", "number mapping lost");
const redirectData = items[0].rule_data as Record<string, unknown>;
assert(!("rule_number" in redirectData), "rule_number must not be sent");
assert(JSON.stringify(redirectData.translation) === JSON.stringify({ redirect: { port: "8080" } }), "redirect port dropped");
assert(JSON.stringify(redirectData.inbound_interface) === JSON.stringify({ name: "eth2" }), "inbound interface dropped");
assert(!("translation_address" in redirectData), "no flattened keys may be sent");
const backendData = items[1].rule_data as Record<string, unknown>;
assert(
  JSON.stringify(backendData.load_balance) === JSON.stringify({ backends: [{ name: "10.0.0.2", weight: "50" }] }),
  "load-balance backend dropped",
);

const portOnly: SourceNATRule = {
  rule_number: "30",
  disable: false,
  exclude: false,
  log: false,
  translation: { port: "443" },
};
const sourceItems = buildNatReorderItems([portOnly], ["30"]);
const { rule_number: _number, ...portData } = portOnly;
void _number;
assert(JSON.stringify(sourceItems[0].rule_data) === JSON.stringify(portData), "source rule changed on the way out");

async function main(): Promise<void> {
  const originalPost = apiClient.post.bind(apiClient);
  apiClient.post = (async () => ({
    success: false,
    error: "translation requires address and/or port",
  })) as typeof apiClient.post;
  try {
    let threw = false;
    try {
      await natService.reorderRules("destination", []);
    } catch (err) {
      threw = true;
      const message = caughtMessage(err, "");
      assert(message.includes("translation requires"), "reorderRules hid the VyOS error");
    }
    assert(threw, "reorderRules did not throw on success=false");
  } finally {
    apiClient.post = originalPost;
  }
  console.log("nat reorder payload ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
