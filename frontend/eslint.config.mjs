import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import noUntranslatedText from "./eslint-rules/no-untranslated-text.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// `eslint --cache` keeps a file's result until the file or this config changes.
// The rule also reads messages/, so its source and every catalog are part of
// the plugin version: an edit to either one lints every file again.
function ruleInputsHash() {
  const hash = createHash("sha256");
  const inputs = readdirSync(join(here, "messages"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of [join(here, "eslint-rules", "no-untranslated-text.mjs"), ...inputs]) {
    hash.update(file.slice(here.length)).update(readFileSync(file));
  }
  return hash.digest("hex");
}

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // UI text must come from next-intl messages (see messages/README.md).
  {
    files: ["src/**/*.tsx"],
    ignores: [
      "src/**/*.test.tsx",
      // Not imported anywhere (kept for reference); translate them if they get used again.
      "src/components/routing/ViewRoutingTableModal.tsx",
      "src/components/routing/DeleteRoutingTableModal.tsx",
      "src/components/routing/DeleteTableRouteModal.tsx",
      "src/components/firewall/zones/ZonePolicyModal.tsx",
    ],
    plugins: {
      vymanager: {
        meta: { name: "vymanager", version: ruleInputsHash() },
        rules: { "no-untranslated-text": noUntranslatedText },
      },
    },
    rules: {
      "vymanager/no-untranslated-text": [
        "error",
        {
          // Tokens that stay the same in every locale. If a word has a translation, use t().
          // Do not disable a translated label.
          allow: [
            "VyOS", "VyManager",
            "Cisco", "Babel", "Splunk", "Loki", "Telegraf", "Zabbix", "Prometheus", "Podman", "Discord",
            "VyProjects Org", "Syslog", "Switchdev",
            // Units
            "Kbps", "Mbps", "Gbps",
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
