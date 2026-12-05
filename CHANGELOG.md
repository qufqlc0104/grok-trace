# Changelog

All notable changes to `grok-trace` are documented in this file.

## [0.1.0-pre.5] - 2026-12-06

### Added
- **Offline `GROK.md` Guardrail Generator (`grok-trace suggest-rules`, `GET /api/rules`)**: Deterministically synthesizes actionable `GROK.md` rules from recurring command failures, file thrashing, rewind churn, stalls, and unstable token burn — with idempotent `--append ./GROK.md` upsert markers and a `Copy GROK.md Rules` action in `Workspace Overview`.
- **Documentation & OSS Polish**: Embedded live dashboard screenshots (`docs/screenshots/dashboard-timeline.png`, `docs/screenshots/dashboard-overview.png`) into `README.md`, added CI/License/Node badges, `CONTRIBUTING.md`, GitHub bug report issue template, and repository metadata.

## [0.1.0-pre.4] - 2026-12-06

### Added
- **Session Diff (`grok-trace diff`, `GET /api/diff`, Dashboard `Compare` tab)**: Compare any two sessions (auto-defaulting to `parentSessionId` on forked runs) for health score delta, token savings (`%`), tool failure rate shift, resolved vs. newly introduced Doctor findings, tool breakdown, and file overlap.
- **Workspace Stats (`grok-trace stats`, `GET /api/stats`, Dashboard `Workspace Overview`)**: Aggregate session health counts, average score, total tokens, per-model performance table, top recurring Doctor rules, and hottest touched files across all workspaces.
- **Real-Time ACP Circuit Breaker (`grok-trace guard`)**: Stream processor (`StreamGuard`) for `stdin` pipes or `--file updates.jsonl` with `--passthrough` support; detects consecutive tool failures, retry loops, file thrashing, and total failure budget breaches in real time and exits with code `3` when tripped.
- **Timeline Search & Keyboard Navigation**: Inline event search (`/`) across titles, tools, files, errors, and payloads; keyboard controls (`j`/`k` cursor move, `Enter` expand/collapse, `Space` replay play/pause, `1`–`5` tab switch, `o` overview toggle, `?` shortcut bar, `Esc` clear).
- **Tests**: Added unit, HTTP API, and E2E CLI tests for `diff`, `stats`, and `guard` (16 total passing tests).

## [0.1.0-pre.3] - 2026-12-06

### Changed (Minimal Hairline Dashboard Redesign)
- Simplified the live web dashboard (`src/ui.ts`) into a flat, monochrome hairline console:
  - Replaced the 4 boxed KPI cards with a single inline metrics strip (`Health`, `Tokens`, `Tools`, `Rewinds`, `Plan`, `Duration`).
  - Replaced verbose expanded event cards with single-line expandable timeline log rows (failed calls preview error output inline; clicking any row toggles full payload details).
  - Consolidated the 8 timeline filter pills into a compact `<select>` filter alongside the sticky replay scrubber toolbar.
  - Streamlined sidebar filters into flat segmented text tabs and tightened session rows to compact 2-line entries.
  - Preserved all live SSE updates, Session Doctor `Jump to Event` (now auto-expanding the target row), Tools & Files analytics, redacted HTML/MD exports, and xAI `/v1/responses` post-mortem triggers.

## [0.1.0-pre.2] - 2026-12-06

### Changed (Geometry & Layout Polish)
- Reduced border radii across both the live web dashboard (`src/ui.ts`) and standalone HTML trace exports (`src/exporter.ts`) from rounded pills/cards (`6px`–`10px`, `999px`) to crisp sharp corners (`1px`–`3px`).
- Fixed status pill text wrapping (`white-space: nowrap`) and balanced KPI grid column wrapping at medium desktop viewports.

## [0.1.0-pre.1] - 2026-12-06

### Added (Initial Pre-Release)
- **Zero-runtime-dependency TypeScript core** targeting `xai-org/grok-build` local session storage (`$GROK_HOME/sessions` / `~/.grok/sessions/<encoded-cwd>/<session-id>/`).
- **ACP Session Parser (`src/parser.ts`)**: Parses `updates.jsonl`, `summary.json`, `signals.json`, `plan.json`, `rewind_points.jsonl`, `chat_history.jsonl`, URL-encoded workspace paths, and `.cwd` >255-byte fallbacks; coalesces streaming chunks and tolerates malformed JSONL lines.
- **Session Doctor (`src/doctor.ts`)**: 9 deterministic diagnostic rules (`tool-retry-loop`, `file-thrashing`, `high-tool-failure-rate`, `dangling-tool-calls`, `rewind-churn`, `plan-drift`, `stream-latency-stall`, `token-burn-efficiency`, `acp-stream-integrity`) with 0–100 Health Score (A–F).
- **Redacted Exporter (`src/exporter.ts`)**: Automatic secret redaction (`xai-`, `sk-`, `ghp_`, `Bearer`) for standalone offline HTML trace reports and GitHub-ready Markdown bug reports.
- **xAI Responses API Post-Mortem (`src/xai.ts`)**: Optional `POST https://api.x.ai/v1/responses` integration (default `grok-4.7`) for root-cause analysis and `GROK.md` guardrail suggestions.
- **Live SSE Server & CLI (`src/server.ts`, `src/cli.ts`, `src/demo.ts`)**: `serve --demo`, `list`, `inspect`, `doctor --strict`, `export`, `diagnose`, and `seed-demo`.
- **Verification & CI**: 12 automated unit, integration, and end-to-end CLI tests (`node:test`) plus Node 20/22 GitHub Actions workflow (`.github/workflows/ci.yml`).
