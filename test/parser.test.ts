import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { seedDemoSessions } from "../src/demo.js";
import {
  findSessionById,
  loadAllSessions,
  parseSessionDir,
  resolveSessionsRoot,
} from "../src/parser.js";

function mkTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe("ACP session parser", () => {
  it("loads demo sessions including URL-encoded cwd and .cwd long-path fallback", () => {
    const tmp = mkTempDir("grok-trace-parser-");
    try {
      const { sessionIds } = seedDemoSessions(tmp);
      assert.equal(sessionIds.length, 3);

      const sessions = loadAllSessions(tmp);
      assert.equal(sessions.length, 3);

      // Sorted newest first
      assert.equal(sessions[0]!.id, "ses_03JGROK_FORK_ACP");
      assert.equal(
        sessions[0]!.meta.cwd,
        "/Users/builder/workspace/xai-open-source/acp-agent-eval-harness",
      );
      assert.equal(sessions[0]!.meta.parentSessionId, "ses_02JGROK_LOOP_CRASH");

      const clean = findSessionById(tmp, "ses_01JGROK_CLEAN_AUTH");
      assert.ok(clean);
      assert.equal(clean.meta.cwd, "/Users/builder/workspace/acme-payments-api");
      assert.equal(clean.metrics.toolCallsTotal, 4);
      assert.equal(clean.metrics.toolCallsFailed, 0);
      assert.equal(clean.signals.totalTokens, 32520);

      // Prefix lookup & latest
      assert.equal(findSessionById(tmp, "latest")?.id, "ses_03JGROK_FORK_ACP");
      assert.equal(findSessionById(tmp, "ses_02")?.id, "ses_02JGROK_LOOP_CRASH");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("coalesces streaming message/thought chunks, handles flat ACP updates, and survives malformed JSONL lines", () => {
    const tmp = mkTempDir("grok-trace-malformed-");
    try {
      const sDir = path.join(tmp, "ses_mixed");
      fs.mkdirSync(sDir, { recursive: true });
      const lines = [
        JSON.stringify({ kind: "user_message_chunk", timestamp: "2026-12-05T00:00:00Z", content: { text: "Hello " } }),
        JSON.stringify({ kind: "user_message_chunk", timestamp: "2026-12-05T00:00:01Z", content: { text: "world!" } }),
        "{broken-json-truncated-on-crash",
        JSON.stringify({ kind: "agent_thought_chunk", timestamp: "2026-12-05T00:00:02Z", content: { text: "Step 1. " } }),
        JSON.stringify({ kind: "agent_thought_chunk", timestamp: "2026-12-05T00:00:03Z", content: { text: "Step 2." } }),
        JSON.stringify({
          kind: "tool_call",
          timestamp: "2026-12-05T00:00:04Z",
          toolCallId: "t1",
          name: "edit_file",
          title: "Edit src/app.ts",
          status: "pending",
          input: { path: "src/app.ts" },
        }),
        JSON.stringify({
          kind: "tool_call_update",
          timestamp: "2026-12-05T00:00:06Z",
          toolCallId: "t1",
          status: "completed",
          result: "Done",
        }),
      ];
      fs.writeFileSync(path.join(sDir, "updates.jsonl"), lines.join("\n") + "\n", "utf8");

      const parsed = parseSessionDir(sDir, ".", "/repo");
      assert.equal(parsed.metrics.malformedLineCount, 1);
      assert.equal(parsed.timeline.length, 3);
      assert.equal(parsed.timeline[0]!.text, "Hello world!");
      assert.equal(parsed.timeline[1]!.text, "Step 1. Step 2.");
      assert.equal(parsed.toolCalls[0]!.status, "completed");
      assert.equal(parsed.toolCalls[0]!.durationMs, 2000);
      assert.equal(parsed.toolCalls[0]!.filePath, "src/app.ts");
      assert.ok(
        parsed.doctor.findings.some((f) => f.rule === "acp-stream-integrity"),
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("falls back to chat_history.jsonl when updates.jsonl is missing", () => {
    const tmp = mkTempDir("grok-trace-fallback-");
    try {
      const sDir = path.join(tmp, "ses_chat_only");
      fs.mkdirSync(sDir, { recursive: true });
      fs.writeFileSync(
        path.join(sDir, "chat_history.jsonl"),
        [
          JSON.stringify({ role: "user", content: "Explain ACP" }),
          JSON.stringify({ role: "assistant", content: "ACP is Agent Client Protocol." }),
        ].join("\n") + "\n",
        "utf8",
      );

      const parsed = parseSessionDir(sDir, ".", "/repo");
      assert.equal(parsed.filesPresent.updates, false);
      assert.equal(parsed.filesPresent.chatHistory, true);
      assert.equal(parsed.timeline.length, 2);
      assert.equal(parsed.timeline[0]!.kind, "user_message");
      assert.equal(parsed.timeline[1]!.kind, "agent_message");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("resolves nested sessions/ subdirectory when passed a GROK_HOME parent path", () => {
    const tmp = mkTempDir("grok-trace-root-");
    try {
      const nested = path.join(tmp, "sessions");
      fs.mkdirSync(nested, { recursive: true });
      assert.equal(resolveSessionsRoot(tmp), nested);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
