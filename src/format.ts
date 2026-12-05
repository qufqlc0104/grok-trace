import type {
  ParsedSession,
  SessionDiff,
  SessionListItem,
  WorkspaceStats,
} from "./types.js";

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

const c = {
  reset: useColor ? "\x1b[0m" : "",
  bold: useColor ? "\x1b[1m" : "",
  dim: useColor ? "\x1b[2m" : "",
  red: useColor ? "\x1b[31m" : "",
  green: useColor ? "\x1b[32m" : "",
  yellow: useColor ? "\x1b[33m" : "",
  cyan: useColor ? "\x1b[36m" : "",
};

function pad(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len - 1) + "…" : str.padEnd(len);
}

export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m${rem}s`;
}

export function formatSessionTable(items: SessionListItem[]): string {
  if (items.length === 0) {
    return "No Grok Build sessions found. Run `grok-trace serve --demo` or pass `--dir <sessions-dir>`.";
  }

  const header =
    c.bold +
    [
      pad("SESSION ID", 24),
      pad("HEALTH", 10),
      pad("MODEL", 18),
      pad("TOOLS", 10),
      pad("TOKENS", 10),
      "TITLE",
    ].join("  ") +
    c.reset;

  const rows = items.map((it) => {
    const scoreColor =
      it.healthStatus === "healthy"
        ? c.green
        : it.healthStatus === "degraded"
          ? c.yellow
          : c.red;
    const healthStr = `${it.healthScore} (${it.healthGrade})`;
    const toolsStr = `${it.toolCallsTotal}${it.toolCallsFailed ? `/${it.toolCallsFailed}!` : ""}`;
    const tokensStr =
      it.totalTokens >= 1000
        ? `${(it.totalTokens / 1000).toFixed(1)}k`
        : String(it.totalTokens);

    return [
      c.cyan + pad(it.id, 24) + c.reset,
      scoreColor + pad(healthStr, 10) + c.reset,
      pad(it.model, 18),
      pad(toolsStr, 10),
      pad(tokensStr, 10),
      it.title.slice(0, 64),
    ].join("  ");
  });

  return [header, c.dim + "─".repeat(110) + c.reset, ...rows].join("\n");
}

export function formatDoctorReport(session: ParsedSession): string {
  const { doctor, meta, metrics, signals } = session;
  const color =
    doctor.status === "healthy"
      ? c.green
      : doctor.status === "degraded"
        ? c.yellow
        : c.red;

  const lines: string[] = [];
  lines.push(`${c.bold}Session:${c.reset} ${c.cyan}${session.id}${c.reset} — ${meta.title}`);
  lines.push(
    `${c.bold}Health:${c.reset}  ${color}${doctor.score}/100 (Grade ${doctor.grade} · ${doctor.status.toUpperCase()})${c.reset}`,
  );
  lines.push(
    `${c.dim}Model: ${meta.model} | Workspace: ${meta.cwd} | Duration: ${formatDurationMs(metrics.durationMs)} | Tokens: ${signals.totalTokens.toLocaleString()} | Tools: ${metrics.toolCallsTotal} (${metrics.toolCallsFailed} failed) | Rewinds: ${metrics.rewindCount}${c.reset}`,
  );
  lines.push("");

  if (doctor.findings.length === 0) {
    lines.push(`${c.green}✓ No issues detected.${c.reset}`);
  } else {
    for (const f of doctor.findings) {
      const fColor =
        f.severity === "error" ? c.red : f.severity === "warn" ? c.yellow : c.cyan;
      const icon = f.severity === "error" ? "✖" : f.severity === "warn" ? "▲" : "ℹ";
      lines.push(
        `${fColor}${icon} [${f.severity.toUpperCase()}] ${f.title}${c.reset} ${c.dim}(${f.rule}, -${f.penalty})${c.reset}`,
      );
      lines.push(`    ${f.detail}`);
      lines.push(`    ${c.dim}Fix: ${f.recommendation}${c.reset}`);
    }
  }

  return lines.join("\n");
}

export function formatInspectReport(
  session: ParsedSession,
  opts: { showTimeline?: boolean } = {},
): string {
  const lines: string[] = [formatDoctorReport(session)];

  if (session.metrics.toolStats.length > 0) {
    lines.push("");
    lines.push(`${c.bold}Tool Breakdown:${c.reset}`);
    for (const t of session.metrics.toolStats) {
      lines.push(
        `  ${pad(t.name, 16)} calls=${t.count}  ok=${t.succeeded}  fail=${t.failed}  avg=${formatDurationMs(t.avgDurationMs)}`,
      );
    }
  }

  if (session.metrics.fileStats.length > 0) {
    lines.push("");
    lines.push(`${c.bold}Top Touched Files:${c.reset}`);
    for (const f of session.metrics.fileStats.slice(0, 8)) {
      lines.push(
        `  ${pad(f.path, 42)} edits=${f.edits}  reads=${f.reads}  fail=${f.failures}`,
      );
    }
  }

  if (opts.showTimeline) {
    lines.push("");
    lines.push(`${c.bold}ACP Timeline (${session.timeline.length} events):${c.reset}`);
    for (const ev of session.timeline) {
      const ts = ev.timestamp ? ev.timestamp.slice(11, 19) : "--:--:--";
      const statusTag = ev.toolCall ? ` [${ev.toolCall.status}]` : "";
      lines.push(
        `  ${c.dim}#${String(ev.index + 1).padStart(2, "0")} ${ts}${c.reset} ${pad(ev.kind, 14)} ${ev.title}${statusTag}`,
      );
    }
  }

  return lines.join("\n");
}

