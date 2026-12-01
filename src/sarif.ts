// `check --format sarif`: a SARIF 2.1.0 log for GitHub code scanning
// (`schemas/sarif-2.1.0.schema.json`, the OASIS schema). Every risk reason on a drifted tool is
// one result, located on the tool's line in the tools/list file (a removed tool: its line in the
// lock). A title-only change is risk none and is left out, as it never trips --fail-on.
// Pure: no Node built-ins (ADR-001).

import type { ToolResult } from "./diff.ts";
import { RULES, type Risk, type RuleId } from "./risk.ts";

export const SARIF_SCHEMA = "https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json";
const REPO = "https://github.com/ai-automation-tools/mcp-tool-rugpull-gate";

const LEVEL: Record<Risk, "error" | "warning" | "note" | "none"> = { high: "error", medium: "warning", low: "note", none: "none" };
// GitHub bands security-severity: 7.0 and up is high, 4.0 to 6.9 medium, below 4.0 low.
const SECURITY_SEVERITY: Record<Risk, string> = { high: "8.0", medium: "5.0", low: "2.0", none: "0.0" };

export type SarifOptions = {
  server: string;
  version: string;
  /** The tools/list file and the lock as the user named them, with their text for line numbers. */
  input: { path: string; text: string };
  lock: { path: string; text: string };
};

/** A path as a SARIF URI: relative stays relative (GitHub resolves it from the repo root). */
export function toUri(path: string): string {
  let p = path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  if (/^[A-Za-z]:\//.test(p)) p = `file:///${p}`;
  else if (p.startsWith("/")) p = `file://${p}`;
  return encodeURI(p);
}

/** 1-based line of the first `"<name>"` string token in a JSON text, or 1.
 * ponytail: first match wins, so an earlier enum value equal to a tool's name takes the line;
 * parse with positions if that ever misplaces an alert. */
export function lineOf(text: string, name: string): number {
  const at = text.indexOf(JSON.stringify(name));
  return at < 0 ? 1 : text.slice(0, at).split("\n").length;
}

export function buildSarif(results: ToolResult[], o: SarifOptions) {
  const rules = new Map<RuleId, Risk>();
  const sarifResults = [];
  for (const r of results) {
    const file = r.status === "removed" ? o.lock : o.input;
    const seen = new Map<RuleId, number>();
    for (const x of r.reasons) {
      if (x.level === "none") continue;
      const n = (seen.get(x.rule) ?? 0) + 1;
      seen.set(x.rule, n);
      rules.set(x.rule, x.level);
      sarifResults.push({
        ruleId: `rugpull-gate/${x.rule}`,
        level: LEVEL[x.level],
        message: {
          text: `${r.name} (${r.status}, server ${o.server}): ${x.reason}. If the change is expected, run rugpull-gate approve ${r.name} ${o.input.path} --server ${o.server}`,
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: toUri(file.path) },
              region: { startLine: lineOf(file.text, r.name) },
            },
          },
        ],
        partialFingerprints: { "rugpullGate/v1": `${o.server}/${r.name}/${x.rule}/${n}` },
        properties: { server: o.server, tool: r.name, status: r.status, risk: x.level },
      });
    }
  }
  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0" as const,
    runs: [
      {
        tool: {
          driver: {
            name: "rugpull-gate",
            version: o.version,
            informationUri: REPO,
            rules: [...rules].map(([id, level]) => ({
              id: `rugpull-gate/${id}`,
              name: id,
              shortDescription: { text: RULES[id] },
              helpUri: `${REPO}#readme`,
              defaultConfiguration: { level: LEVEL[level] },
              properties: { tags: ["security", "mcp"], "security-severity": SECURITY_SEVERITY[level] },
            })),
          },
        },
        results: sarifResults,
      },
    ],
  };
}

export function formatSarif(results: ToolResult[], o: SarifOptions): string {
  return `${JSON.stringify(buildSarif(results, o), null, 2)}\n`;
}
