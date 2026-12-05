import fs from "node:fs";
import path from "node:path";

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function writeJsonl(filePath: string, lines: unknown[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const body = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
  fs.writeFileSync(filePath, body, "utf8");
}

function acp(sessionId: string, ts: string, update: Record<string, unknown>) {
  return {
    jsonrpc: "2.0",
    method: "session/update",
    timestamp: ts,
    params: { sessionId, update },
  };
}

/**
 * Seeds 3 realistic xai-org/grok-build sessions matching `~/.grok/sessions/<encoded-cwd>/<session-id>/`
 * so reviewers and new users can immediately test replay, diagnostics, export, and fork lineage.
 */
export function seedDemoSessions(targetSessionsDir: string): {
  dir: string;
  sessionIds: string[];
} {
  fs.mkdirSync(targetSessionsDir, { recursive: true });

  // Workspace 1: Standard URL-encoded path
  const ws1Path = "/Users/builder/workspace/acme-payments-api";
  const ws1Encoded = encodeURIComponent(ws1Path);

  // Workspace 2: Long path using `.cwd` fallback file (tests Grok Build >255-byte behavior)
  const ws2Path = "/Users/builder/workspace/xai-open-source/acp-agent-eval-harness";
  const ws2Encoded = "acp-agent-eval-harness-8f2a9c";
  fs.mkdirSync(path.join(targetSessionsDir, ws2Encoded), { recursive: true });
  fs.writeFileSync(
    path.join(targetSessionsDir, ws2Encoded, ".cwd"),
    ws2Path + "\n",
    "utf8",
  );

  // -------------------------------------------------------------------------
  // Session 1: Healthy, clean refactor session (Grade A)
  // -------------------------------------------------------------------------
  const s1Id = "ses_01JGROK_CLEAN_AUTH";
  const s1Dir = path.join(targetSessionsDir, ws1Encoded, s1Id);
  writeJson(path.join(s1Dir, "summary.json"), {
    session_id: s1Id,
    title: "Migrate webhook signature verification to timing-safe HMAC",
    summary: "Replaced string equality check with crypto.timingSafeEqual and added unit tests.",
    model: "grok-4.7",
    reasoning_effort: "high",
    created_at: "2026-12-05T10:00:00.000Z",
    updated_at: "2026-12-05T10:01:42.000Z",
    message_count: 4,
  });
  writeJson(path.join(s1Dir, "signals.json"), {
    input_tokens: 28400,
    output_tokens: 4120,
    cached_tokens: 19200,
    reasoning_tokens: 2300,
    total_tokens: 32520,
    turn_count: 2,
    tool_call_count: 4,
    estimated_cost_usd: 0.08,
  });
  writeJson(path.join(s1Dir, "plan.json"), {
    entries: [
      { id: "p1", content: "Inspect current webhook verifier in src/webhooks/verify.ts", status: "completed" },
      { id: "p2", content: "Switch to crypto.timingSafeEqual with length guard", status: "completed" },
      { id: "p3", content: "Add regression tests for invalid length & forged signatures", status: "completed" },
      { id: "p4", content: "Run npm test and verify all suites pass", status: "completed" },
    ],
  });
  writeJsonl(path.join(s1Dir, "updates.jsonl"), [
    acp(s1Id, "2026-12-05T10:00:00.000Z", {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "Replace the webhook HMAC comparison in src/webhooks/verify.ts with crypto.timingSafeEqual and add regression tests." },
    }),
    acp(s1Id, "2026-12-05T10:00:02.000Z", {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "I should read src/webhooks/verify.ts first to check encoding (hex vs base64) and ensure buffer lengths are checked before calling timingSafeEqual." },
    }),
    acp(s1Id, "2026-12-05T10:00:04.000Z", {
      sessionUpdate: "plan",
      entries: [
        { id: "p1", content: "Inspect current webhook verifier in src/webhooks/verify.ts", status: "in_progress" },
        { id: "p2", content: "Switch to crypto.timingSafeEqual with length guard", status: "pending" },
        { id: "p3", content: "Add regression tests for invalid length & forged signatures", status: "pending" },
        { id: "p4", content: "Run npm test and verify all suites pass", status: "pending" },
      ],
    }),
    acp(s1Id, "2026-12-05T10:00:05.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_101",
      name: "read_file",
      toolKind: "read",
      title: "Read src/webhooks/verify.ts",
      status: "in_progress",
      locations: [{ path: "src/webhooks/verify.ts" }],
      rawInput: { path: "src/webhooks/verify.ts" },
    }),
    acp(s1Id, "2026-12-05T10:00:06.100Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_101",
      status: "completed",
      rawOutput: "export function verifySig(payload: string, sig: string, secret: string) { const expected = createHmac('sha256', secret).update(payload).digest('hex'); return sig === expected; }",
    }),
    acp(s1Id, "2026-12-05T10:00:14.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_102",
      name: "edit_file",
      toolKind: "edit",
      title: "Update src/webhooks/verify.ts with timingSafeEqual",
      status: "in_progress",
      locations: [{ path: "src/webhooks/verify.ts" }],
      rawInput: { path: "src/webhooks/verify.ts" },
    }),
    acp(s1Id, "2026-12-05T10:00:15.400Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_102",
      status: "completed",
      rawOutput: "Patched 14 lines in src/webhooks/verify.ts",
    }),
    acp(s1Id, "2026-12-05T10:00:30.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_103",
      name: "edit_file",
      toolKind: "edit",
      title: "Add HMAC tests in test/webhooks.test.ts",
      status: "in_progress",
      locations: [{ path: "test/webhooks.test.ts" }],
      rawInput: { path: "test/webhooks.test.ts" },
    }),
    acp(s1Id, "2026-12-05T10:00:31.200Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_103",
      status: "completed",
      rawOutput: "Added 4 unit tests in test/webhooks.test.ts",
    }),
    acp(s1Id, "2026-12-05T10:00:40.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_104",
      name: "shell",
      toolKind: "execute",
      title: "Run npm test",
      status: "in_progress",
      rawInput: { command: "npm test" },
    }),
    acp(s1Id, "2026-12-05T10:00:44.800Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_104",
      status: "completed",
      rawOutput: "PASS test/webhooks.test.ts (12 passed, 0 failed)",
    }),
    acp(s1Id, "2026-12-05T10:01:42.000Z", {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Updated `src/webhooks/verify.ts` to compare UTF-8/hex buffers using `crypto.timingSafeEqual` with a constant-time length check, and added regression tests in `test/webhooks.test.ts`. All 12 tests pass." },
    }),
  ]);

  // -------------------------------------------------------------------------
  // Session 2: Pathological session with retry loop, file thrashing, rewinds,
  //            high token burn, and unfinished plan (Grade D/F — great for Doctor)
  // -------------------------------------------------------------------------
  const s2Id = "ses_02JGROK_LOOP_CRASH";
  const s2Dir = path.join(targetSessionsDir, ws1Encoded, s2Id);
  writeJson(path.join(s2Dir, "summary.json"), {
    session_id: s2Id,
    title: "Fix flaky Stripe idempotency race condition in checkout worker",
    summary: "Session hit repeated test failures, file thrashing on worker.ts, and 3 rewinds.",
    model: "grok-code-fast-1",
    reasoning_effort: "medium",
    created_at: "2026-12-05T14:12:00.000Z",
    updated_at: "2026-12-05T14:21:10.000Z",
    message_count: 6,
  });
  writeJson(path.join(s2Dir, "signals.json"), {
    input_tokens: 162400,
    output_tokens: 24900,
    cached_tokens: 88100,
    reasoning_tokens: 14200,
    total_tokens: 187300,
    turn_count: 4,
    tool_call_count: 11,
    estimated_cost_usd: 0.42,
  });
  writeJson(path.join(s2Dir, "plan.json"), {
    entries: [
      { id: "p1", content: "Reproduce race condition in checkout worker test", status: "completed" },
      { id: "p2", content: "Acquire advisory Postgres lock per idempotency_key", status: "in_progress" },
      { id: "p3", content: "Verify concurrent checkout integration test passes 5x", status: "failed" },
    ],
  });
  writeJsonl(path.join(s2Dir, "rewind_points.jsonl"), [
    {
      id: "rw_1",
      timestamp: "2026-12-05T14:14:25.000Z",
      label: "Undo broken mutex wrapper in src/checkout/worker.ts",
      turn: 1,
      files: ["src/checkout/worker.ts"],
      git_ref: "stash@{0}",
    },
    {
      id: "rw_2",
      timestamp: "2026-12-05T14:16:15.000Z",
      label: "Revert transaction isolation change causing deadlock",
      turn: 2,
      files: ["src/checkout/worker.ts", "src/db/pool.ts"],
      git_ref: "stash@{1}",
    },
    {
      id: "rw_3",
      timestamp: "2026-12-05T14:19:50.000Z",
      label: "Rollback partial retry refactor after timeout",
      turn: 3,
      files: ["src/checkout/worker.ts"],
      git_ref: "stash@{2}",
    },
  ]);
  writeJsonl(path.join(s2Dir, "updates.jsonl"), [
    acp(s2Id, "2026-12-05T14:12:00.000Z", {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "Fix the race condition in src/checkout/worker.ts where duplicate Stripe webhooks double-charge orders under concurrency." },
    }),
    acp(s2Id, "2026-12-05T14:12:04.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_201",
      name: "read_file",
      toolKind: "read",
      title: "Read src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:12:05.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_201",
      status: "completed",
      rawOutput: "Loaded 240 lines from src/checkout/worker.ts",
    }),
    // Edit #1
    acp(s2Id, "2026-12-05T14:12:30.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_202",
      name: "edit_file",
      toolKind: "edit",
      title: "Add in-memory lock to src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:12:32.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_202",
      status: "completed",
      rawOutput: "Edited src/checkout/worker.ts",
    }),
    // Edit #2
    acp(s2Id, "2026-12-05T14:13:10.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_203",
      name: "edit_file",
      toolKind: "edit",
      title: "Patch lock release in src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:13:12.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_203",
      status: "completed",
      rawOutput: "Edited src/checkout/worker.ts",
    }),
    // Retry loop: 4 consecutive failing shell test invocations
    acp(s2Id, "2026-12-05T14:13:20.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_204",
      name: "shell",
      toolKind: "execute",
      title: "npm test -- checkout.race",
      status: "in_progress",
      rawInput: { command: "npm test -- checkout.race" },
    }),
    acp(s2Id, "2026-12-05T14:13:34.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_204",
      status: "failed",
      error: "AssertionError: expected 1 charge, received 2 (worker process isolation)",
    }),
    acp(s2Id, "2026-12-05T14:13:45.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_205",
      name: "shell",
      toolKind: "execute",
      title: "npm test -- checkout.race",
      status: "in_progress",
      rawInput: { command: "npm test -- checkout.race" },
    }),
    acp(s2Id, "2026-12-05T14:13:59.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_205",
      status: "failed",
      error: "AssertionError: expected 1 charge, received 2",
    }),
    acp(s2Id, "2026-12-05T14:14:05.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_206",
      name: "shell",
      toolKind: "execute",
      title: "npm test -- checkout.race",
      status: "in_progress",
      rawInput: { command: "npm test -- checkout.race" },
    }),
    acp(s2Id, "2026-12-05T14:14:19.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_206",
      status: "failed",
      error: "ERROR: deadlock detected on relation orders_idempotency_idx",
    }),
    acp(s2Id, "2026-12-05T14:14:22.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_207",
      name: "shell",
      toolKind: "execute",
      title: "npm test -- checkout.race",
      status: "in_progress",
      rawInput: { command: "npm test -- checkout.race" },
    }),
    acp(s2Id, "2026-12-05T14:14:24.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_207",
      status: "failed",
      error: "ERROR: deadlock detected on relation orders_idempotency_idx",
    }),
    // Edit #3 & #4 -> triggers file thrashing (>=4 edits)
    acp(s2Id, "2026-12-05T14:15:10.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_208",
      name: "edit_file",
      toolKind: "edit",
      title: "Switch to SERIALIZABLE in src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:15:12.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_208",
      status: "completed",
      rawOutput: "Edited src/checkout/worker.ts",
    }),
    acp(s2Id, "2026-12-05T14:17:40.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_209",
      name: "edit_file",
      toolKind: "edit",
      title: "Attempt pg_advisory_xact_lock in src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:17:43.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_209",
      status: "failed",
      error: "Patch target hunk did not match file content after rewind",
    }),
    acp(s2Id, "2026-12-05T14:18:00.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_210",
      name: "edit_file",
      toolKind: "edit",
      title: "Re-apply advisory lock in src/checkout/worker.ts",
      status: "in_progress",
      locations: [{ path: "src/checkout/worker.ts" }],
    }),
    acp(s2Id, "2026-12-05T14:18:02.000Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_210",
      status: "completed",
      rawOutput: "Edited src/checkout/worker.ts",
    }),
    // 188s silent stall before dangling tool call
    acp(s2Id, "2026-12-05T14:21:10.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_211",
      name: "shell",
      toolKind: "execute",
      title: "npm run test:integration",
      status: "in_progress",
      rawInput: { command: "npm run test:integration" },
    }),
  ]);

  // -------------------------------------------------------------------------
  // Session 3: Forked session in workspace 2 (.cwd fallback) with clean recovery
  // -------------------------------------------------------------------------
  const s3Id = "ses_03JGROK_FORK_ACP";
  const s3Dir = path.join(targetSessionsDir, ws2Encoded, s3Id);
  writeJson(path.join(s3Dir, "summary.json"), {
    session_id: s3Id,
    title: "Add ACP streaming timeout guard & structured JSON summary",
    summary: "Forked from ses_02JGROK_LOOP_CRASH to isolate harness timeout logic cleanly.",
    model: "grok-4.7",
    reasoning_effort: "high",
    parent_session_id: s2Id,
    created_at: "2026-12-05T16:05:00.000Z",
    updated_at: "2026-12-05T16:07:15.000Z",
    message_count: 4,
  });
  writeJson(path.join(s3Dir, "signals.json"), {
    input_tokens: 41200,
    output_tokens: 6850,
    cached_tokens: 26500,
    reasoning_tokens: 3900,
    total_tokens: 48050,
    turn_count: 2,
    tool_call_count: 3,
    estimated_cost_usd: 0.12,
  });
  writeJson(path.join(s3Dir, "plan.json"), {
    entries: [
      { id: "p1", content: "Add AbortController timeout to ACP stdio runner", status: "completed" },
      { id: "p2", content: "Emit JSON summary report on exit", status: "completed" },
    ],
  });
  writeJsonl(path.join(s3Dir, "rewind_points.jsonl"), [
    {
      id: "rw_301",
      timestamp: "2026-12-05T16:06:10.000Z",
      label: "Checkpoint before switching stdio pipe flush strategy",
      turn: 1,
      files: ["src/acp/runner.ts"],
    },
  ]);
  writeJsonl(path.join(s3Dir, "updates.jsonl"), [
    acp(s3Id, "2026-12-05T16:05:00.000Z", {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "Add a configurable per-command timeout to src/acp/runner.ts so hung subprocesses fail fast instead of stalling ACP streams." },
    }),
    acp(s3Id, "2026-12-05T16:05:06.000Z", {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "Using AbortSignal.timeout(ms) on child_process.spawn ensures clean SIGTERM escalation without leaving orphan processes." },
    }),
    acp(s3Id, "2026-12-05T16:05:12.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_301",
      name: "read_file",
      toolKind: "read",
      title: "Read src/acp/runner.ts",
      status: "in_progress",
      locations: [{ path: "src/acp/runner.ts" }],
    }),
    acp(s3Id, "2026-12-05T16:05:13.100Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_301",
      status: "completed",
      rawOutput: "Loaded src/acp/runner.ts (118 lines)",
    }),
    acp(s3Id, "2026-12-05T16:05:45.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_302",
      name: "edit_file",
      toolKind: "edit",
      title: "Implement AbortSignal timeout in src/acp/runner.ts",
      status: "in_progress",
      locations: [{ path: "src/acp/runner.ts" }],
    }),
    acp(s3Id, "2026-12-05T16:05:47.300Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_302",
      status: "completed",
      rawOutput: "Patched 28 lines in src/acp/runner.ts",
    }),
    acp(s3Id, "2026-12-05T16:06:35.000Z", {
      sessionUpdate: "tool_call",
      toolCallId: "tc_303",
      name: "shell",
      toolKind: "execute",
      title: "Run unit test suite",
      status: "in_progress",
      rawInput: { command: "npm test" },
    }),
    acp(s3Id, "2026-12-05T16:06:41.500Z", {
      sessionUpdate: "tool_call_update",
      toolCallId: "tc_303",
      status: "completed",
      rawOutput: "19 tests passed (0 failed) in 6.2s",
    }),
    acp(s3Id, "2026-12-05T16:07:15.000Z", {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Added configurable `timeoutMs` with `AbortSignal.timeout` and graceful `SIGTERM` → `SIGKILL` escalation in `src/acp/runner.ts`. All 19 unit tests pass." },
    }),
  ]);

  return {
    dir: targetSessionsDir,
    sessionIds: [s1Id, s2Id, s3Id],
  };
}
