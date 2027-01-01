import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { withoutComments } from "@/lib/test-source";
import { listEditor, withDraftValue } from "../../lib/multi-value-drafts";
import { canonicalAddress, canonicalPrefix } from "../../lib/validators/ip-address";
import { wholeText } from "../../lib/validators/number-range";

// The multi-value chip editor is one shared control. These checks catch a screen
// growing its own copy again, or the control moving back into a feature folder.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
// The code of each file, read once: a commented-out line is no use of an editor or a merge.
const codeOf = new Map<string, string>();
function read(file: string): string {
  const code = codeOf.get(file) ?? withoutComments(readFileSync(join(FRONTEND, file), "utf8"), file);
  codeOf.set(file, code);
  return code;
}

const SHARED = "src/components/ui/multi-value-input.tsx";
const OLD_PATH = "src/components/service/webproxy/MultiValueInput.tsx";
const CALLERS = [
  "src/components/policies/LocalRouteModal.tsx",
  "src/components/vrf/schema/SchemaEditor.tsx",
  "src/components/service/conntrack-sync/ConntrackSyncModal.tsx",
  "src/components/service/dhcp-server/DHCPServerSettingsModal.tsx",
  "src/components/service/https/HTTPSModal.tsx",
  "src/components/service/ipoe-server/GeneralSettingsModal.tsx",
  "src/components/service/ipoe-server/IPPoolModal.tsx",
  "src/components/service/ipoe-server/InterfaceModal.tsx",
  "src/components/service/pppoe-server/GeneralSettingsModal.tsx",
  "src/components/service/pppoe-server/IPPoolModal.tsx",
  "src/components/service/pppoe-server/InterfaceModal.tsx",
  "src/components/service/monitoring/ZabbixModal.tsx",
  "src/components/service/monitoring/TelegrafPrometheusClientModal.tsx",
  "src/components/service/monitoring/PrometheusExporterModal.tsx",
  "src/components/service/dns-dynamic/DNSDynamicEntryModal.tsx",
  "src/components/service/mdns/MdnsSettingsModal.tsx",
  "src/components/service/salt-minion/SaltMinionSettingsModal.tsx",
  "src/components/service/snmp/SNMPCommunityModal.tsx",
  "src/components/service/snmp/SNMPGeneralSettingsModal.tsx",
  "src/components/service/snmp/SNMPv3ViewModal.tsx",
  "src/components/service/webproxy/WebProxyRuleModal.tsx",
  "src/components/service/webproxy/WebProxySettingsModal.tsx",
  "src/components/service/webproxy/WebProxySourceGroupModal.tsx",
  "src/components/service/webproxy/WebProxySquidGuardModal.tsx",
  "src/components/igmp-proxy/IgmpProxySetupModal.tsx",
  "src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx",
  "src/components/pim/PimRpAddressModal.tsx",
  "src/components/pim/PimInterfaceModal.tsx",
  "src/components/pim6/Pim6RpAddressModal.tsx",
  "src/components/pim6/Pim6InterfaceModal.tsx",
  "src/components/vpn/l2tp/GeneralSettingsModal.tsx",
  "src/components/vpn/l2tp/IPPoolModal.tsx",
  "src/components/vpn/ipsec/AuthPSKModal.tsx",
  "src/components/vpn/ipsec/PoolModal.tsx",
  "src/components/vpn/ipsec/RemoteAccessModal.tsx",
  "src/components/vpn/ipsec/SiteToSiteModal.tsx",
  "src/components/high-availability/VrrpGroupModal.tsx",
  "src/components/load-balancing/HAProxyRuleModal.tsx",
];
// Screens that also draw badges which are not chips (a backend's mode, a VLAN id in a table).
const CALLERS_WITH_OTHER_BADGES = [
  "src/components/load-balancing/HAProxyServiceModal.tsx",
  "src/components/system/settings/SyslogRemoteModal.tsx",
];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(FRONTEND, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(FRONTEND, rel)).isDirectory()) out.push(...sources(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Structure locks (the "chip editor structure" suite at the end of this file). Their scans walk
// every non-test source under `src`, so a new caller is covered without being listed. The tables
// below (MERGE_SHAPE_EXEMPT, KEYED_MERGES) are hand-listed; each is compared with a scan in both
// directions, so a row that matches nothing and a hit that has no row both fail.
// ---------------------------------------------------------------------------

const MERGE_MODULE = "src/lib/multi-value-drafts.ts";
const SOURCES = sources("src").filter((file) => !/\.test\.tsx?$/.test(file));

/** Every `<MultiValueInput ... />` element of a source, each up to its closing `/>`. */
function editors(src: string): string[] {
  return src.match(/<MultiValueInput\s(?:(?!\/>)[\s\S])*\/>/g) ?? [];
}

/** The text between the braces of `name={...}` in a JSX element, or null when the attribute is absent. */
function attribute(element: string, name: string): string | null {
  const start = element.search(new RegExp(`\\b${name}=\\{`));
  if (start < 0) return null;
  const from = element.indexOf("{", start) + 1;
  let depth = 1;
  let at = from;
  for (; depth > 0 && at < element.length; at++) {
    if (element[at] === "{") depth++;
    else if (element[at] === "}") depth--;
  }
  return element.slice(from, at - 1);
}

/** The top-level arguments of every `name(...)` call in a source. */
function callArguments(src: string, name: string): string[][] {
  const calls: string[][] = [];
  const open = `${name}(`;
  for (let at = src.indexOf(open); at >= 0; at = src.indexOf(open, at + 1)) {
    if (/[\w.]/.test(src[at - 1] ?? "")) continue;
    const args: string[] = [];
    let depth = 1;
    let arg = "";
    for (let i = at + open.length; depth > 0 && i < src.length; i++) {
      const c = src[i];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      if (depth === 0) break;
      if (c === "," && depth === 1) {
        args.push(arg.trim());
        arg = "";
      } else arg += c;
    }
    if (arg.trim()) args.push(arg.trim());
    calls.push(args);
  }
  return calls;
}

/** The statement that defines `name` (a `const` or a function) in a source: its lines down to the end of the statement. */
function definition(src: string, name: string): string | null {
  const lines = src.split("\n");
  const first = lines.findIndex((line) => new RegExp(`^\\s*(export )?(const|function) ${name}\\b`).test(line));
  if (first < 0) return null;
  const indent = lines[first].match(/^\s*/)?.[0] ?? "";
  // A block body ends at the brace of the statement's own indent, an expression at its first `;`.
  const block = /\{\s*$/.test(lines[first]);
  const last = lines.findIndex((line, index) => index >= first && (block ? index > first && line.startsWith(`${indent}}`) : /;\s*$/.test(line)));
  return lines.slice(first, last < 0 ? first + 1 : last + 1).join("\n");
}

/**
 * What a list-edit handler of a chip editor may not be: a wrapper of its own that sets and then
 * clears the save-check error. `listEditor` is that wrapper for every caller.
 */
const SETTER_WRAPPER = /\((\w+): \(\w+: [^()]*\) => void\) => \(\w+(?:: [^()]*)?\) => \{\s*\1\(\w+\);\s*setError\(null\);?\s*\}/;

/** A call that clears an error state: `setError(null)`, `setIssue(null)`, `setErrors({})`, `setProblem("")`. */
const CLEARS_ERROR = /\bset\w*(?:Error|Problem|Issue)\w*\((?:null|undefined|\{\}|""|\[\])\)/;

/**
 * Whether code clears a save-check error: by a clearing call of its own, or by calling a local
 * helper that takes nothing and clears (`clearErrors()`, `resetError()`).
 */
function clearsError(src: string, code: string): boolean {
  if (CLEARS_ERROR.test(code)) return true;
  return [...code.matchAll(/\b([A-Za-z_]\w*)\(\)/g)].some(([, called]) => clearingHelper(src, called));
}

/** Whether `name` is a local helper that takes nothing and clears an error state. */
function clearingHelper(src: string, name: string): boolean {
  const body = definition(src, name);
  return body !== null && new RegExp(`(const ${name} = \\(\\) =>|function ${name}\\(\\))`).test(body) && CLEARS_ERROR.test(body);
}

/** Problems with the `onChange` / `onDraftChange` handlers of one source's chip editors. */
function listEditProblems(src: string): string[] {
  const problems: string[] = [];
  const elements = editors(src);
  const outside = elements.reduce((rest, element) => rest.replace(element, ""), src);
  for (const element of elements) {
    for (const name of ["onChange", "onDraftChange"]) {
      const handler = attribute(element, name) ?? "";
      if (clearsError(src, handler)) problems.push(`${name} clears the error inline: ${handler}`);
      for (const [called] of handler.matchAll(/\b[A-Za-z_]\w*\b/g)) {
        const body = definition(src, called);
        // The clearing helper itself is no wrapper: a handler that calls it is the inline case above.
        if (!body || clearingHelper(src, called) || !clearsError(src, body) || new RegExp(`const ${called} = listEditor\\(`).test(body)) continue;
        // A helper every field of the dialog goes through is not a list wrapper; one only chip editors call is.
        const usedElsewhere = outside.replace(body, "").match(new RegExp(`\\b${called}\\b`));
        if (!usedElsewhere) problems.push(`${name} goes through the list-only wrapper ${called}`);
      }
    }
  }
  return [...new Set(problems)];
}

/** A plain access: `state`, `state.field`, `state?.field`, `state[key]`, each with an optional `?? ""`. */
const ACCESS = String.raw`[A-Za-z_]\w*(?:\??\.\w+|\[[^\]{}]*\])*(?:\s*\?\?\s*"")?`;

/**
 * A JSX attribute that only passes a value on: `x={state}`, `x={state.field}`, or an object built
 * of such accesses, `x={{ eui64: state.eui64 }}`.
 */
const PASSED_ON = new RegExp(String.raw`\b\w+=\{\s*(?:${ACCESS}|\{\s*(?:\w+:\s*${ACCESS}\s*,?\s*)+\})\s*\}`, "g");

/**
 * The merge half of "every editor holds its add-box text": the text must be read by something other
 * than the editor's own props, or a save drops it. `expr` is an editor's `draft` expression in `file`.
 * Returns null when the text is read, else what is missing.
 *
 * How the read is looked for, by where the text lives:
 * - state of this file (`const [x, setX] = useState`): outside the editors and the declaration, the
 *   state is used as a whole (`x`, merged or handed to a function) or by the editor's own field
 *   (`x.field`, `x[`). A JSX attribute that only passes it on (`drafts={x}`) does not count.
 * - a prop of the component the editor is in: every file that renders that component and passes the
 *   prop is checked the same way with the expression it passes.
 * - anything else (a row of a mapped list, a form object handed down by spread): the expression's
 *   last property name (`row.excludeDraft` -> `excludeDraft`) is read as a property, or taken by
 *   a destructured parameter, in this file outside the editors, in a file of its folder or in a
 *   `src/lib` module. A property inside a call's or an index's brackets is its key and is not looked for.
 * - a helper call (`sourceDraft(join.group)`), whatever its arguments, or a bare name that is
 *   neither state nor prop: the name is used outside the editors besides its own definition.
 * Limits: it proves a read, not that the read is a merge; add-box text kept as a field of the form
 * object passes when the form is used at all (its merge is the save-ops normalizer's, covered by
 * that module's tests); and a property name is matched by name, not by type.
 */
function addBoxTextUnread(file: string, expr: string, source?: string, depth = 0): string | null {
  const src = source ?? read(file);
  // What may read the text: the code outside the editors, without import paths and
  // JSX attributes that only pass a value on. Such an attribute is no read: the editor in the
  // section that receives it is followed back to this file, where something else must read the text.
  const outside = editors(src)
    .reduce((rest, element) => rest.replace(element, ""), src)
    .replace(/\bfrom "[^"]*";$/gm, "")
    .replace(PASSED_ON, "");
  const text = expr.replace(/\s*\?\?\s*""\s*$/, "").trim();
  const [, root, rest] = text.match(/^([A-Za-z_]\w*)([\s\S]*)$/) ?? [];
  if (!root) return `${file}: cannot read the draft expression ${expr}`;

  const declared = outside.match(new RegExp(`^.*const \\[${root}, \\w+\\] = useState.*$`, "m"));
  if (declared) {
    const code = outside.replace(declared[0], "");
    const whole = new RegExp(`(?<![\\w.])${root}\\b(?!\\s*(?:\\.|\\[|\\?\\.|:|=(?!=)))`);
    const field = rest.match(/^\??\.(\w+)/);
    // A text read by a computed key (`x[key]`) is read by any of its keys or fields.
    const own = field ? new RegExp(`(?<![\\w.])${root}\\??\\.${field[1]}\\b`) : rest.startsWith("[") ? new RegExp(`(?<![\\w.])${root}(?:\\[|\\??\\.\\w)`) : null;
    return whole.test(code) || own?.test(code) ? null : `${file}: the state ${root} of ${expr} is only shown and set`;
  }

  const before = src.slice(0, src.indexOf(`draft={${expr}}`));
  const component = [...before.matchAll(/^(?:export )?function ([A-Z]\w*)\(([\s\S]*?)\) \{$/gm)].pop();
  if (component && depth < 4 && new RegExp(`\\b${root}\\b`).test(component[2])) {
    const passed: [string, string][] = [];
    for (const renderer of SOURCES) {
      for (const element of read(renderer).match(new RegExp(`<${component[1]}\\s(?:(?!\\/>)[\\s\\S])*\\/>`, "g")) ?? []) {
        const value = attribute(element, root);
        if (value !== null) passed.push([renderer, value]);
      }
    }
    if (passed.length > 0) {
      for (const [renderer, value] of passed) {
        // An object built in place (`drafts={{ eui64: form.drafts.x }}`) is read through the field the editor uses.
        const field = rest.match(/^\.(\w+)$/)?.[1];
        const built = field ? value.match(new RegExp(`^\\{[\\s\\S]*\\b${field}: ([^,}]+)[\\s\\S]*\\}$`))?.[1] : undefined;
        const unread = addBoxTextUnread(renderer, built ?? `${value.replace(/\s*\?\?\s*""\s*$/, "")}${rest}`, undefined, depth + 1);
        if (unread) return unread;
      }
      return null;
    }
  }

  // The text's own path: what is inside a call's or an index's brackets (`helper(join.group)`,
  // `texts[row.name]`) names its key, not the text, so a property there is not the one to look for.
  let path = text;
  while (/[([][^()[\]]+[)\]]/.test(path)) path = path.replace(/\([^()[\]]+\)/g, "()").replace(/\[[^()[\]]+\]/g, "[]");
  // A helper call (`sourceDraft(join.group)`) is checked as a helper, below.
  const property = path.startsWith(`${root}(`) ? undefined : [...path.matchAll(/\.(\w+)(?![\w(])/g)].pop()?.[1];
  if (property) {
    // Read as a property, or taken out of a row by a destructured parameter (`({ localDraft, ...row }) =>`).
    const reads = new RegExp(`\\.${property}\\b(?!\\s*=(?!=))|\\(\\{[^{}]*\\b${property}\\b[^{}]*\\}\\) =>`);
    const folder = file.slice(0, file.lastIndexOf("/") + 1);
    const places = [outside, ...SOURCES.filter((other) => other !== file && (other.startsWith("src/lib/") || other.startsWith(folder))).map(read)];
    return places.some((code) => reads.test(code)) ? null : `${file}: nothing reads .${property} of ${expr}`;
  }
  const body = definition(src, root) ?? "";
  return new RegExp(`\\b${root}\\b`).test(outside.replace(body, "")) ? null : `${file}: ${expr} is only shown`;
}

/** A private add-box merge, by shape. `caught` must match and `clean` must not. */
const MERGE_SHAPES: { name: string; shape: RegExp; caught: string; clean: string }[] = [
  {
    name: "append when the text is not blank",
    shape: /\.trim\(\)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*[\w.[\]]+(?:\.trim\(\))?\]\s*:/,
    caught: "(draft.trim() ? [...values, draft] : values)",
    clean: "checked ? [...values, value] : values.filter((item) => item !== value)",
  },
  {
    name: "append the held text when there is one",
    shape: /\b(\w+)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*\1\]\s*:/,
    caught: "ranges: pending ? [...ranges, pending] : ranges",
    clean: "checked ? [...draft.pools, name] : draft.pools.filter((item) => item !== name)",
  },
  {
    name: "append the text when it is not listed",
    shape: /!\s*[\w.[\]]+\.includes\((\w+)\)\s*\?\s*\[\.\.\.[\w.[\]]+,\s*\1\]/,
    caught: "text && !items.includes(text) ? [...items, text] : items",
    clean: "ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]",
  },
  {
    name: "spread the list with its add-box text",
    shape: /\[\.\.\.[\w.[\]]+,\s*(?!\.)[\w.[\]?]*(?:[Pp]ending|[Tt]yped|[Dd]raft|Input)[\w.[\]?]*(?:\.trim\(\))?\]/,
    caught: "[...keyed([...values, pending]).values()]",
    clean: "[...values, value]",
  },
  {
    name: "spread the list with the add-box text of its key",
    shape: /\[\.\.\.[\w.[\]]+,\s*(?!\.)[\w.[\]?]*(?:[Pp]ending|[Tt]yped|[Dd]raft|Input)[\w.[\]?]*(?:\.trim\(\))?\]/,
    caught: "[...values, pending[key]].map(text).filter(Boolean)",
    clean: "[...draft.prefixes, row]",
  },
  {
    name: "spread the list with the add-box text of its form",
    shape: /\[\.\.\.[\w.[\]]+,\s*(?!\.)[\w.[\]?]*(?:[Pp]ending|[Tt]yped|[Dd]raft|Input)[\w.[\]?]*(?:\.trim\(\))?\]/,
    caught: "addresses: [...form.addresses, drafts.addresses],",
    clean: "[...draft.facilities, ...picked]",
  },
  {
    name: "keep the list when the text is listed, else append it",
    shape: /([\w.[\]]+)\.includes\((\w+)\)\s*\?\s*\1\s*:\s*\[\.\.\.\1,\s*\2\]/,
    caught: "values.includes(text) ? values : [...values, text]",
    clean: "ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]",
  },
  {
    name: "blank the text when it is listed",
    shape: /\.includes\((?:[^()]|\([^()]*\))*\)\s*\?\s*""\s*:/,
    caught: 'const unfinished = list.includes(text) ? "" : text;',
    clean: 'names.includes(name) ? name : ""',
  },
  {
    name: "blank the text when some listed value equals it",
    shape: /\.some\((?:[^;?]|\?\.)*\)\s*\?\s*""\s*:\s*\w+/,
    caught: 'draft.hostnames.some((value) => text(value) === trimmed) ? "" : trimmed',
    clean: 'rows.some((row) => row.name === name) ? t("exists") : ""',
  },
  {
    name: "blank the text when some listed value has its key",
    shape: /\.some\((?:[^;?]|\?\.)*\)\s*\?\s*""\s*:\s*\w+/,
    caught: 'listed.some((item) => canonicalPrefix(text(item)) === canonicalPrefix(trimmed)) ? "" : trimmed',
    clean: "submitted.hostnames === draft.hostnames ? \"\" : typed.trim()",
  },
  {
    name: "test whether the trimmed text is listed",
    shape: /\.includes\([\w.]+\.trim\(\)\)/,
    caught: 'draft.servers.includes(typed.trim()) ? "" : typed.trim()',
    clean: "withDraftValue(draft.servers, typed) === draft.servers",
  },
  {
    name: "a merge helper of its own",
    shape: /\b(?:const|function)\s+(?:listWithDraft|listWithPending|withDraft|withPending|addPending)\b/,
    caught: "const withDraft = (values: string[], draft: string) =>",
    clean: "export function withDrafts(form: DummyForm, drafts: DummyDrafts): DummyForm {",
  },
];

/** Text a merge shape matches that is no add-box merge: [file, matched text, why]. */
const MERGE_SHAPE_EXEMPT: [string, string, string][] = [
  ["src/components/authentication/RoleMappingManager.tsx", "names.includes(group) ? names : [...names, group]", "a group kept in the panel's list of names, with no add box"],
  ["src/components/ospf/OspfAuthFields.tsx", "[...modes, draft.mode]", "the offered modes plus the stored one, the options of a select"],
  ["src/components/service/monitoring/BlackboxModuleModal.tsx", ".includes(name.trim())", "a module name that already exists"],
  ["src/components/vpn/ImportConfigModal.tsx", ".includes(interfaceName.trim())", "an interface name that already exists"],
  ["src/lib/api/tunnel-save-ops.ts", ".includes(encapsulation.trim())", "an encapsulation looked up in a fixed list"],
  ["src/lib/validators/port-protocol.ts", ".includes(protocol.trim())", "a protocol looked up in a fixed list"],
];

/**
 * Every save merge that compares by a key, once per editor of a list it serves; the editor gets that key:
 * [merge file, the merge call, editor file, the editor's `values`, the editor's `compareKey`].
 * A merge inside a helper that takes the key as a parameter names, sixth, the helper call that passes
 * this list's key. An editor in a shared section that takes the key as a prop names, seventh, the
 * caller's file and the prop it passes.
 */
type KeyedMerge = [string, string, string, string, string, string?, [string, string]?];
const KEYED_MERGES: KeyedMerge[] = [
  ["src/components/dashboard/router-setup.ts", "withDraftValue(draft.nameServers, draft.nameServerDraft, canonicalAddress)",
    "src/components/dashboard/RouterSetupWizard.tsx", "draft.nameServers", "canonicalAddress"],
  ["src/components/high-availability/VrrpGroupModal.tsx", "withDraftValue(draft.peer_addresses, peerDraft, canonicalAddress)",
    "src/components/high-availability/VrrpGroupModal.tsx", "draft.peer_addresses", "canonicalAddress"],
  ["src/components/load-balancing/HAProxyServiceModal.tsx", "withDraftValue(form.listen_addresses, drafts.address, canonicalAddress)",
    "src/components/load-balancing/HAProxyServiceModal.tsx", "form.listen_addresses", "canonicalAddress"],
  ["src/components/service/lldp/LLDPSettingsModal.tsx", "withDraftValue(draft.managementAddresses, addressDraft, canonicalAddress)",
    "src/components/service/lldp/LLDPSettingsModal.tsx", "draft.managementAddresses", "canonicalAddress"],
  ["src/components/service/salt-minion/SaltMinionSettingsModal.tsx", "withDraftValue(draft.masters, masterDraft, canonicalAddress)",
    "src/components/service/salt-minion/SaltMinionSettingsModal.tsx", "draft.masters", "canonicalAddress"],
  ["src/components/service/monitoring/PrometheusExporterModal.tsx", "withDraftValue(ospfInstances, wholeText(ospfDraft), wholeText)",
    "src/components/service/monitoring/PrometheusExporterModal.tsx", "ospfInstances", "wholeText"],
  ["src/components/service/ssh/SSHConnectionModal.tsx", "withDraftValue(ports, portDraft, wholeText)",
    "src/components/service/ssh/SSHConnectionModal.tsx", "ports", "wholeText"],
  ["src/components/service/ssh/SSHConnectionModal.tsx", "withDraftValue(listenAddresses, listenDraft, canonicalAddress)",
    "src/components/service/ssh/SSHConnectionModal.tsx", "listenAddresses", "canonicalAddress"],
  ["src/components/service/ssh/SSHProtectionModal.tsx", "withDraftValue(allowFrom, allowFromDraft, canonicalPrefix)",
    "src/components/service/ssh/SSHProtectionModal.tsx", "allowFrom", "canonicalPrefix"],
  ["src/components/sites/router-access.ts", "withDraftValue(draft.addresses, draft.addressDraft, canonicalAddress)",
    "src/components/sites/WanLimitFields.tsx", "draft.addresses", "canonicalAddress"],
  // One merge, two editors: the interface patterns are the members no interface pick holds.
  ["src/lib/api/firewall-groups-save-ops.ts", "withDraftValue(draft.members, drafts.members, members.key)",
    "src/components/firewall/GroupModal.tsx", "patterns", "entry.members?.key"],
  ["src/lib/api/firewall-groups-save-ops.ts", "withDraftValue(draft.members, drafts.members, members.key)",
    "src/components/firewall/GroupModal.tsx", "draft.members", "entry.members.key"],
  ["src/lib/api/https-save-ops.ts", "withDraftValue(form.listenAddresses, drafts.listenAddresses, canonicalPrefix)",
    "src/components/service/https/HTTPSModal.tsx", "form.listenAddresses", "canonicalPrefix"],
  ["src/lib/api/https-save-ops.ts", "withDraftValue(form.allowClientAddresses, drafts.allowClientAddresses, canonicalPrefix)",
    "src/components/service/https/HTTPSModal.tsx", "form.allowClientAddresses", "canonicalPrefix"],
  ["src/lib/api/local-route-save-ops.ts", "withDraftValue(form[key], drafts[key], canonicalPrefix)",
    "src/components/policies/LocalRouteModal.tsx", "form[addresses]", "canonicalPrefix"],
  ["src/lib/api/mpls-save-ops.ts", "withDraftValue(draft[f].addresses, drafts[f], canonicalPrefix)",
    "src/components/mpls/MplsLdpTargetedModal.tsx", "value.addresses", "canonicalPrefix"],
  ["src/lib/api/nhrp-save-ops.ts", "withDraftValue(draft.multicast, draft.multicastDraft, canonicalPrefix)",
    "src/components/nhrp/NhrpTunnelModal.tsx", "draft.multicast", "canonicalPrefix"],
  ["src/lib/api/nhrp-save-ops.ts", "withDraftValue(draft.nbmaAddresses, draft.nbmaDraft, canonicalPrefix)",
    "src/components/nhrp/NhrpNhsModal.tsx", "draft.nbmaAddresses", "canonicalPrefix"],
  ["src/lib/api/router-advert-save-ops.ts", "withDraftValue(draft[field], drafts[field], (value) => listKey(field, value))",
    "src/components/service/router-advert/RouterAdvertInterfaceModal.tsx", "draft[field]", "(value) => listKey(field, value)"],
  ["src/lib/api/snmp-save-ops.ts", "withDraftValue(draft.clients, drafts.clients, canonicalPrefix)",
    "src/components/service/snmp/SNMPCommunityModal.tsx", "draft.clients", "canonicalPrefix"],
  ["src/lib/api/snmp-save-ops.ts", "withDraftValue(draft.networks, drafts.networks, canonicalPrefix)",
    "src/components/service/snmp/SNMPCommunityModal.tsx", "draft.networks", "canonicalPrefix"],
  ["src/lib/api/ntp-save-ops.ts", "withDraftValue(draft.listenAddresses, drafts.listenAddresses, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.listenAddresses", "canonicalPrefix"],
  ["src/lib/api/ntp-save-ops.ts", "withDraftValue(draft.allowClients, drafts.allowClients, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.allowClients", "canonicalPrefix"],
  ["src/lib/api/ntp-save-ops.ts", "withDraftValue(draft.sourceAddresses, drafts.sourceAddresses, canonicalPrefix)", "src/components/service/ntp/NTPGlobalSettingsModal.tsx", "draft.sourceAddresses", "canonicalPrefix"],
  ["src/lib/api/pim6-save-ops.ts", "withDraftValue(groups, joinGroupDraft, canonicalPrefix)",
    "src/components/pim6/Pim6InterfaceModal.tsx", "joinGroups", "canonicalPrefix"],
  ["src/lib/api/pim6-save-ops.ts", "withDraftValue(join.sources, sourceDraft(join.group), canonicalPrefix)",
    "src/components/pim6/Pim6InterfaceModal.tsx", "join.sources", "canonicalPrefix"],
  ["src/lib/api/pim6-save-ops.ts", "withDraftValue(groups, groupDraft, canonicalPrefix)",
    "src/components/pim6/Pim6RpAddressModal.tsx", "groups", "canonicalPrefix"],
  ["src/lib/api/dhcpv6-relay-save-ops.ts", 'withDraftValue(row.addresses, drafts[row.interface] ?? "", canonicalPrefix)',
    "src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx", "row.addresses", "canonicalPrefix"],
  ["src/lib/api/vpp-save-ops.ts", "withDraftValue(form.addresses, drafts.addresses, canonicalPrefix)",
    "src/components/vpp/VppModal.tsx", "draft.addresses", "canonicalPrefix"],
  ["src/lib/api/vpp-save-ops.ts", 'withDraftValue(v.addresses, drafts.vifAddresses[i] ?? "", canonicalPrefix)',
    "src/components/vpp/VppModal.tsx", "v.addresses", "canonicalPrefix"],
  ["src/lib/api/loopback-save-ops.ts", "withDraftValue(form.addresses, drafts.addresses, canonicalPrefix)",
    "src/components/interfaces/LoopbackModal.tsx", "form.addresses", "canonicalPrefix"],
  ["src/lib/api/vti-save-ops.ts", "withDraftValue(form.addresses, drafts.addresses, valueKey)",
    "src/components/interfaces/VtiModal.tsx", "form.addresses", "valueKey"],
  ["src/lib/api/vti-save-ops.ts", "withDraftValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64, valueKey)",
    "src/components/interfaces/VtiModal.tsx", "form.ipv6_address_eui64", "valueKey"],
  ["src/lib/api/tunnel-save-ops.ts", "withDraftValue(form.addresses, drafts.addresses, valueKey)",
    "src/components/interfaces/TunnelModal.tsx", "form.addresses", "valueKey"],
  ["src/lib/api/tunnel-save-ops.ts", "withDraftValue(form.ipv6_address_eui64, drafts.ipv6_address_eui64, valueKey)",
    "src/components/interfaces/TunnelModal.tsx", "form.ipv6_address_eui64", "valueKey"],
  ["src/lib/api/bgp-save-ops.ts", "withDraftValue(form.confederation.peers, form.confederation.peersDraft, wholeText)",
    "src/components/bgp/BgpContent.tsx", "params.confederation.peers", "wholeText"],
  // One merge for every DHCPv6 list: the module compares them all by `valueKey`.
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withDraftValue(values, draft, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerGlobalModal.tsx", "draft.nameServers", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withDraftValue(values, draft, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerOptionsEditor.tsx", "value.lists[name] ?? []", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withDraftValue(values, draft, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx", "draft.ipv6Addresses", "valueKey"],
  ["src/lib/api/dhcpv6-server-save-ops.ts", "withDraftValue(values, draft, valueKey)",
    "src/components/service/dhcpv6-server/DHCPv6ServerStaticMappingModal.tsx", "draft.ipv6Prefixes", "valueKey"],
  // Every list of the VRF schema dialogs.
  ["src/lib/api/vrf-schema-save-ops.ts", "withDraftValue(Array.isArray(list) ? list : [], drafts[key] ?? \"\", schemaListKey)",
    "src/components/vrf/schema/SchemaEditor.tsx", "(value as string[]) || []", "schemaListKey"],
  // Helpers that take the list's key: each list is named by the helper call that passes it.
  ["src/lib/api/dns-forwarding-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/service/dns-forwarding/DNSForwardingSettingsModal.tsx", "draft[key]", "addressKey",
    "list(draft[key], drafts[key], addressKey)"],
  ["src/lib/api/dns-forwarding-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/service/dns-forwarding/DNSForwardingAuthDomainModal.tsx", "row.values", "multiRecordKey(type)",
    "list(x.values, x.draft, multiRecordKey(type))"],
  ["src/lib/api/openvpn-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/openvpn/OpenvpnFieldControls.tsx", "form[list]", "openvpnListKey(list)",
    "list(f[name], f.drafts[name], openvpnListKey(name))"],
  ["src/lib/api/openvpn-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/network/EthernetSubInterfaceFields.tsx", "ipv6.address_eui64", "eui64Key",
    "list(f[name], f.drafts[name], openvpnListKey(name))",
    ["src/components/openvpn/OpenvpnIpFields.tsx", 'eui64Key={openvpnListKey("ipv6_address_eui64")}']],
  ["src/lib/api/openvpn-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/openvpn/OpenvpnServerFields.tsx", "row.subnet", "canonicalPrefix",
    "list(row.subnet, row.subnet_draft, canonicalPrefix)"],
  ["src/lib/api/openvpn-save-ops.ts", "withDraftValue(values, draft, key)",
    "src/components/openvpn/OpenvpnServerFields.tsx", "row.push_route", "canonicalPrefix",
    "list(row.push_route, row.push_route_draft, canonicalPrefix)"],
];

/** The function a key expression calls (`openvpnListKey(list)` calls `openvpnListKey`), or null for a plain name. */
function keyFunction(key: string): string | null {
  return key.match(/^([\w.]+)\(/)?.[1] ?? null;
}

/** Whether an editor's key is its merge's key: the same text, the same key function, or the entry the merge reads it from. */
function sameKey(editorKey: string, mergeKey: string): boolean {
  if (editorKey === mergeKey) return true;
  if (keyFunction(mergeKey) !== null && keyFunction(editorKey) === keyFunction(mergeKey)) return true;
  return mergeKey.includes(".") && editorKey.replace("?.", ".").endsWith(`.${mergeKey}`);
}

describe("multi-value input", () => {
  it("lives in components/ui", () => {
    assert.ok(existsSync(join(FRONTEND, SHARED)));
    assert.ok(!existsSync(join(FRONTEND, OLD_PATH)));
    assert.match(read(SHARED), /export function MultiValueInput\(/);
  });

  it("names its controls when the caller passes no names", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const inputId = id ?? autoId;"));
    assert.ok(src.includes("<Label htmlFor={inputId}>"));
    assert.ok(src.includes('aria-label={addLabel ?? tc("addValue", { label })}'));
    assert.ok(src.includes('aria-label={removeLabel ? removeLabel(v) : tc("removeValue", { value: v })}'));
  });

  it("is imported from components/ui only", () => {
    for (const file of sources("src")) {
      if (file.endsWith("multi-value-input.test.ts")) continue;
      const src = read(file);
      assert.ok(!src.includes("webproxy/MultiValueInput"), file);
      assert.ok(!src.includes('from "./MultiValueInput"'), file);
    }
  });

  it("replaces the local chip editors", () => {
    for (const file of CALLERS) {
      const src = read(file);
      assert.ok(src.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'), file);
      assert.ok(src.includes("<MultiValueInput"), file);
      assert.ok(!/function ListField\(/.test(src), file);
      // Chips are drawn only by the shared editors, never by the screen itself.
      assert.ok(!src.includes("<Badge"), file);
    }
    for (const file of CALLERS_WITH_OTHER_BADGES) {
      const src = read(file);
      assert.ok(src.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'), file);
      assert.ok(src.includes("<MultiValueInput"), file);
      // A chip is a badge holding a remove button; the badges left here hold none.
      assert.doesNotMatch(src, /<Badge\b[^>]*>(?:(?!<\/Badge>)[\s\S])*<button/, file);
    }
  });

  it("picks listen interfaces with the shared interface multi-select", () => {
    const src = read("src/components/service/dhcp-server/DHCPServerSettingsModal.tsx");
    assert.ok(src.includes("<InterfaceMultiSelect"));
    assert.ok(!src.includes("<InterfaceSelect"));
  });

  it("gives every chip list an editor and saves its add-box text", () => {
    const lists: [string, string, string][] = [
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.listen_addresses", "listenDraft"],
      ["src/components/service/conntrack-sync/ConntrackSyncModal.tsx", "draft.ignore_addresses", "ignoreDraft"],
      ["src/components/service/dhcp-server/DHCPServerSettingsModal.tsx", "listenAddresses", "addressDraft"],
      ["src/components/service/ipoe-server/GeneralSettingsModal.tsx", "gatewayAddresses", "gatewayDraft"],
      ["src/components/service/ipoe-server/GeneralSettingsModal.tsx", "nameServers", "nameServerDraft"],
      ["src/components/service/ipoe-server/IPPoolModal.tsx", "ranges", "rangeDraft"],
      ["src/components/service/ipoe-server/InterfaceModal.tsx", "vlans", "vlanDraft"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.service_names", "serviceNameDraft"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.name_servers", "nameServerDraft"],
      ["src/components/service/pppoe-server/GeneralSettingsModal.tsx", "draft.wins_servers", "winsServerDraft"],
      ["src/components/service/pppoe-server/IPPoolModal.tsx", "draft.ranges", "rangeDraft"],
      ["src/components/service/pppoe-server/InterfaceModal.tsx", "draft.vlans", "vlanDraft"],
      ["src/components/service/monitoring/ZabbixModal.tsx", "listenAddresses", "listenDraft"],
      ["src/components/service/monitoring/ZabbixModal.tsx", "servers", "serverDraft"],
      ["src/components/service/monitoring/TelegrafPrometheusClientModal.tsx", "allowFrom", "allowFromDraft"],
      ["src/components/service/monitoring/PrometheusExporterModal.tsx", "listenAddresses", "listenDraft"],
      ["src/components/service/monitoring/PrometheusExporterModal.tsx", "ospfInstances", "ospfDraft"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "upstreamAltSubnets", "upstreamAltSubnetDraft"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "upstreamWhitelists", "upstreamWhitelistDraft"],
      ["src/components/igmp-proxy/IgmpProxySetupModal.tsx", "downstreamWhitelists", "downstreamWhitelistDraft"],
      ["src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx", "altSubnets", "altSubnetDraft"],
      ["src/components/igmp-proxy/IgmpProxyInterfaceModal.tsx", "whitelists", "whitelistDraft"],
      ["src/components/vpn/l2tp/GeneralSettingsModal.tsx", "draft.name_servers", "nameServerDraft"],
      ["src/components/vpn/l2tp/GeneralSettingsModal.tsx", "draft.wins_servers", "winsServerDraft"],
      ["src/components/vpn/l2tp/IPPoolModal.tsx", "draft.ranges", "rangeDraft"],
      ["src/components/vpn/ipsec/AuthPSKModal.tsx", "draft.ids", "idDraft"],
      ["src/components/vpn/ipsec/PoolModal.tsx", "draft.name_servers", "nameServerDraft"],
      ["src/components/vpn/ipsec/PoolModal.tsx", "draft.exclude", "excludeDraft"],
      ["src/components/vpn/ipsec/RemoteAccessModal.tsx", "draft.local_prefixes", "prefixDraft"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.remote_addresses", "remoteDraft"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.virtual_addresses", "virtualDraft"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.vti_local_prefixes", "tsLocalDraft"],
      ["src/components/vpn/ipsec/SiteToSiteModal.tsx", "draft.vti_remote_prefixes", "tsRemoteDraft"],
      ["src/components/high-availability/VrrpGroupModal.tsx", "draft.peer_addresses", "peerDraft"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.domain_names", "drafts.domain"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_begin", "drafts.begin"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_end", "drafts.end"],
      ["src/components/load-balancing/HAProxyRuleModal.tsx", "form.url_path_exact", "drafts.exact"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.listen_addresses", "drafts.address"],
      ["src/components/load-balancing/HAProxyServiceModal.tsx", "form.http_compression_mime_types", "drafts.mime"],
    ];
    for (const [file, values, draft] of lists) {
      const src = read(file);
      assert.ok(src.includes(`values={${values}}`), `${file} ${values}`);
      assert.ok(src.includes(`draft={${draft}}`), `${file} ${draft}`);
      assert.match(src, new RegExp(`withDraftValue\\(${values.replace(".", "\\.")}, (\\w+\\()?${draft}\\)?(, \\w+)?\\)`), `${file} ${draft} saved`);
      assert.ok(!/addToList|removeFromList|addAddress|addGateway|addNameServer|addRange|addVlan|addListenAddress|addServer\b|addAllowFrom|addOspfInstance|handleAdd|handleRemove|foldJoinDrafts|addPeer|addItem|removeItem|addCert|addMime|addDhcpReject|addEui64|BadgeArray|splitList/.test(src), file);
    }
  });

  it("saves the add-box prefix text of every IPsec tunnel row", () => {
    const src = read("src/components/vpn/ipsec/SiteToSiteModal.tsx");
    assert.ok(src.includes("values={tun.local_prefixes}") && src.includes("draft={tun.localDraft}"));
    assert.ok(src.includes("values={tun.remote_prefixes}") && src.includes("draft={tun.remoteDraft}"));
    assert.ok(src.includes("local_prefixes: withDraftValue(row.local_prefixes, localDraft),"));
    assert.ok(src.includes("remote_prefixes: withDraftValue(row.remote_prefixes, rowRemoteDraft),"));
  });

  it("draws the pseudo-ethernet chip lists through the shared ethernet sections and saves their add-box text", () => {
    const src = read("src/components/interfaces/PseudoEthernetModal.tsx");
    // No chip editor of its own: the address, reject and EUI-64 lists are the shared sections'.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("pseudoEthernetProblem(base, saved, capabilities, others)"));
    assert.match(src, /pseudoEthernetService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The VLANs go through the shared VLANs tab, not a sub-form here.
    assert.ok(src.includes("<InterfaceVlanList") && src.includes("<InterfaceVlanDialogs"));
    assert.ok(!/VifForm|newVif/.test(src));
    for (const gone of ["CreatePseudoEthernetModal", "EditPseudoEthernetModal"]) {
      assert.ok(!existsSync(join(FRONTEND, `src/components/interfaces/${gone}.tsx`)), gone);
    }
  });

  it("draws the virtual-ethernet chip lists through the shared ethernet sections its level has and saves their add-box text", () => {
    const src = read("src/components/interfaces/VirtualEthernetModal.tsx");
    // No chip editor of its own: the address and reject lists are the shared sections'.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<DhcpFields"]) assert.ok(src.includes(section), section);
    // The interface has no ip, ipv6, mirror or redirect leaf: those sections are not mounted.
    for (const section of ["IpFields", "MirrorFields"]) assert.ok(!src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("virtualEthernetProblem(base, saved, capabilities, others)"));
    assert.match(src, /virtualEthernetService\.saveInterface\([^)]*, saved, capabilities, others\)/);
    // The VLANs go through the shared VLANs tab, not a sub-form here.
    assert.ok(src.includes("<InterfaceVlanList") && src.includes("<InterfaceVlanDialogs"));
    assert.ok(!/VifForm|newVif|withDraftValue/.test(src));
    for (const gone of ["CreateVirtualEthernetModal", "EditVirtualEthernetModal"]) {
      assert.ok(!existsSync(join(FRONTEND, `src/components/interfaces/${gone}.tsx`)), gone);
    }
  });

  it("draws the WWAN chip lists through the shared ethernet sections and saves their add-box text", () => {
    const src = read("src/components/interfaces/WwanModal.tsx");
    // No chip editor of its own: the address, reject and EUI-64 lists are the shared sections', and
    // the prefix delegations are the shared editor's rows, not a chip list of ids.
    assert.ok(!src.includes("MultiValueInput") && !src.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(src.includes(section), section);
    assert.ok(src.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(src.includes("const saved = withDrafts(form, drafts);"));
    assert.ok(src.includes("wwanProblem(original, saved, capabilities, others)"));
    assert.match(src, /wwanService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The interface has neither a MAC address nor VLAN levels.
    assert.ok(!/\bmac\b|macAddress|VLANModal|withDraftValue|getMssMode|INTERFACE_ADDRESS_KEYWORDS/.test(src));
  });

  it("draws the wireless chip lists through the shared ethernet sections and the shared editor, and saves their add-box text", () => {
    const modal = read("src/components/interfaces/WirelessModal.tsx");
    // No chip editor in the dialog itself: the address, reject and EUI-64 lists are the shared sections'.
    assert.ok(!modal.includes("MultiValueInput") && !modal.includes("<Badge"));
    for (const section of ["<AddressField", "<IpFields", "<DhcpFields", "<MirrorFields"]) assert.ok(modal.includes(section), section);
    assert.ok(modal.includes('} from "@/components/network/EthernetSubInterfaceFields";'));
    assert.ok(modal.includes("const saved = wirelessWithDrafts(form, drafts);"));
    assert.ok(modal.includes("wirelessProblem(original, saved, capabilities, others)"));
    assert.match(modal, /wirelessService\.saveInterface\([^)]*, saved, capabilities\)/);
    // The VLANs go through the shared VLANs tab.
    assert.ok(modal.includes("<InterfaceVlanList") && modal.includes("<InterfaceVlanDialogs"));
    // The interface has no MTU.
    assert.ok(!/\bmtu\b|MTU|withDraftValue|getMssMode|INTERFACE_ADDRESS_KEYWORDS/.test(modal));
    // Its own lists (WEP keys, accepted and denied MACs) are the shared editor on the Security tab.
    const security = read("src/components/interfaces/WirelessSecurityFields.tsx");
    assert.ok(security.includes('import { MultiValueInput } from "@/components/ui/multi-value-input";'));
    assert.ok(!security.includes("<Badge"));
    const lists: [string, string][] = [
      ["form.wep.keys", "drafts.wepKey"],
      ["form.station.accept_mac", "drafts.acceptMac"],
      ["form.station.deny_mac", "drafts.denyMac"],
    ];
    const saveOps = read("src/lib/api/wireless-save-ops.ts");
    for (const [values, draft] of lists) {
      assert.ok(security.includes(`values={${values}}`), values);
      assert.ok(security.includes(`draft={${draft}}`), draft);
      assert.ok(saveOps.includes(`withDraftValue(${values}, ${draft})`), draft);
    }
    assert.equal(security.match(/<MultiValueInput\b/g)?.length, lists.length);
    assert.equal(security.match(/<MultiValueInput\b(?:(?!\/>)[\s\S])*\bdisabled=\{disabled\}/g)?.length, lists.length);
  });

  it("lets the interface pickers of the WWAN, wireless and pseudo-ethernet modals load and report their own list", () => {
    for (const file of ["WwanModal", "WirelessModal", "PseudoEthernetModal"]) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.ok(!src.includes("getAllInterfaces"), file);
      assert.ok(!src.includes("allInterfaces") && !src.includes("interfaces={availableInterfaces}"), file);
    }
  });

  it("shows the save error of every converted dialog through the shared error line and keeps it open mid-save", () => {
    // The pseudo-ethernet, virtual-ethernet and WWAN dialogs are forms, so their Cancel is a plain button.
    for (const file of ["PseudoEthernetModal", "VirtualEthernetModal", "WwanModal", "WirelessModal"]) {
      const src = read(`src/components/interfaces/${file}.tsx`);
      assert.ok(src.includes("<FormErrorLine message={error} />"), file);
      assert.ok(!/AlertCircle|err instanceof Error|ScrollArea|onOpenChange=\{onOpenChange\}/.test(src), file);
      assert.ok(src.includes("<Dialog open={open} onOpenChange={handleOpenChange}>"), file);
      assert.ok(src.includes("if (!next && loading) return;"), file);
      assert.match(src, /<Button type="button" variant="outline" onClick=\{\(\) => handleOpenChange\(false\)\} disabled=\{loading\}>/, file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
    }
    for (const file of [...CALLERS.slice(CALLERS.indexOf("src/components/pim6/Pim6RpAddressModal.tsx")), ...CALLERS_WITH_OTHER_BADGES]) {
      const own = read(file);
      // A dialog on the shared form frame: the frame holds the error line, the close guard and the Cancel.
      const src = own.includes("<FormDialog") ? own + read("src/components/ui/form-dialog.tsx") : own;
      assert.ok(src.includes("<FormErrorLine message={error} />"), file);
      assert.ok(!src.includes("AlertCircle"), file);
      assert.ok(!src.includes("err instanceof Error"), file);
      assert.ok(!src.includes("ScrollArea"), file);
      // Esc or an overlay click cannot close the dialog while its save runs, and Cancel goes the same way.
      assert.match(src, /<Dialog open(=\{open\})? onOpenChange=\{(handleOpenChange|close)\}>|<Dialog open=\{open\} onOpenChange=\{\(o\) => \{ if \(!loading\) \{/, file);
      assert.match(src, /if \(!next && (loading|saving)\) return;|if \(!loading\) onOpenChange\((open|next)\);|if \(!loading\) \{ if \(!o && !isEdit\) resetForm\(\);/, file);
      assert.ok(!src.includes("onOpenChange={onOpenChange}"), file);
      // The footer Cancel is disabled while the save runs.
      assert.match(src, /<Button (type="button" )?variant="outline" onClick=\{\(\) => (\{ if \(!isEdit\) resetForm\(\); onOpenChange\(false\); \}|(handleOpenChange|close)\(false\))\} disabled=\{(loading|saving)\}>/, file);
      assert.match(src, /<DialogContent className=(\{cn\()?"[^"]*max-h-\[85vh\]/, file);
    }
  });

  it("offers the address keywords of an interface address chip list from the served capabilities", () => {
    // The shared address field reads them; no dialog keeps a list of its own, and the old constant is gone.
    assert.ok(read("src/components/network/EthernetSubInterfaceFields.tsx").includes("suggestions={caps?.values.address_keywords}"));
    assert.ok(!existsSync(join(FRONTEND, "src/lib/interface-address-keywords.ts")));
    for (const file of sources("src/components/interfaces")) {
      const src = read(file);
      assert.ok(!/suggestions=\{\[|INTERFACE_ADDRESS_KEYWORDS/.test(src), file);
    }
  });

  it("disables the shared sections and VLAN controls of an interface dialog with the rest of the dialog", () => {
    // The pseudo-ethernet dialog hands its saving flag to every shared section and VLAN control.
    const peth = read("src/components/interfaces/PseudoEthernetModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields"]) {
      assert.match(peth, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    assert.ok(peth.includes("<InterfaceVlanList vlans={vlans} disabled={loading || refreshing} />"));
    const vlans = read("src/components/interfaces/InterfaceVlans.tsx");
    assert.equal(vlans.match(/<Button\b/g)?.length, 3);
    assert.equal(vlans.match(/disabled=\{disabled\}/g)?.length, 2);
    assert.equal(vlans.match(/disabled=\{disabled \|\| addDisabled\}/g)?.length, 1);
    // So does the virtual-ethernet dialog; its VLAN Add is also off for an end stored in a namespace.
    const veth = read("src/components/interfaces/VirtualEthernetModal.tsx");
    for (const section of ["AddressField", "DhcpFields"]) {
      assert.match(veth, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    assert.ok(veth.includes("<InterfaceVlanList vlans={vlans} disabled={loading || refreshing} addDisabled={storedNetns} />"));
    // And the WWAN dialog, which has every shared section and no VLANs.
    const wwan = read("src/components/interfaces/WwanModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields"]) {
      assert.match(wwan, new RegExp(`<${section}\\b[^>]*\\bdisabled=\\{loading\\}`), section);
    }
    // And the wireless dialog, with its own Security and Capabilities tabs.
    const wireless = read("src/components/interfaces/WirelessModal.tsx");
    for (const section of ["AddressField", "IpFields", "DhcpFields", "MirrorFields", "WirelessSecurityFields", "WirelessCapabilityFields"]) {
      // Their handlers are inline arrows, so the attributes are spanned up to the closing `/>`.
      assert.match(wireless, new RegExp(`<${section}\\s(?:(?!\\/>)[\\s\\S])*\\bdisabled=\\{loading\\}`), section);
    }
    assert.ok(wireless.includes("<InterfaceVlanList vlans={vlans} disabled={loading || refreshing} />"));
    // A row opened mid-reload would seed the dialog from the config before the save.
    const page = read("src/app/network/interfaces/page.tsx");
    assert.equal(page.match(/onVlanChange=\{reload\}\n\s*refreshing=\{refreshing\}/g)?.length, 3);
    for (const [tag] of page.matchAll(/<Button\b[^\n]*aria-label=\{tc\("(?:edit|delete)"\)\}[^\n]*>/g)) {
      assert.ok(tag.includes("disabled={refreshing}"), tag);
    }
  });

  it("bounds and normalizes the Prometheus OSPF instance chips like the save check", () => {
    const src = read("src/components/service/monitoring/PrometheusExporterModal.tsx");
    assert.match(src, /\n\s*numeric\n\s*placeholder=\{ospfRange && tc\("rangePlaceholder", ospfRange\)\}/);
    assert.ok(src.includes("normalize={wholeText}"));
    assert.ok(src.includes("withDraftValue(ospfInstances, wholeText(ospfDraft), wholeText)"));
    assert.ok(src.includes("const ospfRange = caps.ranges.frr_exporter_ospf_instance;"));
    assert.ok(src.includes("ospfIds.find((id) => !inRange(id, ospfRange))"));
  });

  it("passes numeric and normalize through the shared editor", () => {
    const src = read(SHARED);
    assert.ok(src.includes("const v = normalize ? normalize(draft.trim()) : draft.trim();"));
    assert.ok(src.includes('inputMode={numeric ? "numeric" : undefined}'));
  });

  it("lets the monitoring, IPoE and PPPoE list dialogs scroll instead of capping an inner body", () => {
    for (const file of [
      "monitoring/ZabbixModal",
      "monitoring/TelegrafPrometheusClientModal",
      "monitoring/TelegrafAzureModal",
      "monitoring/TelegrafInfluxDBModal",
      "monitoring/TelegrafLokiModal",
      "monitoring/TelegrafSourcesModal",
      "monitoring/PrometheusExporterModal",
      "ipoe-server/IPPoolModal",
      "pppoe-server/IPPoolModal",
    ]) {
      const src = read(`src/components/service/${file}.tsx`);
      assert.ok(!src.includes("ScrollArea"), file);
      assert.ok(!/max-h-\[70vh\]/.test(src), file);
      assert.match(src, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/, file);
    }
  });

  it("merges the add-box text once, trimmed", () => {
    assert.deepEqual(withDraftValue(["10.0.0.1"], " 10.0.0.2 "), ["10.0.0.1", "10.0.0.2"]);
    assert.deepEqual(withDraftValue(["10.0.0.1"], "10.0.0.1"), ["10.0.0.1"]);
    assert.deepEqual(withDraftValue(["10.0.0.1"], "   "), ["10.0.0.1"]);
    assert.deepEqual(withDraftValue([], ""), []);
  });

  it("compares the add-box text by the list's own key when it has one", () => {
    const lower = (value: string) => value.toLowerCase();
    assert.deepEqual(withDraftValue(["example.com"], " EXAMPLE.COM ", lower), ["example.com"]);
    assert.deepEqual(withDraftValue(["example.com"], " Example.net ", lower), ["example.com", "Example.net"]);
    assert.deepEqual(withDraftValue(["example.com"], " ", lower), ["example.com"]);
    // The keys the SSH and LLDP save checks compare by.
    assert.deepEqual(withDraftValue(["22"], " 022 ", wholeText), ["22"]);
    // Text that is no digit string stays, so the save check rejects it instead of it being dropped.
    assert.deepEqual(withDraftValue(["22"], "0x16", wholeText), ["22", "0x16"]);
    assert.deepEqual(withDraftValue(["2001:db8::1"], "2001:DB8:0::1", canonicalAddress), ["2001:db8::1"]);
    assert.deepEqual(withDraftValue(["2001:db8::/64"], "2001:DB8:0::/64", canonicalPrefix), ["2001:db8::/64"]);
    assert.deepEqual(withDraftValue(["2001:db8::/64"], "2001:db8:1::/64", canonicalPrefix), ["2001:db8::/64", "2001:db8:1::/64"]);
  });

  it("merges the SSH, LLDP and router advertisement add boxes with the shared helper", () => {
    assert.doesNotMatch(read("src/components/service/ssh/ssh-form.ts"), /\bwithDraft(?:Value)?\b/);
    const merges: [string, string[]][] = [
      [
        "src/components/service/ssh/SSHConnectionModal.tsx",
        [
          "withDraftValue(ports, portDraft, wholeText)",
          "withDraftValue(listenAddresses, listenDraft, canonicalAddress)",
        ],
      ],
      [
        "src/components/service/ssh/SSHProtectionModal.tsx",
        ["withDraftValue(allowFrom, allowFromDraft, canonicalPrefix)"],
      ],
      [
        "src/components/service/ssh/SSHAuthenticationModal.tsx",
        ["allow_users", "allow_groups", "deny_users", "deny_groups"].map(
          (list) => `${list}: withDraftValue(access.${list}, drafts.${list})`,
        ),
      ],
      [
        "src/components/service/lldp/LLDPSettingsModal.tsx",
        ["withDraftValue(draft.managementAddresses, addressDraft, canonicalAddress)"],
      ],
      [
        "src/lib/api/router-advert-save-ops.ts",
        ["withDraftValue(draft[field], drafts[field], (value) => listKey(field, value))"],
      ],
    ];
    for (const [file, calls] of merges) {
      const src = read(file);
      for (const call of calls) assert.ok(src.includes(call), `${file}: ${call}`);
      assert.ok(!/\bwithDraft\(|[dD]rafts?(?:\.\w+|\[\w+\])? \? \[\.\.\./.test(src), file);
    }
  });

  it("saves the dynamic DNS, mDNS, Salt minion, SNMP and web proxy add-box text", () => {
    const lists: [string, string[], string[]][] = [
      [
        "src/components/service/dns-dynamic/DNSDynamicEntryModal.tsx",
        ["values={draft.hostnames}", "draft={hostnameDraft}"],
        ["dnsDynamicEntryTypedCheck(\n    entry,\n    draft,\n    hostnameDraft,"],
      ],
      [
        "src/lib/api/dns-dynamic-save-ops.ts",
        [],
        ["withDraftValue(draft.hostnames, hostnameDraft)"],
      ],
      [
        "src/components/service/mdns/MdnsSettingsModal.tsx",
        ["values={draft.allowServices}", "draft={serviceDraft}", "values={draft.browseDomains}", "draft={domainDraft}"],
        ["withDraftValue(draft.allowServices, serviceDraft)", "withDraftValue(draft.browseDomains, domainDraft)"],
      ],
      [
        "src/components/service/salt-minion/SaltMinionSettingsModal.tsx",
        ["values={draft.masters}", "draft={masterDraft}"],
        // The save check dedups masters by canonicalAddress.
        ["withDraftValue(draft.masters, masterDraft, canonicalAddress)"],
      ],
      [
        "src/components/service/snmp/SNMPGeneralSettingsModal.tsx",
        ["values={draft.smuxPeers}", "draft={smuxPeerDraft}"],
        ["withDraftValue(draft.smuxPeers, smuxPeerDraft)"],
      ],
      [
        "src/components/service/snmp/SNMPCommunityModal.tsx",
        ["values={draft.clients}", "draft={drafts.clients}", "values={draft.networks}", "draft={drafts.networks}"],
        ["snmpCommunityTypedCheck(entry, draft, drafts, existingNames, capabilities)"],
      ],
      [
        "src/lib/api/snmp-save-ops.ts",
        [],
        // Both community lists are deduped by canonicalPrefix.
        [
          "withDraftValue(draft.clients, drafts.clients, canonicalPrefix)",
          "withDraftValue(draft.networks, drafts.networks, canonicalPrefix)",
          'withDraftValue(row.exclude, row.excludeDraft ?? "")',
        ],
      ],
      [
        "src/components/service/snmp/SNMPv3ViewModal.tsx",
        ["values={row.exclude}", 'draft={row.excludeDraft ?? ""}'],
        [],
      ],
      [
        "src/components/service/webproxy/WebProxySettingsModal.tsx",
        ["values={draft.safePorts}", "draft={drafts.safePorts}", "values={draft.sslSafePorts}", "draft={drafts.sslSafePorts}",
          "values={draft.domainBlock}", "draft={drafts.domainBlock}", "values={draft.domainNoncache}", "draft={drafts.domainNoncache}"],
        ["safePorts", "sslSafePorts", "domainBlock", "domainNoncache"].map((list) => `withDraftValue(draft.${list}, drafts.${list})`),
      ],
      [
        "src/components/service/webproxy/WebProxySourceGroupModal.tsx",
        ["values={form[field]}", "draft={drafts[field]}"],
        ["address", "domain", "ldap_ip_search", "ldap_user_search"].map((list) => `withDraftValue(form.${list}, drafts.${list})`),
      ],
    ];
    const SQUIDGUARD_LISTS = [
      "allow_categories",
      "block_categories",
      "log",
      "local_block",
      "local_block_keyword",
      "local_block_url",
      "local_ok",
      "local_ok_url",
    ];
    lists.push(
      [
        "src/components/service/webproxy/WebProxySquidGuardModal.tsx",
        ["values={draft[field]}", "draft={drafts[field]}"],
        SQUIDGUARD_LISTS.map((list) => `withDraftValue(draft.${list}, drafts.${list})`),
      ],
      [
        "src/components/service/webproxy/WebProxyRuleModal.tsx",
        ["values={form[field]}", "draft={drafts[field]}"],
        SQUIDGUARD_LISTS.map((list) => `withDraftValue(form.${list}, drafts.${list})`),
      ],
    );
    for (const [file, props, merges] of lists) {
      const src = read(file);
      for (const text of [...props, ...merges]) assert.ok(src.includes(text), `${file}: ${text}`);
    }
    // Each list helper renders one editor per field, so its field list must be the merged one.
    for (const file of ["WebProxySquidGuardModal.tsx", "WebProxyRuleModal.tsx", "WebProxySourceGroupModal.tsx"]) {
      const src = read(`src/components/service/webproxy/${file}`);
      assert.equal(src.match(/<MultiValueInput\b/g)?.length, 1, file);
      for (const [, field] of src.matchAll(/\{list\("(\w+)"/g)) {
        assert.ok(src.includes(`withDraftValue(${file === "WebProxySquidGuardModal.tsx" ? "draft" : "form"}.${field}, drafts.${field})`), `${file}: ${field}`);
      }
    }
  });

  it("lets the conntrack interface pickers load and report their own list", () => {
    const src = read("src/components/service/conntrack-sync/ConntrackSyncModal.tsx");
    assert.ok(!src.includes("getAllInterfaces"));
    assert.ok(!src.includes("interfaces={"));
  });
});

describe("chip editor structure", () => {
  it("has every chip editor in the project hold its add-box text", () => {
    let count = 0;
    for (const file of SOURCES) {
      const src = read(file);
      const elements = editors(src);
      // No editor is written in a form the scan would skip.
      assert.equal(elements.length, src.match(/<MultiValueInput\b/g)?.length ?? 0, file);
      for (const element of elements) {
        assert.ok(attribute(element, "draft") !== null, `${file}: no draft on ${element}`);
        assert.ok(attribute(element, "onDraftChange") !== null, `${file}: no onDraftChange on ${element}`);
      }
      count += elements.length;
    }
    assert.ok(count > 100, `${count} editors found`);
    // The props are required, so a caller without them does not compile either.
    const shared = read(SHARED);
    assert.ok(shared.includes("  draft: string;\n  onDraftChange: (draft: string) => void;"));
    assert.ok(!/useState/.test(shared));
    // The contract a caller's handlers have to keep is written where the props are, as a comment.
    assert.ok(readFileSync(join(FRONTEND, SHARED), "utf8").includes("An add calls `onChange` and then `onDraftChange(\"\")` in one event."));
  });

  it("names the add-box text one way: draft, drafts and withDrafts", () => {
    // The text itself: `listenDraft`, `row.subnet_draft`, `sourceDraft(group)`, or a field or key of `drafts`.
    const path = (expr: string) =>
      expr
        .replace(/\s*\?\?\s*""\s*$/, "")
        .replace(/!$/, "")
        .replace(/\([^()]*\)/g, "()")
        .replace(/\[(?:[^[\]]|\[[^\]]*\])*\]/g, "[]")
        .replace(/\?\.(?=\[)/g, "")
        .replace(/\?\./g, ".");
    const OLD_WORD = /[pP]ending|PENDING|[tT]yped|TYPED|Input\b/;
    const named = (expr: string) => /(?:[dD]raft(?:\(\))?|[dD]rafts(?:\.\w+|\[\])+)$/.test(path(expr)) && !OLD_WORD.test(path(expr));
    for (const expr of ["draft", "listenDraft", "ipv6Draft", "row.subnet_draft", 'row.excludeDraft ?? ""', "sourceDraft(join.group)", "drafts.addresses", 'form.drafts[id(key, index)] ?? ""', "drafts?.[key]", "drafts?.addresses", "drafts[key]!"]) {
      assert.ok(named(expr), expr);
    }
    for (const expr of ["typed", "pendingListen", "pendingDraft", "typed.draft", "draft.typed", "draft.nameServerInput", 'pending[draft] ?? ""', "drafts.pending", "form.drafts"]) {
      assert.ok(!named(expr), expr);
    }

    // The names a file that holds or merges add-box text may not use, helper names of another word order included.
    const other = /\b(?:\w*(?:[pP]ending|PENDING|_TYPED)\w*|\w+Typed|with[A-Z]\w*Drafts?)\b/g;
    for (const name of ["pending", "withPendingValue", "emptyPending", "PendingText", "SNMPCommunityTyped", "optionPendingEdit", "NO_PENDING_VALUES", "NO_LIST_TYPED", "withBridgeDrafts", "withInterfaceDraft"]) {
      assert.deepEqual(name.match(other), [name]);
    }
    assert.equal("withDraftValue withDrafts bridgeWithDrafts peerWithDraft NO_DRAFTS typed dhcpRelayTypedCheck".match(other), null);
    // Other jobs that use such a word: [file, name, why].
    const OTHER_JOBS: [string, string, string][] = [
      ["src/components/ospfv3/Ospfv3AreaModal.tsx", "subTyped", "an area of a type that has sub-leaves"],
      ["src/components/sites/router-access.ts", "already_pending", "a staged change, as the backend names it"],
      ["src/components/sites/router-access.ts", "commit_confirm_pending", "a running rollback timer, as the backend names it"],
      ["src/lib/api/firewall-groups-save-ops.ts", "asTyped", "the compare key of values compared as they were typed"],
    ];
    const exempt = new Set(OTHER_JOBS.map(([file, name]) => `${file}: ${name}`));
    const met = new Set<string>();
    const found: string[] = [];
    let merges = 0;
    for (const file of SOURCES) {
      const src = read(file);
      const elements = editors(src);
      for (const element of elements) {
        const expr = attribute(element, "draft") ?? "";
        if (!named(expr)) found.push(`${file}: draft={${expr}}`);
      }
      const code = src.replace(/"[^"\n]*"/g, "");
      const helpers = new Set([...code.matchAll(/\b(\w+WithDrafts?|withDrafts|withDraftValue)\(/g)].map(([, name]) => name));
      for (const helper of helpers) {
        for (const args of callArguments(code, helper)) {
          // A form that holds its own add-box text is the only argument. Else the text, or the record or
          // object of texts, comes after the list or form, in a call and in the declaration alike.
          if (args.length < 2 || file === SHARED) continue;
          const texts = args.slice(1).map((arg) => arg.replace(/^(\w+)\??: [\s\S]*$/, "$1").replace(/^\w+\((\w+)\)$/, "$1").replace(/\s*\?\?\s*$/, ""));
          if (!texts.some((text) => named(text) || /[dD]rafts$/.test(text) || /^\{[\s\S]*[dD]raft\b/.test(text))) found.push(`${file}: ${helper}(${args.join(", ")})`);
          merges++;
        }
      }
      if (elements.length === 0 && helpers.size === 0) continue;
      for (const name of new Set(code.match(other) ?? [])) {
        met.add(`${file}: ${name}`);
        if (!exempt.has(`${file}: ${name}`)) found.push(`${file}: ${name}`);
      }
    }
    assert.deepEqual(found, []);
    assert.ok(merges > 100, `${merges} merges found`);
    assert.deepEqual([...exempt].filter((entry) => !met.has(entry)), []);
  });

  it("has the add-box text of every chip editor read by a merge, not only shown and set", () => {
    const dialog = (body: string) =>
      `export function Sample({ onSave }: Props) {\n  const [values, setValues] = useState<string[]>([]);\n  const [typed, setTyped] = useState("");\n${body}\n  return (\n    <MultiValueInput\n      values={values}\n      onChange={setValues}\n      draft={typed}\n      onDraftChange={setTyped}\n    />\n  );\n}\n`;
    assert.equal(addBoxTextUnread("Sample.tsx", "typed", dialog("  const save = () => onSave(values);")), "Sample.tsx: the state typed of typed is only shown and set");
    assert.equal(addBoxTextUnread("Sample.tsx", "typed", dialog("  const save = () => onSave(withDraftValue(values, typed));")), null);
    // Passing the state on to a section is not a read of it.
    for (const passed of ["<Section drafts={typed} />", "<Section drafts={typed.eui64} />", "<Section drafts={{ eui64: typed.eui64 }} />", '<Section draft={typed[key] ?? ""} />']) {
      assert.match(passed, PASSED_ON, passed);
      assert.notEqual(addBoxTextUnread("Sample.tsx", "typed", dialog(`  const section = ${passed};`)), null, passed);
    }
    for (const read of ["<Section drafts={merge(form, typed)} />", "<Button onClick={() => onSave(typed)} />", "<Section drafts={{ eui64: clean(typed) }} />"]) {
      assert.equal(addBoxTextUnread("Sample.tsx", "typed", dialog(`  const section = ${read};`)), null, read);
    }
    const record = dialog("  const [pending, setPending] = useState<Record<string, string>>({});\n  const clear = () => setPending({});");
    assert.equal(addBoxTextUnread("Sample.tsx", 'pending[field] ?? ""', record), "Sample.tsx: the state pending of pending[field] ?? \"\" is only shown and set");
    assert.equal(addBoxTextUnread("Sample.tsx", "pending.domain", record), "Sample.tsx: the state pending of pending.domain is only shown and set");
    assert.equal(addBoxTextUnread("Sample.tsx", "pending.domain", `${record}\nconst saved = merge(form, pending);`), null);
    assert.equal(addBoxTextUnread("Sample.tsx", "pending.domain", `${record}\nconst saved = withDraftValue(form.names, pending.domain);`), null);
    assert.equal(addBoxTextUnread("Sample.tsx", "pending.domain", `${record}\nconst saved = withDraftValue(form.names, pending.other);`), "Sample.tsx: the state pending of pending.domain is only shown and set");

    // A helper call is checked as a helper, not by a property of its argument.
    const helper = (body: string) => dialog(`  const typedFor = (group: string) => texts[group] ?? "";\n  const groups = joins.map((join) => join.group);\n${body}`);
    assert.equal(addBoxTextUnread("Sample.tsx", "typedFor(join.group)", helper("  const save = () => onSave(values);")), "Sample.tsx: typedFor(join.group) is only shown");
    assert.equal(addBoxTextUnread("Sample.tsx", "typedFor(join.group)", helper('  const save = () => onSave(merge(joins, () => ""));')), "Sample.tsx: typedFor(join.group) is only shown");
    assert.equal(addBoxTextUnread("Sample.tsx", "typedFor(join.group)", helper("  const save = () => onSave(merge(joins, typedFor));")), null);
    assert.equal(addBoxTextUnread("Sample.tsx", 'typedFor(row.name) ?? ""', helper("  const save = () => onSave(values.map((v) => withDraftValue(v, typedFor(v.name))));")), null);
    // A property inside an index is the key, not the text: the text's own property is looked for.
    const rows = (body: string) => dialog(`  const names = rows.map((row) => row.name);\n${body}`);
    assert.equal(addBoxTextUnread("Sample.tsx", 'shown.texts[row.name] ?? ""', rows("  const save = () => onSave(values);")), 'Sample.tsx: nothing reads .texts of shown.texts[row.name] ?? ""');
    assert.equal(addBoxTextUnread("Sample.tsx", 'texts[row.name] ?? ""', rows("  const save = () => onSave(values);")), 'Sample.tsx: texts[row.name] ?? "" is only shown');

    const unread: string[] = [];
    let count = 0;
    for (const file of SOURCES) {
      for (const element of editors(read(file))) {
        const problem = addBoxTextUnread(file, attribute(element, "draft") ?? "");
        if (problem) unread.push(problem);
        count++;
      }
    }
    assert.deepEqual(unread, []);
    assert.ok(count > 100, `${count} editors checked`);
  });

  it("clears the save-check error of a list edit through listEditor only", () => {
    assert.ok(SETTER_WRAPPER.test("const editList = <T,>(set: (value: T) => void) => (value: T) => {\n    set(value);\n    setError(null);\n  };"));
    assert.ok(SETTER_WRAPPER.test("const typeList = (setPending: (text: string) => void) => (text: string) => {\n  setPending(text);\n  setError(null);\n};"));
    assert.ok(!SETTER_WRAPPER.test("const editList = listEditor(() => setError(null));"));
    const sample = (handlers: string, body = "") =>
      `${body}\n<MultiValueInput\n  values={values}\n  ${handlers}\n/>\n<Input onChange={(e) => update({ name: e.target.value })} />`;
    assert.equal(listEditProblems(sample("onChange={(v) => { update({ v }); setError(null); }}\n  draft={d}\n  onDraftChange={setD}")).length, 1);
    assert.equal(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={(text) => {\n    setD(text);\n    setError(null);\n  }}")).length, 1);
    const wrapper = "const updatePending = (field: string, text: string) => {\n  setPending((prev) => ({ ...prev, [field]: text }));\n  setError(null);\n};";
    assert.equal(listEditProblems(sample('onChange={setV}\n  draft={d}\n  onDraftChange={(text) => updatePending("a", text)}', wrapper)).length, 1);
    const curried = "const setList = (key: string) => (values: string[]) => {\n  set(key, values);\n  setError(null);\n};";
    assert.equal(listEditProblems(sample('onChange={setList("a")}\n  draft={d}\n  onDraftChange={setD}', curried)).length, 1);
    // The clear may go through a local helper of any name, and clear any error state.
    const helper = "const clearErrors = () => {\n  setIssue(null);\n  setError(null);\n};";
    const viaHelper = `${helper}\nconst setPending = (members: string) => {\n  clearErrors();\n  setDrafts({ members });\n};`;
    assert.deepEqual(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={setPending}", viaHelper)), ["onDraftChange goes through the list-only wrapper setPending"]);
    assert.equal(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={(text) => { clearErrors(); setD(text); }}", helper)).length, 1);
    assert.equal(listEditProblems(sample("onChange={(v) => { setV(v); setProblem(null); }}\n  draft={d}\n  onDraftChange={setD}")).length, 1);
    assert.equal(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={(text) => { setD(text); setErrors({}); }}")).length, 1);
    assert.deepEqual(listEditProblems(sample("onChange={setV}\n  draft={d}\n  onDraftChange={editList(setD)}", `${helper}\nconst editList = listEditor(clearErrors);`)), []);
    // A helper the other fields use too, and an editor built from listEditor, are fine.
    const generic = "const update = (patch: object) => {\n  setDraft((prev) => ({ ...prev, ...patch }));\n  setError(null);\n};";
    assert.deepEqual(listEditProblems(sample("onChange={(v) => update({ v })}\n  draft={d}\n  onDraftChange={editList(setD)}", `${generic}\nconst editList = listEditor(() => setError(null));`)), []);

    let used = 0;
    for (const file of SOURCES) {
      if (file === MERGE_MODULE) continue;
      const src = read(file);
      assert.doesNotMatch(src, SETTER_WRAPPER, file);
      assert.doesNotMatch(src, /\b(?:const|function) listEditor\b/, file);
      assert.deepEqual(listEditProblems(src), [], file);
      if (!/\blistEditor\(/.test(src)) continue;
      assert.match(src, /import \{[^}]*\blistEditor\b[^}]*\} from "@\/lib\/multi-value-drafts";/, file);
      used++;
    }
    assert.ok(used > 20, `${used} files use listEditor`);
  });

  it("clears the error after the setter ran, whatever the value", () => {
    const calls: string[] = [];
    const editList = listEditor(() => calls.push("clear"));
    editList((values: string[]) => calls.push(`set ${values.join("+")}`))(["a", "b"]);
    editList((text: string) => calls.push(`type ${text}`))("c");
    assert.deepEqual(calls, ["set a+b", "clear", "type c", "clear"]);
  });

  it("has no add-box merge of its own anywhere in the project", () => {
    for (const { name, shape, caught, clean } of MERGE_SHAPES) {
      assert.match(caught, shape, name);
      assert.doesNotMatch(clean, shape, name);
    }
    const exempt = new Set(MERGE_SHAPE_EXEMPT.map(([file, text]) => `${file}: ${text}`));
    const met = new Set<string>();
    const copies: string[] = [];
    for (const file of SOURCES) {
      if (file === MERGE_MODULE) continue;
      const src = read(file);
      // Several samples may share one shape: each shape is scanned once.
      for (const { name, shape } of MERGE_SHAPES.filter((entry, index) => MERGE_SHAPES.findIndex((other) => other.shape.source === entry.shape.source) === index)) {
        for (const [text] of src.matchAll(new RegExp(shape.source, "g"))) {
          if (!exempt.has(`${file}: ${text}`)) copies.push(`${file}: ${name}: ${text}`);
          met.add(`${file}: ${text}`);
        }
      }
    }
    assert.deepEqual(copies, []);
    // An exemption that matches nothing any more is removed, not kept.
    assert.deepEqual([...exempt].filter((entry) => !met.has(entry)), []);
    for (const [, , why] of MERGE_SHAPE_EXEMPT) assert.ok(why.length > 0);
  });

  it("gives the editor of every list whose save merge has a compare key that same key", () => {
    assert.ok(sameKey("canonicalPrefix", "canonicalPrefix"));
    assert.ok(sameKey("openvpnListKey(list)", "openvpnListKey(name)"));
    assert.ok(sameKey("entry.members?.key", "members.key"));
    assert.ok(!sameKey("canonicalAddress", "canonicalPrefix"));
    assert.ok(!sameKey("multiRecordKey(type)", "addressKey"));
    assert.ok(!sameKey("eui64Key", "openvpnListKey(name)"));

    const keyed: string[] = [];
    for (const file of SOURCES) {
      // The shared merge itself, and the editor's own add path, are not a feature's merge.
      if (file === MERGE_MODULE || file === SHARED) continue;
      for (const args of callArguments(read(file), "withDraftValue")) {
        if (args.length >= 3) keyed.push(`${file}: withDraftValue(${args.join(", ")})`);
      }
    }
    const listed = [...new Set(KEYED_MERGES.map(([file, call]) => `${file}: ${call}`))];
    assert.deepEqual(keyed.sort(), listed.sort());

    for (const [mergeFile, call, editorFile, values, compareKey, via, through] of KEYED_MERGES) {
      let mergeKey = callArguments(call, "withDraftValue")[0].slice(2).join(", ");
      if (via) {
        assert.ok(read(mergeFile).includes(via), `${mergeFile}: ${via}`);
        mergeKey = callArguments(via, via.slice(0, via.indexOf("(")))[0].slice(2).join(", ");
      }
      let editorKey = compareKey;
      if (through) {
        const [caller, prop] = through;
        assert.ok(prop.startsWith(`${compareKey}={`) && read(caller).includes(prop), `${caller}: ${prop}`);
        editorKey = prop.slice(compareKey.length + 2, -1);
      }
      assert.ok(sameKey(editorKey, mergeKey), `${call}: ${editorKey} is not ${mergeKey}`);
      const element = editors(read(editorFile)).find((candidate) => attribute(candidate, "values") === values);
      assert.ok(element, `${editorFile}: no editor of ${values}`);
      assert.equal(attribute(element, "compareKey"), compareKey, `${editorFile}: ${values}`);
    }

    // A helper that takes the key: every call that merges add-box text with a key is a listed list.
    const helpers = new Map<string, string>();
    for (const [mergeFile, , , , , via] of KEYED_MERGES) if (via) helpers.set(mergeFile, via.slice(0, via.indexOf("(")));
    for (const [mergeFile, helper] of helpers) {
      const calls = callArguments(read(mergeFile), helper)
        .filter((args) => args.length >= 3 && !args[0].includes(":") && args[1] !== '""')
        .map((args) => `${helper}(${args.join(", ")})`);
      const vias = KEYED_MERGES.filter(([file]) => file === mergeFile).map(([, , , , , via]) => via);
      assert.deepEqual([...new Set(calls)].sort(), [...new Set(vias)].sort(), mergeFile);
    }

    // No editor compares by a key its save merge does not use: one table row per keyed editor.
    let withKey = 0;
    for (const file of SOURCES) withKey += editors(read(file)).filter((element) => attribute(element, "compareKey") !== null).length;
    assert.equal(withKey, KEYED_MERGES.length);
    assert.equal(new Set(KEYED_MERGES.map(([, , editorFile, values]) => `${editorFile}: ${values}`)).size, KEYED_MERGES.length);

    // A key handed to a shared section as a prop: only the listed callers pass it (the saves of the others compare exact text).
    for (const [, , editorFile, , compareKey, , through] of KEYED_MERGES) {
      if (!through) continue;
      const passing = SOURCES.filter((file) => file !== editorFile && new RegExp(`\\b${compareKey}=\\{`).test(read(file)));
      const listedCallers = KEYED_MERGES.filter((row) => row[2] === editorFile && row[4] === compareKey && row[6]).map((row) => row[6]![0]);
      assert.deepEqual(passing.sort(), [...new Set(listedCallers)].sort(), `${compareKey} of ${editorFile}`);
    }
  });

  it("adds a typed value by the rule the save merge uses", () => {
    const src = read(SHARED);
    assert.ok(src.includes('import { withDraftValue } from "@/lib/multi-value-drafts";'));
    assert.ok(src.includes("const next = withDraftValue(values, v, compareKey);"));
    assert.ok(src.includes("if (next !== values) onChange(next);"));
    assert.ok(!/values\.includes\(/.test(src));
    // What the add button then does: a listed value, in any spelling of its key, is not added again.
    const values = ["2001:db8::1"];
    assert.equal(withDraftValue(values, "2001:DB8:0::1", canonicalAddress), values);
    assert.equal(withDraftValue(values, "  ", canonicalAddress), values);
    assert.deepEqual(withDraftValue(values, "2001:db8::2", canonicalAddress), ["2001:db8::1", "2001:db8::2"]);
    assert.notEqual(withDraftValue(values, "2001:DB8:0::1"), values);
    // The same array back, not a copy, whenever nothing is added: the editor and the typed checks compare by identity.
    for (const key of [undefined, canonicalAddress, wholeText]) {
      assert.equal(withDraftValue(values, "", key), values);
      assert.equal(withDraftValue(values, " 2001:db8::1 ", key), values);
      assert.notEqual(withDraftValue(values, "2001:db8::2", key), values);
    }
    const empty: string[] = [];
    assert.equal(withDraftValue(empty, "   "), empty);
  });

  it("says on the label that an optional list may stay empty", () => {
    assert.ok(read(SHARED).includes("{optional ? <OptionalText label={label} /> : label}"));
  });
});
