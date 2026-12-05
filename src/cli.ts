#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  computeWorkspaceStats,
  diffSessions,
  formatSuggestedRulesMarkdown,
  suggestGrokMdRules,
} from "./analytics.js";
import { seedDemoSessions } from "./demo.js";
import { exportMarkdownReport, exportSelfContainedHtml } from "./exporter.js";
import {
  formatDiffReport,
  formatDoctorReport,
  formatInspectReport,
  formatSessionTable,
  formatWorkspaceStats,
} from "./format.js";
import { runGuardStream } from "./guard.js";
import {
  findSessionById,
  loadAllSessions,
  resolveSessionsRoot,
  toSessionListItem,
} from "./parser.js";
import { startServer } from "./server.js";
import { diagnoseWithXai } from "./xai.js";

const VERSION = "0.1.0-pre.5";

function printHelp(): void {
  console.log(`grok-trace v${VERSION} — Session replay, ACP stream inspector & diagnostics for xai-org/grok-build

Usage:
  grok-trace <command> [options]

Commands:
  serve         Launch live web dashboard with SSE file watching (default: http://127.0.0.1:4318)
  list          List discovered Grok Build sessions with health scores and token stats
  inspect       Inspect a single session (<session-id> or "latest") in detail
  doctor        Run deterministic ACP diagnostics (supports --all and --strict for CI)
  diff          Compare two sessions (<base-id> <target-id>) for health, tokens, tools & rules
  stats         Aggregate health, token burn, model performance & hot files across all sessions
  suggest-rules Synthesize GROK.md guardrail rules from recurring session failures (no API key needed)
  guard         Real-time ACP stream circuit breaker (reads stdin or --file; exits 3 on trip)
  export        Export a redacted standalone HTML, Markdown bug report, or JSON trace
  diagnose      Run AI post-mortem via xAI Responses API (requires XAI_API_KEY)
  seed-demo     Generate 3 realistic Grok Build ACP sessions for testing

Options:
  --dir <path>                 Custom sessions directory (default: $GROK_HOME/sessions or ~/.grok/sessions)
  --demo                       (serve) Seed and serve built-in demo sessions in a temp directory
  --port <num>                 (serve) HTTP port (default: 4318)
  --host <addr>                (serve) Bind address (default: 127.0.0.1)
  --timeline                   (inspect) Include full ACP event timeline
  --all                        (doctor) Analyze all discovered sessions
  --strict                     (doctor) Exit with code 2 if any session has error findings
  --append <GROK.md>           (suggest-rules) Upsert generated rules block into a GROK.md file
  --file <path>                (guard) Read ACP JSONL stream from a file instead of stdin
  --passthrough                (guard) Forward stdin lines to stdout untouched (alerts go to stderr)
  --max-consecutive-failures N (guard) Trip after N consecutive failures on same tool (default: 3)
  --max-retries N              (guard) Trip after N consecutive calls to same target (default: 4)
  --max-file-edits N           (guard) Trip after N edits to the same file (default: 6)
  --max-failures N             (guard) Trip after N total failed tool calls (default: 8)
  --format <html|md|json>      (export) Output format (default: html)
  -o, --out <file>             (export) Write output to file instead of stdout
  --no-redact                  (export) Disable automatic API key / token redaction
  --model <id>                 (diagnose/serve) xAI model for /v1/responses (default: grok-4.7)
  --json                       Output machine-readable JSON
  -v, --version                Print version
  -h, --help                   Show this help message

Examples:
  grok-trace serve --demo
  grok-trace stats
  grok-trace diff ses_02JGROK_LOOP_CRASH ses_03JGROK_FORK_ACP
  grok-trace suggest-rules --append ./GROK.md
  grok-trace guard --file updates.jsonl
  grok-trace doctor latest --strict
`);
}

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgv(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];

  const valueFlags = new Set([
    "dir",
    "port",
    "host",
    "format",
    "out",
    "o",
    "model",
    "append",
    "file",
    "max-consecutive-failures",
    "max-retries",
    "max-file-edits",
    "max-failures",
  ]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
      continue;
    }
    if (arg === "-v" || arg === "--version") {
      flags.version = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx > 2) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        if (valueFlags.has(key) && i + 1 < argv.length) {
          flags[key] = argv[++i]!;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    if (arg === "-o" && i + 1 < argv.length) {
      flags.out = argv[++i]!;
      continue;
    }
    positionals.push(arg);
  }

  const command = positionals.shift() ?? "help";
  return { command, positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  key: string,
): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

