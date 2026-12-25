import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; these service screens use caughtMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-copied block.
const DIRS = [
  "src/app/service/ipoe-server",
  "src/app/service/pppoe-server",
  "src/components/service/broadcast-relay",
  "src/components/service/conntrack-sync",
  "src/components/service/console-server",
  "src/components/service/dhcp-relay",
  "src/components/service/dhcp-server",
  "src/components/service/dhcpv6-relay",
  "src/components/service/dns-dynamic",
  "src/components/service/event-handler",
  "src/components/service/ipoe-server",
  "src/components/service/lldp",
  "src/components/service/monitoring",
  "src/components/service/ndp-proxy",
  "src/components/service/pppoe-server",
  "src/components/service/router-advert",
  "src/components/service/salt-minion",
  "src/components/service/sla",
  "src/components/service/snmp",
  "src/components/service/ssh",
  "src/components/service/tftp-server",
  "src/components/service/webproxy",
];
const sources = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${dir}/${name}`),
);

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the service screens' catches", () => {
  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    // A red hover on a delete button is no error line.
    assert.deepEqual(lines(/(?<!hover:)bg-destructive\/10/g), []);
  });
});

describe("the service dialogs while a save runs", () => {
  const modals = sources.filter((path) => /Modal\.tsx$/.test(path));
  const FIELD_LOCKED = "src/components/service/broadcast-relay/BroadcastRelayInstanceModal.tsx";

  it("lock their fields", () => {
    assert.equal(modals.length, 76);
    for (const path of modals.filter((path) => path !== FIELD_LOCKED)) {
      assert.match(readFileSync(path, "utf8"), /<fieldset disabled=\{(saving|submitting|loading)\} className="[^"]*">/, path);
    }
    // The broadcast relay instance dialog locks each control by itself.
    const instance = readFileSync(FIELD_LOCKED, "utf8");
    const controls = [...instance.matchAll(/<(NumberField|Input|Checkbox|InterfaceMultiSelect)\b(?:(?!\/>)[\s\S])*\/>/g)];
    assert.equal(controls.length, 6);
    for (const [control] of controls) {
      assert.match(control, /disabled=\{(isEditMode \|\| )?loading\}/, control.split("\n")[0]);
    }
  });

  it("pass the flag to their Radix selects, which a disabled fieldset does not stop", () => {
    for (const path of modals) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(NamedListSelect|Select|InterfaceSelect|InterfaceMultiSelect|VrfSelect)\b(?:(?!\/>|\n\s*>)[\s\S])*/g)) {
        // A picker locked in edit mode keeps its lock and adds the save flag.
        assert.match(match[0], /disabled=\{(\w+\.disabled \|\| )?(saving|submitting|loading)\}/, `${path}: ${match[0].split("\n")[0]}`);
      }
    }
  });
});

describe("the conntrack sync, console server, dynamic DNS, event handler, IPoE server, LLDP, NDP proxy, PPPoE server, router advertisement, Salt minion, SLA, SNMP, SSH, TFTP server and web proxy screens", () => {
  const swept = sources.filter((path) =>
    /\/(conntrack-sync|console-server|dns-dynamic|event-handler|ipoe-server|lldp|ndp-proxy|pppoe-server|router-advert|salt-minion|sla|snmp|ssh|tftp-server|webproxy)\//.test(path),
  );

  it("take numbers as text and show errors through the shared error line", () => {
    assert.equal(swept.length, 73);
    const found = swept.flatMap((path) => {
      const source = readFileSync(path, "utf8");
      // A hand-styled error element (`<p className="text-xs text-destructive">`) counts; a red icon button does not.
      // The class may come as a string, a `cn(...)` call or a template literal, with or without an opacity.
      const pattern =
        /type="number"|\bAlertCircle\b|\bAlertTriangle\b|<(?:p|span|div)\b[^>]*className=(?:"[^"]*|\{[^}]*)(?<![\w:-])text-destructive(?![\w-])/g;
      return [...source.matchAll(pattern)].map(
        (match) => `${path}:${source.slice(0, match.index).split("\n").length}`,
      );
    });
    assert.deepEqual(found, []);
  });
});

describe("the SSH algorithms dialog", () => {
  it("locks its badge pickers while it saves, which a disabled fieldset does not stop", () => {
    const modal = readFileSync("src/components/service/ssh/SSHAlgorithmsModal.tsx", "utf8");
    const pickers = [...modal.matchAll(/<SSHAlgorithmSelect\b(?:(?!\/>)[\s\S])*\/>/g)];
    assert.equal(pickers.length, 5);
    for (const [picker] of pickers) assert.match(picker, /disabled=\{submitting\}/);
    const select = readFileSync("src/components/service/ssh/SSHAlgorithmSelect.tsx", "utf8");
    assert.match(select, /const toggle = \(value: string\) => \{\n\s*if \(disabled\) return;/);
    assert.match(select, /tabIndex=\{disabled \? -1 : 0\}/);
  });
});

describe("the dynamic DNS, Salt minion, SNMP and web proxy dialogs", () => {
  const dialogs = sources.filter((path) => /\/(dns-dynamic|salt-minion|snmp|webproxy)\/\w+Modal\.tsx$/.test(path));

  it("ignore a close while they save and keep their height inside the window", () => {
    assert.equal(dialogs.length, 20);
    for (const path of dialogs) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /if \(!next && (saving|submitting|loading)\) return;/, path);
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(source, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto[^"]*">/, path);
      assert.match(source, /<DialogDescription>/, path);
      assert.match(source, /onClick=\{\(\) => handleOpenChange\(false\)\} disabled=\{(saving|submitting|loading)\}/, path);
      assert.doesNotMatch(source, /ScrollArea|useEffect/, path);
    }
  });

  it("lock every chip list while they save", () => {
    for (const path of dialogs) {
      const source = readFileSync(path, "utf8");
      for (const [editor] of source.matchAll(/<MultiValueInput\b(?:(?!\/>)[\s\S])*\/>/g)) {
        assert.match(editor, /disabled=\{(saving|submitting|loading)\}/, `${path}: ${editor.split("\n")[0]}`);
      }
    }
    // The SNMPv3 credential fields hold a Radix picker and radio group, which a disabled fieldset does not stop.
    for (const file of ["SNMPv3UserModal.tsx", "SNMPv3TrapTargetModal.tsx"]) {
      const source = readFileSync(`src/components/service/snmp/${file}`, "utf8");
      const fields = [...source.matchAll(/<SNMPv3CredentialFields\b(?:(?!\/>)[\s\S])*\/>/g)];
      assert.equal(fields.length, 2, file);
      for (const [field] of fields) assert.match(field, /disabled=\{saving\}/, file);
    }
    const credentials = readFileSync("src/components/service/snmp/SNMPv3CredentialFields.tsx", "utf8");
    assert.equal(credentials.match(/disabled=\{disabled\}/g)?.length, 4);
  });

  it("show the default routing table as the SNMP VRF picker's empty item", () => {
    const general = readFileSync("src/components/service/snmp/SNMPGeneralSettingsModal.tsx", "utf8");
    assert.match(general, /<VrfSelect\n\s*id="snmp-vrf"\n\s*noneLabel=\{t\("general\.defaultRoutingTable"\)\}/);
  });

  it("let the web proxy pick blocked MIME types only from the served list", () => {
    const settings = readFileSync("src/components/service/webproxy/WebProxySettingsModal.tsx", "utf8");
    // The shared ValueChecks keeps a loaded type missing from the served list, so it can be removed.
    assert.match(settings, /import \{ ValueChecks \} from "@\/components\/network\/ValueFieldControls";/);
    assert.match(
      settings,
      /<ValueChecks\n\s*id="wp-mime"\n\s*label=\{t\("content\.blockedMimeTypes"\)\}\n\s*values=\{caps\.options\.reply_block_mime\}\n\s*selected=\{draft\.replyBlockMime\}\n\s*onChange=\{\(replyBlockMime\) => update\(\{ replyBlockMime \}\)\}\n\s*disabled=\{loading\}/,
    );
    assert.doesNotMatch(settings, /mimeListed|toggleMime|suggestions=|mimeHint|safePortsHint|sslSafePortsHint|\?\? \[/);
  });

  it("save the time typed into each web proxy time-period day row", () => {
    const period = readFileSync("src/components/service/webproxy/WebProxyTimePeriodModal.tsx", "utf8");
    // Keyed by day and read with Object.hasOwn: the day token is served text.
    assert.match(period, /const \[typedTimes, setTypedTimes\] = useState<Record<string, string>>\(\{\}\);/);
    assert.match(period, /Object\.hasOwn\(typedTimes, d\.day\) \? typedTimes\[d\.day\] : d\.time \?\? ""/);
    assert.match(period, /days: withTypedTimes\(days, typedTimes\),\n\s*\};\n\s*const problem = timePeriodProblem\(period, existingNames, isEdit\);/);
    // A removed day drops its typed time.
    assert.match(period, /setDays\(days\.filter\(\(d\) => d\.day !== day\)\);\n(\s*\/\/[^\n]*\n)?\s*setTypedTimes\(\(prev\) => \{\n\s*const next = \{ \.\.\.prev \};\n\s*delete next\[day\];/);
    assert.doesNotMatch(period, /newTime/);
  });

  it("read the web proxy number bounds from the one lab table", () => {
    const dir = "src/components/service/webproxy";
    for (const file of readdirSync(dir).filter((name) => name.endsWith("Modal.tsx"))) {
      const source = readFileSync(`${dir}/${file}`, "utf8");
      for (const [field] of source.matchAll(/<NumberField\b(?:(?!\/>)[\s\S])*\/>/g)) {
        assert.match(field, /range=\{WEBPROXY_RANGES\.\w+\}/, `${file}: ${field.split("\n")[1]}`);
        assert.doesNotMatch(field, /placeholder="/, file);
      }
      // A range problem reads the shared message; the feature catalog has no copy of it.
      if (source.includes("<NumberField")) {
        assert.match(source, /tc\("rangeError", \{ \.\.\.problem\.values, field: /, file);
        assert.doesNotMatch(source, /t\("errors\.range"/, file);
      }
    }
  });

  it("draw the SNMP fixed-value lists and the Salt interval with the shared controls", () => {
    const general = readFileSync("src/components/service/snmp/SNMPGeneralSettingsModal.tsx", "utf8");
    assert.match(general, /<ValueChecks\n\s*id="snmp-oid"[\s\S]*?values=\{features\.oid_enable\.values\}/);
    assert.match(general, /<ValueChecks\n\s*id="snmp-mib"[\s\S]*?values=\{features\.mib\.interface_prefixes\}/);
    assert.doesNotMatch(general, /<Checkbox\b|const toggle =/);
    const salt = readFileSync("src/components/service/salt-minion/SaltMinionSettingsModal.tsx", "utf8");
    assert.match(salt, /<NumberField\n\s*id="sm-interval"[\s\S]*?range=\{intervalRange\}/);
    assert.doesNotMatch(salt, /inputMode=/);
  });

  it("keep the web proxy tab across a reload", () => {
    const page = readFileSync("src/components/service/webproxy/WebProxyContent.tsx", "utf8");
    assert.match(page, /<Tabs value=\{activeTab\} onValueChange=\{\(value\) => setActiveTab\(value as Tab\)\}>/);
    assert.doesNotMatch(page, /defaultValue=/);
  });
});

describe("the DHCP relay dialogs", () => {
  // dhcpRelayTypedCheck / dhcpv6RelayTypedCheck are tested in the save-ops tests; these lock their use.
  it("save a server typed into the add box but not added, and check it on Save", () => {
    const v4 = readFileSync("src/components/service/dhcp-relay/DHCPRelayModal.tsx", "utf8");
    assert.match(v4, /const \{ submitted, onSave, shown: problem \} = dhcpRelayTypedCheck\(config, draft, pendingServer, capabilities\);/);
    assert.match(v4, /if \(onSave\) \{\n\s*setError\(t\(`modal\.errors\.\$\{onSave\.key\}`, onSave\.values\)\);\n\s*return;/);
    assert.match(v4, /updateConfig\(config, normalizeDhcpRelayDraft\(submitted\)\)/);
    assert.match(v4, /draft=\{pendingServer\}/);

    const v6 = readFileSync("src/components/service/dhcpv6-relay/DHCPv6RelayModal.tsx", "utf8");
    assert.match(v6, /const \{ submitted, onSave, shown: problem \} = dhcpv6RelayTypedCheck\(config, draft, pendingServers, capabilities\);/);
    assert.match(v6, /if \(onSave\) \{\n\s*setError\(t\(`modal\.errors\.\$\{onSave\.key\}`, onSave\.values\)\);\n\s*return;/);
    assert.match(v6, /updateConfig\(config, normalizeDhcpv6RelayDraft\(submitted\)\)/);
    assert.match(v6, /draft=\{pendingServers\[row\.interface\] \?\? ""\}/);
    // Text typed for a removed upstream row does not come back with the interface.
    assert.match(v6, /const rest = \{ \.\.\.prev \};\n\s*delete rest\[row\.interface\];/);
  });
});

/** The JSX elements of `node`, outermost first. */
function jsxElements(node: ts.Node): (ts.JsxElement | ts.JsxSelfClosingElement)[] {
  const found: (ts.JsxElement | ts.JsxSelfClosingElement)[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) found.push(child);
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

const tagOf = (element: ts.JsxElement | ts.JsxSelfClosingElement, source: ts.SourceFile) =>
  (ts.isJsxElement(element) ? element.openingElement : element).tagName.getText(source);

/** The attributes of a JSX element as source text, by name. */
function attributesOf(element: ts.JsxElement | ts.JsxSelfClosingElement, source: ts.SourceFile) {
  const attributes: Record<string, string> = {};
  for (const attribute of (ts.isJsxElement(element) ? element.openingElement : element).attributes.properties) {
    if (!ts.isJsxAttribute(attribute)) continue;
    const value = attribute.initializer;
    attributes[attribute.name.getText(source)] =
      value && ts.isJsxExpression(value) ? (value.expression?.getText(source) ?? "") : (value?.getText(source) ?? "");
  }
  return attributes;
}

describe("the PPPoE and IPoE server pages", () => {
  const pages = [
    { name: "pppoe-server", gate: "PPPoEPageInner", screen: "PPPoEServerScreen", feature: "PPPOE", catalog: "pppoeServer" },
    { name: "ipoe-server", gate: "IPoEPageInner", screen: "IPoEServerScreen", feature: "IPOE_SERVER", catalog: "ipoeServer" },
  ];
  for (const { name, gate, screen, feature, catalog } of pages) {
    const text = readFileSync(`src/app/service/${name}/page.tsx`, "utf8");
    const source = ts.createSourceFile("page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const functions = source.statements.filter(ts.isFunctionDeclaration);
    const named = (wanted: string) => {
      const found = functions.find((declaration) => declaration.name?.text === wanted);
      assert.ok(found?.body, `${wanted} is a function of the page`);
      return found;
    };

    it(`mount the screen only behind the read gate: ${name}`, () => {
      const statements = named(gate).body!.statements;
      const last = statements[statements.length - 1];
      // The gate decides nothing itself: no branch, one return.
      assert.ok(statements.slice(0, -1).every(ts.isVariableStatement));
      assert.ok(ts.isReturnStatement(last) && last.expression);
      const [outer, ...inner] = jsxElements(last.expression);
      assert.equal(tagOf(outer, source), "ReadGate");
      assert.deepEqual(attributesOf(outer, source), {
        access: `readAccess(isLoading, canRead(FeatureGroup.${feature}), error)`,
        error: "error",
        loadingLabel: 't("loadingConfig")',
        deniedTitle: 't("accessDenied")',
        deniedText: 't("noPermission")',
      });
      assert.deepEqual(inner.map((element) => tagOf(element, source)), [screen]);
      assert.deepEqual(attributesOf(inner[0], source), { hasWrite: `canWrite(FeatureGroup.${feature})` });
      // Nothing else renders the screen, and the default export renders the gate.
      const uses = jsxElements(source).filter((element) => tagOf(element, source) === screen);
      assert.equal(uses.length, 1);
      const exported = functions.find((declaration) =>
        declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
      );
      assert.ok(exported?.body);
      assert.ok(jsxElements(exported.body).some((element) => tagOf(element, source) === gate));
    });

    it(`read permissions in the gate alone, so the screen holds no answer of its own: ${name}`, () => {
      const calls = (declaration: ts.FunctionDeclaration) => {
        const names: string[] = [];
        const walk = (node: ts.Node) => {
          if (ts.isCallExpression(node)) names.push(node.expression.getText(source));
          ts.forEachChild(node, walk);
        };
        walk(declaration);
        return names;
      };
      assert.equal(calls(named(gate)).filter((call) => call === "usePermissions").length, 1);
      for (const declaration of functions) {
        if (declaration.name?.text === gate) continue;
        const made = calls(declaration);
        assert.ok(!made.includes("usePermissions") && !made.includes("readAccess"), declaration.name?.text);
      }
    });

    it(`name texts both catalogs have: ${name}`, () => {
      for (const locale of ["en", "zh-CN"]) {
        const messages = JSON.parse(readFileSync(`messages/${locale}/${catalog}.json`, "utf8"));
        for (const key of ["loadingConfig", "accessDenied", "noPermission"]) {
          assert.equal(typeof messages[key], "string", `${locale} ${key}`);
          assert.notEqual(messages[key].trim(), "");
        }
      }
    });
  }
});