function signed(n: number, suffix = ""): string {
  return `${n > 0 ? "+" : ""}${n}${suffix}`;
}

export function formatDiffReport(diff: SessionDiff): string {
  const { base, target, deltas } = diff;
  const scoreCol = deltas.score > 0 ? c.green : deltas.score < 0 ? c.red : c.dim;
  const tokCol = deltas.totalTokens < 0 ? c.green : deltas.totalTokens > 0 ? c.yellow : c.dim;
  const failCol = deltas.toolCallsFailed < 0 ? c.green : deltas.toolCallsFailed > 0 ? c.red : c.dim;

  const lines: string[] = [];
  lines.push(`${c.bold}Session Diff${c.reset}`);
  lines.push(`  Base:   ${c.cyan}${base.id}${c.reset} (${base.model}) — ${base.title}`);
  lines.push(`  Target: ${c.cyan}${target.id}${c.reset} (${target.model}) — ${target.title}`);
  lines.push("");
  lines.push(
    `  Health Score:  ${base.score} (${base.grade}) -> ${target.score} (${target.grade})   ${scoreCol}${signed(deltas.score)}${c.reset}`,
  );
  lines.push(
    `  Tokens:        ${base.totalTokens.toLocaleString()} -> ${target.totalTokens.toLocaleString()}   ${tokCol}${signed(deltas.totalTokens)}${deltas.totalTokensPct !== null ? ` (${signed(deltas.totalTokensPct, "%")})` : ""}${c.reset}`,
  );
  lines.push(
    `  Tool Failures: ${base.toolCallsFailed}/${base.toolCallsTotal} -> ${target.toolCallsFailed}/${target.toolCallsTotal}   ${failCol}${signed(deltas.toolCallsFailed)} (${signed(deltas.toolFailureRatePts, "pp")})${c.reset}`,
  );
  lines.push(
    `  Rewinds:       ${base.rewindCount} -> ${target.rewindCount}   ${signed(deltas.rewindCount)}`,
  );
  lines.push(
    `  Duration:      ${formatDurationMs(base.durationMs)} -> ${formatDurationMs(target.durationMs)}`,
  );

  if (diff.resolvedRules.length > 0) {
    lines.push("");
    lines.push(`${c.green}Resolved Doctor Findings (${diff.resolvedRules.length}):${c.reset} ${diff.resolvedRules.join(", ")}`);
  }
  if (diff.introducedRules.length > 0) {
    lines.push(`${c.red}Newly Introduced Findings (${diff.introducedRules.length}):${c.reset} ${diff.introducedRules.join(", ")}`);
  }
  if (diff.persistentRules.length > 0) {
    lines.push(`${c.yellow}Persistent Findings (${diff.persistentRules.length}):${c.reset} ${diff.persistentRules.join(", ")}`);
  }

  if (diff.toolDiff.length > 0) {
    lines.push("");
    lines.push(`${c.bold}Tool Comparison:${c.reset}`);
    for (const t of diff.toolDiff) {
      lines.push(
        `  ${pad(t.name, 16)} calls: ${t.baseCalls} -> ${t.targetCalls}  fail: ${t.baseFailed} -> ${t.targetFailed}  avg: ${formatDurationMs(t.baseAvgMs)} -> ${formatDurationMs(t.targetAvgMs)}`,
      );
    }
  }

  return lines.join("\n");
}

export function formatWorkspaceStats(stats: WorkspaceStats): string {
  if (stats.totalSessions === 0) {
    return "No Grok Build sessions found to aggregate.";
  }

  const lines: string[] = [];
  lines.push(`${c.bold}Grok Build Workspace Stats (${stats.totalSessions} sessions)${c.reset}`);
  lines.push(
    `  Health:   avg ${stats.avgHealthScore}/100  (${c.green}${stats.healthyCount} healthy${c.reset}, ${c.yellow}${stats.degradedCount} degraded${c.reset}, ${c.red}${stats.criticalCount} critical${c.reset})`,
  );
  lines.push(
    `  Totals:   ${stats.totalTokens.toLocaleString()} tokens | ${stats.totalToolCalls} tools (${stats.totalToolFailures} failed, ${Math.round(stats.overallToolFailureRate * 100)}%) | ${stats.totalRewinds} rewinds`,
  );

  if (stats.byModel.length > 0) {
    lines.push("");
    lines.push(`${c.bold}By Model:${c.reset}`);
    for (const m of stats.byModel) {
      lines.push(
        `  ${pad(m.model, 22)} sessions=${m.sessions}  avgScore=${m.avgScore}  avgTok=${Math.round(m.avgTokens / 100) / 10}k  failRate=${Math.round(m.toolFailureRate * 100)}%`,
      );
    }
  }

  if (stats.topRules.length > 0) {
    lines.push("");
    lines.push(`${c.bold}Top Recurring Doctor Findings:${c.reset}`);
    for (const r of stats.topRules.slice(0, 8)) {
      const col = r.severity === "error" ? c.red : c.yellow;
      lines.push(
        `  ${col}${pad(r.rule, 26)}${c.reset} count=${r.count}  sessions=${r.sessionsAffected}`,
      );
    }
  }

  if (stats.hotFiles.length > 0) {
    lines.push("");
    lines.push(`${c.bold}Most Touched Files:${c.reset}`);
    for (const f of stats.hotFiles.slice(0, 8)) {
      lines.push(
        `  ${pad(f.path, 42)} edits=${f.totalEdits}  reads=${f.totalReads}  fail=${f.totalFailures}  sessions=${f.sessionsTouched}`,
      );
    }
  }

  return lines.join("\n");
}
