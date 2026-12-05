import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { seedDemoSessions } from "../src/demo.js";
import { startServer } from "../src/server.js";

const CLI_ENTRY = path.resolve(process.cwd(), "dist", "cli.js");

describe("HTTP/SSE server integration", () => {
  it("serves dashboard, sessions API, exports, rejects path traversal, and streams SSE", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-srv-"));
    seedDemoSessions(tmp);
    const srv = await startServer({ sessionsRoot: tmp, port: 0 });

    try {
      const htmlRes = await fetch(`${srv.url}/`);
      assert.equal(htmlRes.status, 200);
      assert.ok((await htmlRes.text()).includes("grok-trace"));

      const health = (await (await fetch(`${srv.url}/api/health`)).json()) as {
        ok: boolean;
        count: number;
      };
      assert.equal(health.ok, true);
      assert.equal(health.count, 3);

      const list = (await (await fetch(`${srv.url}/api/sessions`)).json()) as {
        sessions: Array<{ id: string }>;
      };
      assert.equal(list.sessions.length, 3);

      const stats = (await (await fetch(`${srv.url}/api/stats`)).json()) as {
        totalSessions: number;
        byModel: unknown[];
      };
      assert.equal(stats.totalSessions, 3);
      assert.equal(stats.byModel.length, 2);

      const rulesRes = (await (await fetch(`${srv.url}/api/rules`)).json()) as {
        rules: unknown[];
        markdown: string;
      };
      assert.ok(rulesRes.rules.length >= 4);
      assert.ok(rulesRes.markdown.includes("grok-trace:rules:start"));

      const diffRes = (await (
        await fetch(
          `${srv.url}/api/diff?base=ses_02JGROK_LOOP_CRASH&target=ses_03JGROK_FORK_ACP`,
        )
      ).json()) as { deltas: { score: number } };
      assert.ok(diffRes.deltas.score > 90);

      const badDiff = await fetch(`${srv.url}/api/diff?base=..%2Fbad&target=latest`);
      assert.equal(badDiff.status, 400);

      const detail = (await (
        await fetch(`${srv.url}/api/sessions/ses_02JGROK_LOOP_CRASH`)
      ).json()) as { id: string; doctor: { status: string } };
      assert.equal(detail.id, "ses_02JGROK_LOOP_CRASH");
      assert.equal(detail.doctor.status, "critical");

      const mdRes = await fetch(
        `${srv.url}/api/sessions/ses_01JGROK_CLEAN_AUTH/export?format=md`,
      );
      assert.equal(mdRes.status, 200);
      assert.ok((await mdRes.text()).includes("# Grok Build Trace Report"));

      const travRes = await fetch(`${srv.url}/api/sessions/..%2Fetc%2Fpasswd`);
      assert.equal(travRes.status, 400);

      const notFound = await fetch(`${srv.url}/api/sessions/does_not_exist`);
      assert.equal(notFound.status, 404);

      // Verify SSE handshake
      const ac = new AbortController();
      const sseRes = await fetch(`${srv.url}/api/events`, { signal: ac.signal });
      assert.equal(sseRes.status, 200);
      assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
      const reader = sseRes.body!.getReader();
      const chunk = await reader.read();
      const text = new TextDecoder().decode(chunk.value);
      assert.ok(text.includes('"type":"connected"'));
      ac.abort();
    } finally {
      await srv.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("CLI end-to-end", () => {
  it("runs seed-demo, list, inspect, doctor --strict, and export", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grok-trace-cli-"));
    const demoDir = path.join(tmp, "sessions");
    const outHtml = path.join(tmp, "report.html");

    try {
      const seedOut = execFileSync(process.execPath, [
        CLI_ENTRY,
        "seed-demo",
        "--dir",
        demoDir,
        "--json",
      ]).toString("utf8");
      const seeded = JSON.parse(seedOut) as { sessionIds: string[] };
      assert.equal(seeded.sessionIds.length, 3);

      const listOut = execFileSync(process.execPath, [
        CLI_ENTRY,
        "list",
        "--dir",
        demoDir,
        "--json",
      ]).toString("utf8");
      const listed = JSON.parse(listOut) as { sessions: unknown[] };
      assert.equal(listed.sessions.length, 3);

      // Healthy session passes doctor --strict (exit 0)
      const okDoctor = execFileSync(process.execPath, [
        CLI_ENTRY,
        "doctor",
        "ses_01JGROK_CLEAN_AUTH",
        "--dir",
        demoDir,
        "--strict",
      ]).toString("utf8");
      assert.ok(okDoctor.includes("100/100"));

      // Critical session fails doctor --strict with exit code 2
      let exitCode = 0;
      try {
        execFileSync(process.execPath, [
          CLI_ENTRY,
          "doctor",
          "ses_02JGROK_LOOP_CRASH",
          "--dir",
          demoDir,
          "--strict",
        ]);
      } catch (err) {
        exitCode = (err as { status?: number }).status ?? 1;
      }
      assert.equal(exitCode, 2);

      // Export standalone HTML
      execFileSync(process.execPath, [
        CLI_ENTRY,
        "export",
        "ses_02JGROK_LOOP_CRASH",
        "--dir",
        demoDir,
        "--format",
        "html",
        "-o",
        outHtml,
      ]);
      assert.ok(fs.existsSync(outHtml));
      assert.ok(fs.readFileSync(outHtml, "utf8").includes("ses_02JGROK_LOOP_CRASH"));

      // CLI stats & diff
      const statsOut = execFileSync(process.execPath, [
        CLI_ENTRY,
        "stats",
        "--dir",
        demoDir,
        "--json",
      ]).toString("utf8");
      assert.equal((JSON.parse(statsOut) as { totalSessions: number }).totalSessions, 3);

      const diffOut = execFileSync(process.execPath, [
        CLI_ENTRY,
        "diff",
        "ses_02JGROK_LOOP_CRASH",
        "ses_03JGROK_FORK_ACP",
        "--dir",
        demoDir,
        "--json",
      ]).toString("utf8");
      assert.ok((JSON.parse(diffOut) as { deltas: { score: number } }).deltas.score > 90);

      // CLI guard trips with exit code 3 on pathological demo updates.jsonl
      const ws1Encoded = encodeURIComponent("/Users/builder/workspace/acme-payments-api");
      const badUpdates = path.join(demoDir, ws1Encoded, "ses_02JGROK_LOOP_CRASH", "updates.jsonl");
      let guardExit = 0;
      try {
        execFileSync(process.execPath, [
          CLI_ENTRY,
          "guard",
          "--file",
          badUpdates,
          "--json",
        ]);
      } catch (err) {
        guardExit = (err as { status?: number }).status ?? 1;
      }
      assert.equal(guardExit, 3);

      // Clean session passes guard with exit code 0
      const cleanUpdates = path.join(demoDir, ws1Encoded, "ses_01JGROK_CLEAN_AUTH", "updates.jsonl");
      const cleanGuard = execFileSync(process.execPath, [
        CLI_ENTRY,
        "guard",
        "--file",
        cleanUpdates,
        "--json",
      ]).toString("utf8");
      assert.equal((JSON.parse(cleanGuard) as { tripped: boolean }).tripped, false);

      // CLI suggest-rules --append is idempotent (upsert block without duplicating)
      const grokMdPath = path.join(tmp, "GROK.md");
      fs.writeFileSync(grokMdPath, "# Existing rules\n\n- Keep PRs small.\n", "utf8");
      execFileSync(process.execPath, [
        CLI_ENTRY,
        "suggest-rules",
        "--dir",
        demoDir,
        "--append",
        grokMdPath,
      ]);
      execFileSync(process.execPath, [
        CLI_ENTRY,
        "suggest-rules",
        "--dir",
        demoDir,
        "--append",
        grokMdPath,
      ]);
      const grokMdContent = fs.readFileSync(grokMdPath, "utf8");
      assert.ok(grokMdContent.includes("Keep PRs small."));
      assert.equal(
        grokMdContent.match(/<!-- grok-trace:rules:start -->/g)?.length,
        1,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
