import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import {
  computeWorkspaceStats,
  diffSessions,
  formatSuggestedRulesMarkdown,
  suggestGrokMdRules,
} from "../src/analytics.js";
import { seedDemoSessions } from "../src/demo.js";
import { runGuardStream, StreamGuard } from "../src/guard.js";
import { findSessionById, loadAllSessions } from "../src/parser.js";

describe("Session diff & workspace stats analytics", () => {
  it("computes health, token, tool failure, and resolved rule deltas between forked sessions", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-diff-"));
    try {
      seedDemoSessions(tmp);
      const base = findSessionById(tmp, "ses_02JGROK_LOOP_CRASH")!;
      const target = findSessionById(tmp, "ses_03JGROK_FORK_ACP")!;
      const diff = diffSessions(base, target);

      assert.equal(diff.base.id, "ses_02JGROK_LOOP_CRASH");
      assert.equal(diff.target.id, "ses_03JGROK_FORK_ACP");
      assert.ok(diff.deltas.score > 90);
      assert.ok(diff.deltas.totalTokens < 0);
      assert.ok(diff.deltas.totalTokensPct !== null && diff.deltas.totalTokensPct < -70);
      assert.equal(diff.deltas.toolCallsFailed, -5);
      assert.ok(diff.resolvedRules.includes("tool-retry-loop"));
      assert.ok(diff.resolvedRules.includes("file-thrashing"));
      assert.equal(diff.introducedRules.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("aggregates model performance, recurring rules, and hot files across all sessions", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-stats-"));
    try {
      seedDemoSessions(tmp);
      const stats = computeWorkspaceStats(loadAllSessions(tmp));

      assert.equal(stats.totalSessions, 3);
      assert.equal(stats.healthyCount, 2);
      assert.equal(stats.criticalCount, 1);
      assert.equal(stats.workspaces.length, 2);
      assert.equal(stats.byModel.length, 2);
      const g47 = stats.byModel.find((m) => m.model === "grok-4.7");
      const gFast = stats.byModel.find((m) => m.model === "grok-code-fast-1");
      assert.ok(g47 && g47.sessions === 2 && g47.avgScore === 100);
      assert.ok(gFast && gFast.sessions === 1 && gFast.toolCallsFailed === 5);
      assert.ok(stats.topRules.some((r) => r.rule === "tool-retry-loop"));
      assert.equal(stats.hotFiles[0]?.path, "src/checkout/worker.ts");

      const rules = suggestGrokMdRules(loadAllSessions(tmp));
      assert.ok(rules.length >= 4);
      assert.ok(rules.some((r) => r.category === "commands" && r.rule.includes("checkout.race")));
      assert.ok(rules.some((r) => r.category === "files" && r.rule.includes("src/checkout/worker.ts")));
      const md = formatSuggestedRulesMarkdown(rules);
      assert.ok(md.includes("<!-- grok-trace:rules:start -->"));
      assert.ok(md.includes("<!-- grok-trace:rules:end -->"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Real-time ACP StreamGuard circuit breaker", () => {
  it("trips on consecutive failures and retry loops while passing healthy streams cleanly", async () => {
    const cleanLines = [
      JSON.stringify({ kind: "tool_call", toolCallId: "t1", name: "read_file", input: { path: "a.ts" } }),
      JSON.stringify({ kind: "tool_call_update", toolCallId: "t1", status: "completed" }),
      JSON.stringify({ kind: "tool_call", toolCallId: "t2", name: "shell", input: { command: "npm test" } }),
      JSON.stringify({ kind: "tool_call_update", toolCallId: "t2", status: "completed" }),
    ];
    const cleanSummary = await runGuardStream(Readable.from([cleanLines.join("\n") + "\n"]));
    assert.equal(cleanSummary.tripped, false);
    assert.equal(cleanSummary.alerts.length, 0);

    const failingLines: string[] = [];
    for (let i = 1; i <= 4; i++) {
      failingLines.push(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            update: {
              sessionUpdate: "tool_call",
              toolCallId: `c${i}`,
              name: "shell",
              rawInput: { command: "npm test" },
            },
          },
        }),
      );
      failingLines.push(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: `c${i}`,
              status: "failed",
              error: "Test failed",
            },
          },
        }),
      );
    }

    const echoed: string[] = [];
    const seenAlerts: string[] = [];
    const tripped = await runGuardStream(Readable.from([failingLines.join("\n") + "\n"]), {
      thresholds: { maxConsecutiveFailures: 3, maxRetries: 4 },
      passthrough: true,
      onLine: (l) => echoed.push(l),
      onAlert: (a) => seenAlerts.push(a.rule),
    });

    assert.equal(echoed.length, failingLines.length);
    assert.equal(tripped.tripped, true);
    assert.ok(seenAlerts.includes("consecutive-failures"));
    assert.ok(seenAlerts.includes("retry-loop"));
  });

  it("detects file thrashing and total failure budget breaches", () => {
    const guard = new StreamGuard({ maxFileEdits: 3, maxTotalFailures: 2, maxConsecutiveFailures: 10, maxRetries: 10 });
    for (let i = 1; i <= 3; i++) {
      guard.processLine(
        JSON.stringify({ kind: "tool_call", toolCallId: `e${i}`, name: "edit_file", input: { path: "src/x.ts" } }),
      );
    }
    guard.processLine(JSON.stringify({ kind: "tool_call_update", toolCallId: "e1", status: "failed" }));
    guard.processLine(JSON.stringify({ kind: "tool_call_update", toolCallId: "e2", status: "completed" }));
    guard.processLine(JSON.stringify({ kind: "tool_call_update", toolCallId: "e3", status: "failed" }));

    const summary = guard.getSummary();
    assert.equal(summary.tripped, true);
    const rules = new Set(summary.alerts.map((a) => a.rule));
    assert.ok(rules.has("file-thrashing"));
    assert.ok(rules.has("failure-budget"));
  });
});
