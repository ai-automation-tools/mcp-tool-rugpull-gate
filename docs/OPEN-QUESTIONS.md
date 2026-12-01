# Open questions

Decisions only the owner can make. A roadmap run adds an entry under **Open**; the owner fills
in `- Answer:`; the next run applies it and moves the entry under **Answered**.

## Open

### May Slice 4 (opt-in live fetch) start a server process or open a network connection?

- Asked: 2026-12-01 by mcp-tool-rugpull-gate-roadmap
- Context: Slice 4 (`rugpull-gate fetch` from a stdio or streamable-HTTP server) and Slice 5
  (watch mode on `notifications/tools/list_changed`) can't be built without spawning the
  server or opening a socket. `AGENTS.md` forbids both with no time limit ("Zero execution",
  "Zero network", "Any network access" on the Won't list), the job brief bans
  `child_process` and `net`/`http`/`https`/`fetch`, and the README and demo promise "no
  network". Only the Won't line on live fetching says "until after release". Options:
  (a) keep the tool snapshot-only and drop Slices 4 and 5 (the user saves `tools/list` with
  their own client); (b) allow it in a separate opt-in entry point (say `src/fetch.ts` and a
  `fetch` command) that the core and the demo never import, behind an explicit flag and a
  "this runs the server" warning, with `AGENTS.md`, the README's promises and the no-I/O tests
  rewritten to scope "zero network" to `lock`, `check`, `approve` and the demo; (c) ship it as
  a separate package. Recommendation: (a) for now. The offline promise is the product's
  differentiator against proxies, and MCP clients can already dump `tools/list`; revisit if
  users ask.
- Answer:

## Answered
