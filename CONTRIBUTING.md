# Contributing to grok-trace

Contributions, bug reports, and new Session Doctor rules are welcome.

## Design Principles

- **Zero runtime dependencies**: Keep `dependencies` empty and rely on Node.js 20+ built-ins.
- **Resilient ACP parsing**: Never throw on truncated/partial JSONL lines or missing companion session files.
- **Deterministic by default**: All core diagnostics, diffs, stats, guards, and `GROK.md` rule suggestions must work offline without API keys.
- **Secret redaction**: Any exported report or outbound API digest must run through `redactSecrets()`.

## Local Setup

```bash
npm install
npm run typecheck
npm test
npm run demo
```

## Pull Requests

1. Add or update unit/integration tests under `test/`.
2. Run `npm run typecheck && npm test` and verify all tests pass.
3. Document notable changes in `CHANGELOG.md`.
