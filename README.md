# grok-trace

[![CI](https://github.com/qufqlc0104/grok-trace/actions/workflows/ci.yml/badge.svg)](https://github.com/qufqlc0104/grok-trace/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org)

**Session replay, ACP stream inspector, deterministic diagnostics (`Session Doctor`), real-time circuit breaker (`guard`), and live web dashboard for [`xai-org/grok-build`](https://github.com/xai-org/grok-build).**

`grok-trace` reads the persistent Agent Client Protocol (ACP) session logs written locally by Grok Build (`~/.grok/sessions/<encoded-cwd>/<session-id>/`), reconstructs tool call lifecycles and rewind checkpoints, diagnoses agent failure modes deterministically, compares forked/model runs, synthesizes `GROK.md` guardrails offline, and exports redacted standalone HTML / Markdown bug reports.

![grok-trace Live ACP Timeline Replay](./docs/screenshots/dashboard-timeline.png)

![grok-trace Workspace Overview & Model Analytics](./docs/screenshots/dashboard-overview.png)

---

### Highlights

- **Zero runtime dependencies** — built strictly on Node.js 20+ built-ins (`node:http`, `node:fs`, native `fetch`).
- **Native to Grok Build's disk layout** — parses `updates.jsonl`, `summary.json`, `signals.json`, `plan.json`, `rewind_points.jsonl`, `chat_history.jsonl`, URL-encoded workspaces, and `.cwd` >255-byte fallbacks.
- **Diagnose → Guard → Prevent loop** — deterministic `doctor` (9 rules) + real-time stream circuit breaker (`guard`, exit code `3`) + offline `GROK.md` guardrail generator (`suggest-rules`).
- **Live SSE dashboard** — watches `$GROK_HOME/sessions` in real time as `grok` runs, with inline timeline search (`/`), keyboard navigation (`j`/`k`, `Enter`, `Space`), fork-aware `Compare` diffs, and `Workspace Overview`.
- **Optional xAI Responses API post-mortem** — sends a compact, secret-redacted digest to `POST https://api.x.ai/v1/responses` (`grok-4.7`) for root-cause analysis.

---

## Quick Start

```bash
git clone https://github.com/qufqlc0104/grok-trace.git
cd grok-trace
npm install
npm run build

# 1. Try immediately with 3 realistic built-in demo ACP sessions
node dist/cli.js serve --demo

# 2. Or inspect your real local ~/.grok/sessions (respects $GROK_HOME)
node dist/cli.js list
node dist/cli.js serve
```

Then open `http://127.0.0.1:4318` locally once the server starts.

---

## Architecture

```text
~/.grok/sessions/<encoded-cwd>/<session-id>/
  ├── summary.json          ─┐
  ├── signals.json           │
  ├── updates.jsonl (ACP)    ├──► parser.ts ──► doctor.ts (9 deterministic rules)
  ├── plan.json              │        │               │
  ├── rewind_points.jsonl    │        ▼               ▼
  └── chat_history.jsonl    ─┘   ┌───────────┬──────────────────┬──────────────────────┐
                                 │ CLI & API │ server.ts (SSE)  │ analytics / guard    │
                                 │ inspect   │ Live Web UI      │ diff / stats         │
                                 │ export    │ Replay + Search  │ suggest-rules        │
                                 └───────────┴──────────────────┴──────────────────────┘
                                                        │
                                                        ▼ (optional XAI_API_KEY)
                                           POST https://api.x.ai/v1/responses
                                           (AI Post-Mortem + GROK.md guardrails)
```

---

## CLI Commands

| Command | Description |
| --- | --- |
| `grok-trace serve [--demo] [--port 4318]` | Start live HTTP/SSE dashboard watching `$GROK_HOME/sessions` (or seeded demo sessions) |
| `grok-trace list [--dir <path>] [--json]` | List all sessions grouped by recency with health scores, models, tool stats, and token counts |
| `grok-trace inspect <id\|latest> [--timeline]` | Inspect tool breakdown, file touch heatmap, doctor findings, and ACP timeline |
| `grok-trace doctor [id\|latest\|--all] [--strict]` | Run Session Doctor diagnostics; `--strict` exits with code `2` on critical/error sessions |
| `grok-trace diff <base-id> [target-id\|latest]` | Compare two sessions (health, tokens, tool failures, resolved/new Doctor rules, files) |
| `grok-trace stats [--dir <path>] [--json]` | Aggregate health, token burn, model comparison, recurring rules, and hot files across workspaces |
| `grok-trace suggest-rules [--append ./GROK.md]` | Deterministically synthesize `GROK.md` guardrails from recurring failures (no API key needed) |
| `grok-trace guard [--file <updates.jsonl>] [--passthrough]` | Real-time ACP stream circuit breaker (`stdin` or file); exits with code `3` on retry loop / thrashing |
| `grok-trace export <id\|latest> [--format html\|md\|json] [-o file]` | Export a secret-redacted standalone HTML replay or GitHub-ready Markdown bug report |
| `grok-trace diagnose <id\|latest> [--model grok-4.7]` | Run an AI post-mortem via xAI's `/v1/responses` API (requires `XAI_API_KEY`) |
| `grok-trace seed-demo [--dir <path>]` | Generate 3 realistic Grok Build ACP sessions (healthy, retry-loop/thrashing, forked) |

### Examples

```bash
# Run Session Doctor in CI or after a headless grok-build run
node dist/cli.js doctor latest --strict

# Compare a forked session against its parent run
node dist/cli.js diff ses_02JGROK_LOOP_CRASH ses_03JGROK_FORK_ACP

# Synthesize and upsert GROK.md guardrails from recurring failure patterns (offline)
node dist/cli.js suggest-rules --append ./GROK.md

# Guard a streaming ACP log (exits with code 3 if retry loop / thrashing trips)
node dist/cli.js guard --file ~/.grok/sessions/.../updates.jsonl

# Export an offline interactive HTML trace to attach to a bug report (secrets auto-redacted)
node dist/cli.js export latest --format html -o issue-trace.html

# Run AI post-mortem using xAI Responses API
export XAI_API_KEY="xai-..."
node dist/cli.js diagnose latest --model grok-4.7
```

---

## Session Doctor Rules

Every session receives a transparent **0–100 Health Score (Grade A–F)** based on 9 deterministic rules:

| Rule ID | What It Detects |
| --- | --- |
| `tool-retry-loop` | 3+ consecutive calls targeting the same file/command or consecutive failures on the same tool |
| `file-thrashing` | Repeated trial-and-error edits (`>= 4` edits) to the same file within a single session |
| `high-tool-failure-rate` | Elevated tool failure ratio (`>= 20%` warning, `>= 35%` error) |
| `dangling-tool-calls` | Tool calls left in `pending` / `in_progress` when the ACP stream ended |
| `rewind-churn` | Frequent `/rewind` rollbacks (`>= 3` checkpoints) indicating repeated backtracking |
| `plan-drift` | Tasks in `plan.json` stuck `in_progress` / `failed` or `< 50%` completed |
| `stream-latency-stall` | Silent gaps (`>= 90s` warning, `>= 300s` error) between consecutive timestamped ACP events |
| `token-burn-efficiency` | High token burn (`>= 150k` tokens) coupled with failures or rewinds |
| `acp-stream-integrity` | Malformed / truncated JSONL lines in `updates.jsonl` or `rewind_points.jsonl` |

---

## Programmatic API

```ts
import {
  resolveSessionsRoot,
  loadAllSessions,
  computeWorkspaceStats,
  diffSessions,
  suggestGrokMdRules,
  StreamGuard,
} from "grok-trace";

const sessions = loadAllSessions(resolveSessionsRoot());
const stats = computeWorkspaceStats(sessions);
const rules = suggestGrokMdRules(sessions);
console.log(stats.avgHealthScore, rules.length);
```

---

## Development & Tests

```bash
npm run typecheck
npm test
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for pre-release update history (`v0.1.0-pre.1` – `v0.1.0-pre.5`).

## Builder's Note & What's Next

`grok-trace` is my first step in building practical developer tools around the Grok / `grok-build` ecosystem. Next, I plan to build free, accessible study tools for students preparing for Korea's CSAT (Suneung).

This journey started less than a month ago, and I know getting to "Mission Complete" will take real trial and error—but I'm in it for the long haul (at least until I enlist for military service in mid-2028, haha). Feedback, issues, and PRs are always welcome.

— *qufqlc*

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

Apache-2.0 — matching `xai-org/grok-build`.
