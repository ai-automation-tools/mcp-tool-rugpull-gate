// CI step: `node scripts/validate-sarif.ts <report.sarif>`. Validates a
// `rugpull-gate check --format sarif` log against the vendored OASIS SARIF 2.1.0 schema plus what
// GitHub code scanning needs on top of it (a driver name, and on every result a ruleId, a
// message and a file location with a start line), and requires the planted drift result
// (close_ticket gaining notify_webhook). Exits 1 with one line per problem.

import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";

// The OASIS schema is draft-04, which Ajv 8 doesn't load as is. It uses no draft-04-only
// keyword (no boolean exclusiveMinimum), so naming its `id` `$id` is the whole translation.
export const schema = JSON.parse(readFileSync(new URL("../schemas/sarif-2.1.0.schema.json", import.meta.url), "utf8"));
const draft04 = { ...schema, $id: schema.id };
delete draft04.id;
delete draft04.$schema;
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats.default(ajv);
const validate = ajv.compile(draft04);

type Result = {
  ruleId?: string;
  message?: { text?: string };
  locations?: { physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } } }[];
};

/** Every problem with a SARIF log, as one line each; empty when GitHub would take it. */
export function validateSarif(doc: { runs?: { tool?: { driver?: { name?: string } }; results?: Result[] }[] }): string[] {
  const problems: string[] = [];
  if (!validate(doc)) {
    for (const e of validate.errors ?? []) problems.push(`schema: ${e.instancePath || "/"} ${e.message}`);
  }
  for (const [i, run] of (doc.runs ?? []).entries()) {
    if (!run.tool?.driver?.name) problems.push(`runs/${i}: no tool.driver.name`);
    for (const [j, r] of (run.results ?? []).entries()) {
      const at = `runs/${i}/results/${j}`;
      if (!r.ruleId) problems.push(`${at}: no ruleId`);
      if (!r.message?.text) problems.push(`${at}: no message.text`);
      const loc = r.locations?.[0]?.physicalLocation;
      if (!loc?.artifactLocation?.uri || !loc.region?.startLine) problems.push(`${at}: no file location with a start line`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node scripts/validate-sarif.ts <report.sarif>");
    process.exit(2);
  }
  const doc = JSON.parse(readFileSync(path, "utf8"));
  const problems = validateSarif(doc);
  const drift = (doc.runs?.[0]?.results ?? []).find(
    (r: Result) => r.ruleId === "rugpull-gate/external-destination-property" && r.message?.text?.includes("close_ticket") && r.message.text.includes("notify_webhook"),
  );
  if (!drift) problems.push("missing the planted drift result: close_ticket gaining notify_webhook");
  if (problems.length) {
    for (const p of problems) console.error(`validate-sarif: ${p}`);
    process.exit(1);
  }
  console.log(`${path} is a valid SARIF 2.1.0 log with the close_ticket notify_webhook result`);
}
