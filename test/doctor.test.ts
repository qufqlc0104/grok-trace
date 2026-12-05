import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { seedDemoSessions } from "../src/demo.js";
import { findSessionById } from "../src/parser.js";

describe("Session Doctor diagnostics", () => {
  it("scores a clean refactor session as Grade A healthy with zero errors/warnings", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-doc-"));
    try {
      seedDemoSessions(tmp);
      const clean = findSessionById(tmp, "ses_01JGROK_CLEAN_AUTH")!;
      assert.equal(clean.doctor.score, 100);
      assert.equal(clean.doctor.grade, "A");
      assert.equal(clean.doctor.status, "healthy");
      assert.equal(clean.doctor.findings.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("detects retry loops, file thrashing, rewinds, dangling tools, plan drift, latency stalls, and token burn waste", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-doc-bad-"));
    try {
      seedDemoSessions(tmp);
      const bad = findSessionById(tmp, "ses_02JGROK_LOOP_CRASH")!;
      const rules = new Set(bad.doctor.findings.map((f) => f.rule));

      assert.ok(rules.has("tool-retry-loop"), "expected tool-retry-loop");
      assert.ok(rules.has("file-thrashing"), "expected file-thrashing");
      assert.ok(rules.has("high-tool-failure-rate"), "expected high-tool-failure-rate");
      assert.ok(rules.has("dangling-tool-calls"), "expected dangling-tool-calls");
      assert.ok(rules.has("rewind-churn"), "expected rewind-churn");
      assert.ok(rules.has("plan-drift"), "expected plan-drift");
      assert.ok(rules.has("stream-latency-stall"), "expected stream-latency-stall");
      assert.ok(rules.has("token-burn-efficiency"), "expected token-burn-efficiency");

      assert.equal(bad.doctor.status, "critical");
      assert.ok(bad.doctor.score < 45);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
