import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync("src/components/bgp/BgpContent.tsx", "utf8");

/** Bodies of the `useEffect(() => { ... })` calls in the page. */
function effectBodies(text: string): string[] {
  const bodies: string[] = [];
  for (const match of text.matchAll(/useEffect\(\(\) => \{/g)) {
    const start = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = start; i < text.length; i += 1) {
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}" && --depth === 0) {
        bodies.push(text.slice(start + 1, i));
        break;
      }
    }
  }
  return bodies;
}

describe("BgpContent's loaded values", () => {
  it("are derived during render, not copied into state by an effect", () => {
    const copies = effectBodies(source).filter((body) => /\bset(AfMax|BmpBuffer|Redistribute|MaxPaths)/.test(body));
    assert.deepEqual(copies, []);
    assert.deepEqual(effectBodies(source).filter((body) => !/fetchData\(false\)/.test(body)), [], "only the load effect remains");
  });

  it("keep only the user's edit in state and drop it once saved", () => {
    assert.match(source, /const afMaxEbgp = maxPathsEdited\?\.ebgp \?\? loadedMaxEbgp;/);
    assert.match(source, /const bmpBuffer = bmpBufferEdit \?\? loadedBmpBuffer;/);
    // The edit is dropped by the save's `done`, which runs after the reload.
    assert.match(source, /await run\(\);\n\s*await reload\(\);\n\s*\}\);\n\s*done\?\.\(\);/);
    assert.match(source, /\(\) => setMaxPathsEdit\(null\),/);
    assert.match(source, /\(\) => setBmpBufferEdit\(null\),/);
  });

  it("reset the per-AFI picks where the AFI is picked", () => {
    assert.match(source, /<Select value=\{selectedAfi\} onValueChange=\{handlePickAfi\} disabled=\{writeBusy\}>/);
    assert.match(
      source,
      /const handlePickAfi = \(afi: string\) => \{\n\s*setPickedAfi\(afi\);\n\s*setRedistributeProtocolDraft\(""\);\n\s*setRedistributeTableDraft\(""\);/,
    );
    // Every pick, edit and the error line of the previous family goes.
    const body = source.slice(source.indexOf("const handlePickAfi = "), source.indexOf("};", source.indexOf("const handlePickAfi = ")));
    for (const reset of [
      'setRedistributeRouteMapDraft("")', 'setRedistributeMetricDraft("")', 'setAggregatePrefixDraft("")', "setAggregateAsSetDraft(false)", "setAggregateSummaryOnlyDraft(false)",
      'setAggregateRouteMapDraft("")', "setMaxPathsEdit(null)", "setNetworkDraft(BLANK_NETWORK)", "setRowEdit(null)", "setAfError(null)",
    ]) {
      assert.ok(body.includes(reset), reset);
    }
  });
});

const bgpFiles = readdirSync("src/components/bgp").filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"));
const read = (name: string) => readFileSync(`src/components/bgp/${name}`, "utf8");

