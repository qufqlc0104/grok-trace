import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { seedDemoSessions } from "../src/demo.js";
import {
  exportMarkdownReport,
  exportSelfContainedHtml,
  redactSecrets,
} from "../src/exporter.js";
import { findSessionById } from "../src/parser.js";
import { diagnoseWithXai } from "../src/xai.js";

describe("Exporter & secret redaction", () => {
  it("redacts xAI, OpenAI, GitHub, and Bearer tokens", () => {
    const raw =
      "Key xai-1234567890abcdef123456, sk-abcdef1234567890abcd, ghp_1234567890abcdefghij1234, Bearer eyJhbGciOiJIUzI1NiJ9.payload";
    const redacted = redactSecrets(raw);
    assert.ok(!redacted.includes("1234567890"));
    assert.ok(redacted.includes("xai-[REDACTED]"));
    assert.ok(redacted.includes("sk-[REDACTED]"));
    assert.ok(redacted.includes("gh_[REDACTED]"));
    assert.ok(redacted.includes("Bearer [REDACTED]"));
  });

  it("exports XSS-safe standalone HTML and Markdown bug report", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-exp-"));
    try {
      seedDemoSessions(tmp);
      const session = findSessionById(tmp, "ses_02JGROK_LOOP_CRASH")!;
      // Inject potential script-breakout & secret to verify sanitization
      session.meta.title = "Test </script><script>alert(1)</script> xai-secretkey1234567890";

      const html = exportSelfContainedHtml(session);
      assert.ok(html.startsWith("<!doctype html>"));
      assert.ok(!html.includes("xai-secretkey1234567890"));
      assert.ok(!html.includes("</script><script>alert(1)"));

      const md = exportMarkdownReport(session);
      assert.ok(md.includes("# Grok Build Trace Report:"));
      assert.ok(md.includes("Session Doctor Findings"));
      assert.ok(!md.includes("xai-secretkey1234567890"));
      assert.ok(md.includes("xai-[REDACTED]"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("xAI Responses API client", () => {
  it("throws a clear message when XAI_API_KEY is missing", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-xai-"));
    const prevKey = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    try {
      seedDemoSessions(tmp);
      const session = findSessionById(tmp, "latest")!;
      await assert.rejects(
        () => diagnoseWithXai(session),
        /XAI_API_KEY is not set/,
      );
    } finally {
      if (prevKey !== undefined) process.env.XAI_API_KEY = prevKey;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("calls POST /v1/responses and parses structured JSON diagnosis", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-xai-ok-"));
    try {
      seedDemoSessions(tmp);
      const session = findSessionById(tmp, "ses_02JGROK_LOOP_CRASH")!;

      let capturedUrl = "";
      let capturedAuth = "";
      let capturedModel = "";

      const mockFetch: typeof fetch = async (url, init) => {
        capturedUrl = String(url);
        const headers = init?.headers as Record<string, string>;
        capturedAuth = headers.Authorization ?? "";
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        capturedModel = String(body.model);

        return new Response(
          JSON.stringify({
            id: "resp_test_001",
            output_text: JSON.stringify({
              rootCause: "In-memory lock did not coordinate across worker processes.",
              recommendations: ["Use Postgres advisory lock", "Add test timeout"],
              grokMdRules: ["Never retry a failing integration test more than twice without inspecting DB locks."],
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      const result = await diagnoseWithXai(session, {
        apiKey: "xai-test-key",
        model: "grok-4.7",
        fetchFn: mockFetch,
      });

      assert.equal(capturedUrl, "https://api.x.ai/v1/responses");
      assert.equal(capturedAuth, "Bearer xai-test-key");
      assert.equal(capturedModel, "grok-4.7");
      assert.equal(result.responseId, "resp_test_001");
      assert.equal(result.recommendations.length, 2);
      assert.equal(result.grokMdRules.length, 1);
      assert.ok(result.rawMarkdown.includes("GROK.md"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
