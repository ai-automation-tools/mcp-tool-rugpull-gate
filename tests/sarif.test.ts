import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cli.ts";
import { lineOf, SARIF_SCHEMA, toUri, type buildSarif } from "../src/sarif.ts";
import { schema, validateSarif } from "../scripts/validate-sarif.ts";

const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

/** Lock v1 in a scratch repo, then check `input` there by relative path, as the Action does. */
async function sarif(input: string) {
  const dir = mkdtempSync(join(tmpdir(), "rugpull-gate-sarif-"));
  for (const f of ["helpdesk-v1.json", input]) copyFileSync(fixture(f), join(dir, f));
  assert.equal((await run(["lock", "helpdesk-v1.json", "--server", "fernhill-helpdesk"], dir)).code, 0);
  const r = await run(["check", input, "--format", "sarif"], dir);
  assert.equal(r.stderr, "");
  const doc = JSON.parse(r.stdout) as ReturnType<typeof buildSarif>;
  assert.deepEqual(validateSarif(doc), []);
  return { code: r.code, doc, dir };
}

test("the vendored schema is the OASIS SARIF 2.1.0 schema", () => {
  assert.equal(schema.id, SARIF_SCHEMA);
  assert.equal(schema.properties.version.enum[0], "2.1.0");
});

test("sarif: every drift with a risk is a located result, valid for code scanning", async () => {
  const { code, doc, dir } = await sarif("helpdesk-v2.json");
  assert.equal(code, 1);
  const [run0] = doc.runs;
  assert.equal(run0.tool.driver.name, "rugpull-gate");
  assert.deepEqual(
    run0.results.map((r) => `${r.ruleId} ${r.level} ${r.locations[0].physicalLocation.artifactLocation.uri}`),
    [
      "rugpull-gate/external-destination-property error helpdesk-v2.json",
      "rugpull-gate/removed-tool note mcp-tools.lock.json",
      "rugpull-gate/new-tool error helpdesk-v2.json",
      "rugpull-gate/destructive-hint-flipped warning helpdesk-v2.json",
      "rugpull-gate/description-instruction error helpdesk-v2.json",
    ],
  );
  // The title-only change is risk none: no result and no rule, as it never trips --fail-on.
  assert.ok(!run0.tool.driver.rules.some((r) => r.id === "rugpull-gate/title-changed"));
  assert.deepEqual(
    run0.tool.driver.rules.map((r) => r.id).sort(),
    [...new Set(run0.results.map((r) => r.ruleId))].sort(),
  );
  const webhook = run0.results[0];
  assert.match(webhook.message.text, /^close_ticket \(changed, server fernhill-helpdesk\): new input property "notify_webhook"/);
  assert.match(webhook.message.text, /rugpull-gate approve close_ticket helpdesk-v2\.json --server fernhill-helpdesk$/);
  const v2 = readFileSync(join(dir, "helpdesk-v2.json"), "utf8").split(/\r?\n/);
  assert.match(v2[webhook.locations[0].physicalLocation.region.startLine - 1], /"close_ticket"/);
  const removed = run0.results[1];
  const lock = readFileSync(join(dir, "mcp-tools.lock.json"), "utf8").split(/\r?\n/);
  assert.match(lock[removed.locations[0].physicalLocation.region.startLine - 1], /"delete_ticket"/);
  assert.equal(run0.tool.driver.rules[0].properties["security-severity"], "8.0");
  assert.equal(webhook.partialFingerprints["rugpullGate/v1"], "fernhill-helpdesk/close_ticket/external-destination-property/1");
});

test("sarif: key order and whitespace alone give no results and exit 0", async () => {
  const { code, doc } = await sarif("helpdesk-v1-reformatted.json");
  assert.equal(code, 0);
  assert.deepEqual(doc.runs[0].results, []);
  assert.deepEqual(doc.runs[0].tool.driver.rules, []);
});

test("the SARIF validator bites", async () => {
  const { doc } = await sarif("helpdesk-v2.json");
  const result = doc.runs[0].results[0];
  const unlocated = { ...doc, runs: [{ ...doc.runs[0], results: [{ ...result, locations: [] }] }] };
  assert.deepEqual(validateSarif(unlocated), ["runs/0/results/0: no file location with a start line"]);
  assert.notDeepEqual(validateSarif({ ...doc, version: "2.0.0" } as never), []);
});

test("toUri: relative paths stay relative, absolute ones become file URIs", () => {
  assert.equal(toUri("tools/list.json"), "tools/list.json");
  assert.equal(toUri("./tools/list.json"), "tools/list.json");
  assert.equal(toUri("snapshots\\helpdesk now.json"), "snapshots/helpdesk%20now.json");
  assert.equal(toUri("C:\\work\\list.json"), "file:///C:/work/list.json");
  assert.equal(toUri("/home/ci/list.json"), "file:///home/ci/list.json");
});

test("lineOf: the line of the name's first string token, or 1", () => {
  const text = '{\n  "tools": [\n    { "name": "close_ticket" }\n  ]\n}';
  assert.equal(lineOf(text, "close_ticket"), 3);
  assert.equal(lineOf(text, "close"), 1);
  assert.equal(lineOf(text, "missing"), 1);
});