describe("the BGP screen's shared controls", () => {
  it("renders every numeric input with the shared NumberField", () => {
    for (const name of bgpFiles) {
      const text = read(name);
      assert.doesNotMatch(text, /inputMode="numeric"|type="number"/, name);
      // The range placeholder is NumberField's own: no copy of it beside an input.
      assert.doesNotMatch(text, /rangePlaceholder/, name);
    }
    assert.match(read("BgpLeaves.tsx"), /if \(range\) \{\n\s*return \(\n\s*<NumberField/);
    // The shared component under its own name: no alias for it anywhere.
    assert.match(read("BgpPeerAfFields.tsx"), /import \{ NumberField \} from "@\/components\/ui\/number-field";/);
    for (const name of bgpFiles) assert.doesNotMatch(read(name), /NumberField as /, name);
  });

  it("edits every section through the one shared section editor, with one busy state for the screen", () => {
    assert.ok(!bgpFiles.includes("BgpSection.tsx"));
    assert.match(read("useBgpSection.ts"), /useSectionEditor<F, BgpProblem>\(failedText, \(problem\) => bgpProblemText\(t, tc, problem\), screen\)/);
    // The overview and the parameters tab hold no form, saving or error state of their own.
    assert.doesNotMatch(source, /useState<Bgp(Overview|Parameters)Form/);
    assert.doesNotMatch(source, /set(Overview|Params)(Saving|Error|Form)\(/);
    assert.match(source, /const overview = useBgpSection<BgpOverviewForm>\(t\("content\.saveOverviewFailed"\), screen\);/);
    assert.match(source, /const paramsSection = useBgpSection<BgpParametersForm>\(t\("content\.saveParamsFailed"\), screen\);/);
    assert.match(source, /const screen = useScreenBusy\(refreshing\);\n\s*const writeBusy = screen\.busy;/);
    // Every commit of the page runs through the screen's busy state.
    for (const handler of ["runSave", "confirmChange", "handleSubmitNeighbor", "handleSubmitPeerGroup"]) {
      const start = source.indexOf(`const ${handler} = `);
      assert.ok(start > 0 && source.slice(start, start + 1400).includes("screen.run("), handler);
    }
    // Every section card takes it, and locks its Edit and Save on it.
    const cards = [...source.matchAll(/<Bgp(?:Listen|Srv6|Interfaces|Evpn|LocalInstall|AfDistance|AfVpn)Card\b[\s\S]*?\/>/g)].map((match) => match[0]);
    assert.equal(cards.length, 7);
    for (const card of cards) assert.match(card, /screen=\{screen\}/);
    for (const name of ["BgpAfCards.tsx", "BgpEvpnCard.tsx", "BgpOverviewCards.tsx"]) {
      const text = read(name);
      const sections = text.match(/<SectionCard\b/g)?.length ?? 0;
      assert.ok(sections > 0, name);
      assert.equal(text.match(/busy=\{section\.busy\}/g)?.length, sections, name);
      assert.equal(text.match(/useBgpSection<[^>]+(?:>)?[^(]*\(t\("content\.saveFailed"\), screen\)/g)?.length, sections, name);
    }
    const shared = readFileSync("src/components/ui/section-editor.tsx", "utf8");
    assert.match(shared, /busy: saving \|\| \(screen\?\.busy \?\? false\),/);
    assert.match(shared, /onClick=\{onEdit\} disabled=\{busy \|\| saving\}/);
    assert.match(shared, /onClick=\{onSave\} disabled=\{busy \|\| saving\}/);
  });

  it("locks every input of a saving section", () => {
    const cards = read("BgpAfCards.tsx");
    // The distance trio, the prefix rows, the VRF pick and each VPN leaf.
    assert.equal(cards.match(/<TextLeaf\b/g)?.length, cards.match(/<TextLeaf\b[^>]*?disabled=\{section\.saving\}/g)?.length);
    assert.match(cards, /<BgpDistancePrefixRows[\s\S]*?disabled=\{section\.saving\}/);
    assert.match(cards, /<VrfMultiSelect[\s\S]*?disabled=\{section\.saving\}/);
    assert.match(cards, /<ListLeaf[\s\S]*?disabled=\{section\.saving\}/);
    const rows = read("BgpLeaves.tsx");
    assert.match(rows, /disabled=\{disabled\}\n\s*onClick=\{\(\) => onChange\(\[\.\.\.rows, \{ prefix: "", distance: "" \}\]\)\}/);
  });

  it("uses one distance-prefix row editor for the parameters tab and the address-family card", () => {
    assert.match(source, /<BgpDistancePrefixRows\n\s*idPrefix="bgp-param-distance-prefix"/);
    assert.match(read("BgpAfCards.tsx"), /<BgpDistancePrefixRows\n\s*idPrefix="bgp-af-distance-prefix"/);
    assert.equal(bgpFiles.filter((name) => /content\.af\.addDistancePrefix/.test(read(name))).join(), "BgpLeaves.tsx");
  });

  it("picks distribute-list from the IPv4 access-list numbers for every address family (lab)", () => {
    const fields = read("BgpPeerAfFields.tsx");
    assert.match(fields, /pick\("distribute_list_import", "peerAf\.distributeListImport", names\.accessLists\),/);
    assert.match(fields, /pick\("distribute_list_export", "peerAf\.distributeListExport", names\.accessLists\),/);
    assert.match(fields, /accessLists: string\[\];/);
    assert.match(source, /accessLists: lists\.accessLists\.ipv4,/);
    assert.doesNotMatch(source, /accessLists\.ipv6/);
  });

  it("picks the SRv6 locator and an update-source address from the served lists, a stored value outside them kept", () => {
    const overviewCards = read("BgpOverviewCards.tsx");
    assert.match(overviewCards, /<NamedListSelect\n\s*id="bgp-srv6-locator"\n\s*value=\{shown\.locator\}\n\s*names=\{config\.srv6_locator_names \|\| \[\]\}/);
    const fields = read("BgpPeerFields.tsx");
    assert.match(fields, /<NamedListSelect\n\s*id=\{id\("update-source"\)\}\n\s*value=\{draft\.update_source\}\n\s*names=\{localAddresses\}/);
    assert.doesNotMatch(fields, /<Input\n\s*id=\{id\("update-source"\)\}/);
    // Both modals get the list from the page, on the global page and below a VRF alike.
    assert.equal(source.match(/localAddresses=\{config\?\.local_addresses \?\? \[\]\}/g)?.length, 2);
    // The shared select keeps a value that is not among its names.
    assert.match(readFileSync("src/components/ui/named-list-select.tsx", "utf8"), /listedNames\(/);
  });

  it("edits the VPN route targets with the chip editor of the EVPN card", () => {
    const leaves = read("BgpLeaves.tsx");
    assert.match(leaves, /export function ListLeaf\(/);
    assert.match(leaves, /<MultiValueInput/);
    assert.match(read("BgpAfCards.tsx"), /ROUTE_TARGET_LEAVES\.map\(\(\[key, label\]\) => \(\n\s*<ListLeaf/);
    assert.match(read("BgpEvpnCard.tsx"), /import \{ LeafValue, ListLeaf, TextLeaf \} from "\.\/BgpLeaves";/);
    for (const name of bgpFiles) assert.doesNotMatch(read(name), /routeTargetHelp/, name);
  });

  it("labels flags, families and rows from the catalog", () => {
    const evpn = read("BgpEvpnCard.tsx");
    assert.doesNotMatch(evpn, /replace\(\/-\/g, " "\)\)?,? ?(shown|row)/);
    assert.equal(evpn.match(/flagLabel\(flag\)/g)?.length, 2);
    assert.match(evpn, /flag in FLAG_LABELS \? t\(FLAG_LABELS\[flag as keyof typeof FLAG_LABELS\]\) : flag/);
    assert.match(evpn, /t\("content\.af\.evpn\.vniPosition", \{ position: index \+ 1 \}\)/);
    assert.match(evpn, /<Label htmlFor="bgp-af-local-install"/);
    assert.match(read("BgpPeerFields.tsx"), /\{formatAfi\(afi\)\}\n\s*<\/Label>/);
    assert.match(source, /editLabel: t\("content\.af\.editPathLimitOf", \{ prefix: net\.prefix \}\),/);
  });

  it("edits the value leaves of a configured network, redistribute source and aggregate through one inline cell editor", () => {
    // One editor component and one edit state for the three tables; the page keeps no second inline editor.
    assert.equal(source.match(/<BgpRowLeaf\b/g)?.length, 1);
    assert.equal(source.match(/rowLeafCell\(\{/g)?.length, 5);
    assert.doesNotMatch(source, /pathLimitEdit|handleSavePathLimit/);
    for (const commit of [
      "service.saveNetworkRouteMap(selectedAfi, net, value)",
      "service.saveNetworkPathLimit(selectedAfi, net, value)",
      'service.saveRedistributeLeaf(selectedAfi, rd, "route_map", value)',
      'service.saveRedistributeLeaf(selectedAfi, rd, "metric", value)',
      "service.saveAggregateRouteMap(selectedAfi, agg, value)",
    ]) {
      assert.ok(source.includes(`commit: (value) => ${commit},`), commit);
    }
    // The metric is the shared number field with the served range, behind its save check.
    assert.match(source, /range: metricRange,\n\s*problem: \(value\) => bgpRedistributeMetricProblem\(value, ranges\),/);
    // The save goes through the page's one save path (check, screen busy, reload, error line).
    assert.match(source, /void runSave\(\n\s*afSection\(t\("content\.saveFailed"\)\),\n\s*cell\.problem\?\.\(edit\.value\) \?\? null,\n\s*\(\) => cell\.commit\(edit\.value\),\n\s*\(\) => setRowEdit\(null\),/);
    assert.match(source, /canEdit=\{hasWritePermission\}\n\s*busy=\{writeBusy\}/);
    const editor = read("BgpRowLeaf.tsx");
    assert.match(editor, /<NumberField/);
    assert.match(editor, /<NamedListSelect id=\{id\} value=\{value\} names=\{names \?\? \[\]\} disabled=\{busy\}/);
    assert.match(editor, /\{canEdit && \(\n\s*<Button aria-label=\{editLabel\}/);
    // Every control of the cell waits while the screen is busy.
    assert.equal(editor.match(/<Button\b/g)?.length, editor.match(/<Button\b[^>]*disabled=\{busy\}/g)?.length);
    assert.doesNotMatch(editor, /inputMode|type="number"/);
  });

  it("switches as-set and summary-only of a configured aggregate the way a network's backdoor is switched", () => {
    assert.match(source, /commit: \(\) => service\.setAggregateFlag\(selectedAfi, agg, flag, c === true\),/);
    assert.match(source, /aria-label=\{t\(label, \{ prefix: agg\.prefix \}\)\}\n\s*checked=\{agg\[flag\]\}\n\s*disabled=\{writeBusy\}/);
    assert.match(source, /\) : agg\[flag\] \? t\("content\.yes"\) : t\("content\.no"\)\}/);
  });

  it("keeps rd and label of a configured VPN network read-only (lab: no change to a stored one commits)", () => {
    assert.match(source, /\{networkHas\("rd"\) && <TableCell className="font-mono">\{net\.rd \|\| DASH\}<\/TableCell>\}/);
    assert.match(source, /\{networkHas\("label"\) && <TableCell className="font-mono">\{net\.label \|\| DASH\}<\/TableCell>\}/);
    const ops = readFileSync("src/lib/api/bgp-save-ops.ts", "utf8");
    assert.doesNotMatch(ops, /delete_af_network_(rd|label)/);
  });

  it("checks a new aggregate with the save-ops helper", () => {
    assert.match(source, /bgpAggregateProblem\(selectedAfi, currentAf\?\.aggregate_addresses \|\| \[\], prefix\),/);
    assert.doesNotMatch(source, /isFamilyPrefix|canonicalPrefix/);
  });
});