async function main(): Promise<void> {
  const { command, positionals, flags } = parseArgv(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }
  if (flags.help || command === "help") {
    printHelp();
    return;
  }

  const customDir = getStringFlag(flags, "dir");
  const asJson = Boolean(flags.json);

  if (command === "seed-demo") {
    const targetDir = customDir
      ? path.resolve(customDir)
      : path.join(os.tmpdir(), "grok-trace-demo-sessions");
    const result = seedDemoSessions(targetDir);
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Seeded ${result.sessionIds.length} demo sessions into:\n  ${result.dir}`);
      console.log(`Sessions: ${result.sessionIds.join(", ")}`);
      console.log(`\nNext:\n  grok-trace list --dir "${result.dir}"`);
      console.log(`  grok-trace serve --dir "${result.dir}"`);
    }
    return;
  }

  if (command === "list") {
    const root = resolveSessionsRoot(customDir);
    const sessions = loadAllSessions(root).map(toSessionListItem);
    if (asJson) {
      console.log(JSON.stringify({ sessionsRoot: root, sessions }, null, 2));
    } else {
      console.log(formatSessionTable(sessions));
    }
    return;
  }

  if (command === "inspect") {
    const root = resolveSessionsRoot(customDir);
    const id = positionals[0] ?? "latest";
    const session = findSessionById(root, id);
    if (!session) {
      console.error(`Session not found: "${id}" in ${root}`);
      process.exitCode = 1;
      return;
    }
    if (asJson) {
      console.log(JSON.stringify(session, null, 2));
    } else {
      console.log(
        formatInspectReport(session, { showTimeline: Boolean(flags.timeline) }),
      );
    }
    return;
  }

  if (command === "doctor") {
    const root = resolveSessionsRoot(customDir);
    const runAll = Boolean(flags.all);
    const strict = Boolean(flags.strict);

    const targets = runAll
      ? loadAllSessions(root)
      : (() => {
          const id = positionals[0] ?? "latest";
          const found = findSessionById(root, id);
          return found ? [found] : [];
        })();

    if (targets.length === 0) {
      console.error(`No matching Grok Build sessions found in ${root}`);
      process.exitCode = 1;
      return;
    }

    if (asJson) {
      const payload = targets.map((s) => ({
        id: s.id,
        title: s.meta.title,
        model: s.meta.model,
        cwd: s.meta.cwd,
        doctor: s.doctor,
      }));
      console.log(JSON.stringify(runAll ? payload : payload[0], null, 2));
    } else {
      for (let i = 0; i < targets.length; i++) {
        if (i > 0) console.log("\n" + "═".repeat(80) + "\n");
        console.log(formatDoctorReport(targets[i]!));
      }
    }

    if (strict) {
      const hasFailure = targets.some(
        (s) =>
          s.doctor.status === "critical" ||
          s.doctor.findings.some((f) => f.severity === "error"),
      );
      if (hasFailure) {
        process.exitCode = 2;
      }
    }
    return;
  }

  if (command === "stats") {
    const root = resolveSessionsRoot(customDir);
    const stats = computeWorkspaceStats(loadAllSessions(root));
    if (asJson) {
      console.log(JSON.stringify(stats, null, 2));
    } else {
      console.log(formatWorkspaceStats(stats));
    }
    return;
  }

  if (command === "suggest-rules") {
    const root = resolveSessionsRoot(customDir);
    const targetId = positionals[0];
    const sessions = targetId
      ? (() => {
          const found = findSessionById(root, targetId);
          return found ? [found] : [];
        })()
      : loadAllSessions(root);

    if (sessions.length === 0) {
      console.error(`No matching Grok Build sessions found in ${root}`);
      process.exitCode = 1;
      return;
    }

    const rules = suggestGrokMdRules(sessions);
    const markdown = formatSuggestedRulesMarkdown(rules);
    const appendPath = getStringFlag(flags, "append");

    if (appendPath) {
      const resolved = path.resolve(appendPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      const blockRe =
        /<!-- grok-trace:rules:start -->[\s\S]*?<!-- grok-trace:rules:end -->\r?\n?/m;
      const existing = fs.existsSync(resolved)
        ? fs.readFileSync(resolved, "utf8")
        : "";
      const next = blockRe.test(existing)
        ? existing.replace(blockRe, markdown)
        : (existing.trimEnd() ? existing.trimEnd() + "\n\n" : "") + markdown;
      fs.writeFileSync(resolved, next, "utf8");
      if (asJson) {
        console.log(JSON.stringify({ writtenTo: resolved, rules }, null, 2));
      } else {
        console.log(`Updated ${rules.length} guardrail rule(s) in ${resolved}`);
      }
      return;
    }

    if (asJson) {
      console.log(JSON.stringify({ rules, markdown }, null, 2));
    } else {
      process.stdout.write(markdown);
    }
    return;
  }

  if (command === "diff") {
    const root = resolveSessionsRoot(customDir);
    const baseId = positionals[0];
    const targetId = positionals[1] ?? "latest";
    if (!baseId) {
      console.error("Usage: grok-trace diff <base-session-id> [target-session-id|latest]");
      process.exitCode = 1;
      return;
    }
    const baseSession = findSessionById(root, baseId);
    const targetSession = findSessionById(root, targetId);
    if (!baseSession) {
      console.error(`Base session not found: "${baseId}" in ${root}`);
      process.exitCode = 1;
      return;
    }
    if (!targetSession) {
      console.error(`Target session not found: "${targetId}" in ${root}`);
      process.exitCode = 1;
      return;
    }
    const result = diffSessions(baseSession, targetSession);
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatDiffReport(result));
    }
    return;
  }

  if (command === "guard") {
    const filePath = getStringFlag(flags, "file");
    const passthrough = Boolean(flags.passthrough);
    const parseOptNum = (key: string): number | undefined => {
      const raw = getStringFlag(flags, key);
      if (raw === undefined) return undefined;
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    };

    const thresholds = {
      ...(parseOptNum("max-consecutive-failures") !== undefined
        ? { maxConsecutiveFailures: parseOptNum("max-consecutive-failures")! }
        : {}),
      ...(parseOptNum("max-retries") !== undefined
        ? { maxRetries: parseOptNum("max-retries")! }
        : {}),
      ...(parseOptNum("max-file-edits") !== undefined
        ? { maxFileEdits: parseOptNum("max-file-edits")! }
        : {}),
      ...(parseOptNum("max-failures") !== undefined
        ? { maxTotalFailures: parseOptNum("max-failures")! }
        : {}),
    };

    if (filePath && !fs.existsSync(filePath)) {
      console.error(`Guard input file not found: ${filePath}`);
      process.exitCode = 1;
      return;
    }

    const stream = filePath ? fs.createReadStream(filePath, "utf8") : process.stdin;
    const summary = await runGuardStream(stream, {
      thresholds,
      passthrough,
      onLine: (line) => process.stdout.write(line + "\n"),
      onAlert: (alert) => {
        if (!asJson) {
          console.error(`[grok-trace guard][${alert.rule}] line ${alert.line}: ${alert.message}`);
        }
      },
    });

    if (asJson) {
      const out = JSON.stringify(summary, null, 2) + "\n";
      if (passthrough) process.stderr.write(out);
      else process.stdout.write(out);
    } else if (!summary.tripped && !passthrough) {
      console.log(
        `grok-trace guard: OK (${summary.linesProcessed} lines, ${summary.toolCallsSeen} tools, ${summary.toolFailuresSeen} failed, 0 alerts)`,
      );
    }

    if (summary.tripped) {
      process.exitCode = 3;
    }
    return;
  }

  if (command === "export") {
    const root = resolveSessionsRoot(customDir);
    const id = positionals[0] ?? "latest";
    const session = findSessionById(root, id);
    if (!session) {
      console.error(`Session not found: "${id}" in ${root}`);
      process.exitCode = 1;
      return;
    }

    const format = (getStringFlag(flags, "format") ?? "html").toLowerCase();
    const redact = !flags["no-redact"];
    let output: string;

    if (format === "md" || format === "markdown") {
      output = exportMarkdownReport(session, { redact });
    } else if (format === "json") {
      output = JSON.stringify(session, null, 2);
    } else if (format === "html") {
      output = exportSelfContainedHtml(session, { redact });
    } else {
      console.error(`Unsupported format "${format}". Use html, md, or json.`);
      process.exitCode = 1;
      return;
    }

    const outPath = getStringFlag(flags, "out");
    if (outPath) {
      const resolvedOut = path.resolve(outPath);
      fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
      fs.writeFileSync(resolvedOut, output, "utf8");
      console.log(`Exported ${format.toUpperCase()} trace for ${session.id} -> ${resolvedOut}`);
    } else {
      process.stdout.write(output);
    }
    return;
  }

  if (command === "diagnose") {
    const root = resolveSessionsRoot(customDir);
    const id = positionals[0] ?? "latest";
    const session = findSessionById(root, id);
    if (!session) {
      console.error(`Session not found: "${id}" in ${root}`);
      process.exitCode = 1;
      return;
    }
    try {
      const result = await diagnoseWithXai(session, {
        model: getStringFlag(flags, "model"),
      });
      if (asJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`# xAI Post-Mortem (${result.model})\n`);
        console.log(result.rawMarkdown);
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
    return;
  }

  if (command === "serve") {
    let sessionsRoot: string;
    if (flags.demo) {
      const demoDir = customDir
        ? path.resolve(customDir)
        : path.join(os.tmpdir(), "grok-trace-demo-sessions");
      const seeded = seedDemoSessions(demoDir);
      sessionsRoot = seeded.dir;
      console.log(`Demo mode: seeded ${seeded.sessionIds.length} sessions into ${sessionsRoot}`);
    } else {
      sessionsRoot = resolveSessionsRoot(customDir);
    }

    const portRaw = getStringFlag(flags, "port");
    const port = portRaw !== undefined ? Number(portRaw) : 4318;
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      console.error(`Invalid port: ${portRaw}`);
      process.exitCode = 1;
      return;
    }

    const host = getStringFlag(flags, "host") ?? "127.0.0.1";
    const running = await startServer({
      sessionsRoot,
      host,
      port,
      xaiModel: getStringFlag(flags, "model"),
    });

    console.log(`grok-trace dashboard listening at ${running.url}`);
    console.log(`Watching sessions root: ${sessionsRoot}`);
    console.log("Press Ctrl+C to stop.");

    const shutdown = async () => {
      await running.close();
      process.exit(0);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return;
  }

  console.error(`Unknown command: "${command}". Run \`grok-trace --help\` for usage.`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
